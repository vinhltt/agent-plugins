// The limits row through the real hooks: when it is read, when parts of it go, and the time until a
// reset while nothing runs.
import type { RenderSurface } from 'claude-code'
import { type Engine, expect, test } from 'claude-code/testing'
import { ask, bandRows, done, end, main, mountBand, request, rig } from './run-test-rig.ts'

const START = 1_000_000 // where the rig's clock begins
const at = (ms: number) => new Date(START + ms).toISOString()
const MIN = 60_000
const five = (left: number) => ({ kind: 'five_hour', percentUsed: 13, resetsAt: at(left) })
const week = { kind: 'seven_day', percentUsed: 10, resetsAt: at(5.5 * 24 * 60 * MIN) }
const context = { tokens: 125_300, window: 500_000, percent: 25 }

const turn = async ($: Engine, id = 't1') => {
  await $.turn.start(main(id))
  await request($)
  await $.turn.complete(done())
}

test('the row stands under the main one from main\'s first figure, with what the engine reports', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context, rateLimits: [five(46 * MIN), week] })
  const ui = await mountBand($)

  await $.turn.start(main())
  await t.clock.settle()
  expect((await bandRows(ui)).length).toBe(1)
  await request($)
  await t.clock.settle()
  const rows = await bandRows(ui)
  expect(rows[1]).toBe('Opus 5.5 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d)')
  expect(rows[2]?.startsWith('total')).toBe(true)
})

test('where the engine reports neither, there is no row', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  await turn($)
  await t.clock.settle()
  expect((await bandRows(ui)).map(r => r.split(/\s/)[0])).toEqual(['done', 'total'])
})

test('with nothing running the time until a reset moves each minute, and a window past it goes', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context, rateLimits: [five(3 * MIN)] })
  const ui = await mountBand($)
  await turn($)
  await t.clock.settle()
  const row = async () => (await bandRows(ui))[1]
  const runBefore = (await bandRows(ui))[0]

  expect(await row()).toBe('Opus 5.5 125.3k/500k tokens (25%)  ⌛ 5h 13% (3m)')
  await t.clock.advance(MIN)
  expect(await row()).toBe('Opus 5.5 125.3k/500k tokens (25%)  ⌛ 5h 13% (2m)')
  await t.clock.advance(2 * MIN)
  expect(await row()).toBe('Opus 5.5 125.3k/500k tokens (25%)')
  // Idle time is no run time.
  expect((await bandRows(ui))[0]).toBe(runBefore)

  // Nothing counts down any more: the slow ticker is off.
  const draws = t.draws
  t.rateLimits = []
  await t.clock.advance(10 * MIN)
  expect(t.draws).toBe(draws)
})

test('while main waits on the person the time until a reset still moves', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context, rateLimits: [five(10 * MIN)] })
  const ui = await mountBand($)
  await $.turn.start(main())
  await request($)
  await t.clock.settle()
  t.answers.push({ ms: 5 * MIN })
  const asked = ask($, 'AskUserQuestion')
  await t.clock.advance(2 * MIN)
  expect((await bandRows(ui))[1]).toContain('5h 13% (8m)')
  await t.clock.advance(3 * MIN)
  expect(await asked).toBe('answered')
})

test('the context is measured against the window the engine compacts at, read once per main turn', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context: { tokens: 125_300, window: 1_000_000, percent: 13 }, compactWindow: 500_000 })
  const ui = await mountBand($)
  const row = async () => {
    await t.clock.settle()
    return (await bandRows(ui))[1]
  }

  await $.turn.start(main())
  await request($)
  await request($)
  await $.turn.complete(done())
  expect(await row()).toBe('Opus 5.5 125.3k/500k tokens (25%)')
  expect(t.breakdowns).toBe(1)

  // The setting taken away between turns: back to the model's own.
  t.compactWindow = undefined
  await turn($, 't2')
  expect(await row()).toBe('Opus 5.5 125.3k/1M tokens (13%)')
  expect(t.breakdowns).toBe(2)
})

test('a turn whose start went unheard, as after a reload, still finds the window it compacts at', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context: { tokens: 125_300, window: 1_000_000 }, compactWindow: 500_000 })
  const ui = await mountBand($)
  await request($)
  await t.clock.settle()
  expect((await bandRows(ui))[1]).toBe('Opus 5.5 125.3k/500k tokens (25%)')
})

test('/clear drops the context and keeps the account\'s limits', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context, rateLimits: [five(46 * MIN)] })
  const ui = await mountBand($)
  await turn($)
  await t.clock.settle()

  await $.session.end(end('clear'))
  t.session.id = 'session-b'
  await t.clock.settle()
  expect(await bandRows(ui)).toEqual([])
  t.context = { window: 500_000 }
  await turn($, 't2')
  await t.clock.settle()
  expect((await bandRows(ui))[1]).toBe('Opus 5.5  ⌛ 5h 13% (46m)')
})

test('a compaction of main empties the context at once; a precompute, a subagent\'s or a vetoed one does not', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context, rateLimits: [five(46 * MIN)] })
  const ui = await mountBand($)
  await turn($)
  await t.clock.settle()
  const compact = async (e: object) => {
    await $.session.compact({ messages: [{ role: 'user', text: 'hi', toolUses: [] }], ...e } as never)
    await t.clock.settle()
    return (await bandRows(ui))[1]
  }
  const full = 'Opus 5.5 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)'

  expect(await compact({ trigger: 'precompute' })).toBe(full)
  expect(await compact({ trigger: 'auto', agentId: 'a' })).toBe(full)
  t.compactSkips = true
  expect(await compact({ trigger: 'manual' })).toBe(full)
  t.compactSkips = false
  expect(await compact({ trigger: 'manual' })).toBe('Opus 5.5  ⌛ 5h 13% (46m)')
})

test('without a band the row joins the status line, and no ticker runs', async ($, on) => {
  const t = rig(on, { store: {}, ledger: 0 })
  Object.assign(t, { context, rateLimits: [five(46 * MIN), week] })
  await turn($)
  await t.clock.settle()
  expect(t.statuses.at(-1)).toContain(' · run: 0s · Opus 5.5 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d) · in: 1.0K · ')
  await t.clock.advance(MIN)
  const sent = t.statuses.length
  await t.clock.advance(10 * MIN)
  expect(t.statuses.length).toBe(sent)
})

test('after /clear, with no row to move, no ticker runs until the next turn brings one back', async ($, on) => {
  // Counted above the clock that answers it, so before the rig.
  const ticks = { slow: 0 }
  on('clock.every', { ms: MIN }, (_$, e, next) => {
    ticks.slow++
    return next(e)
  })
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context, rateLimits: [week] })
  await turn($)
  await t.clock.settle()
  expect(ticks.slow).toBe(1)
  await $.session.end(end('clear'))
  t.session.id = 'session-b'
  await t.clock.settle()
  // The band leaving and coming back, which paces the readout, starts none either.
  for (const surfaces of [[], ['terminal']] as RenderSurface[][]) {
    t.surfaces = surfaces
    await $.session.attach({ clientId: 'c', surface: 'terminal' } as never)
    await t.clock.settle()
  }
  await t.clock.advance(5 * MIN)
  expect(ticks.slow).toBe(1)
  await turn($, 't2')
  await t.clock.settle()
  expect(ticks.slow).toBe(2)
})

test('a slow reading of the compaction window that lands after a later one changes nothing', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context: { tokens: 125_300, window: 1_000_000 }, compactWindow: 500_000 })
  t.breakdownMs = call => (call === 0 ? 5_000 : 0)
  const ui = await mountBand($)
  await turn($)
  await t.clock.settle()
  t.compactWindow = 200_000
  await turn($, 't2')
  await t.clock.settle()
  expect((await bandRows(ui))[1]).toBe('Opus 5.5 125.3k/200k tokens (63%)')
  await t.clock.advance(5_000)
  expect((await bandRows(ui))[1]).toBe('Opus 5.5 125.3k/200k tokens (63%)')
})

test('a reading asked for before a compaction that lands after it brings no old context back', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  Object.assign(t, { context, rateLimits: [five(46 * MIN)] })
  const ui = await mountBand($)
  await turn($)
  await t.clock.settle()
  t.usageMs = () => 500
  await t.clock.advance(5_000)                   // the read after the turn goes out
  await $.session.compact({ messages: [{ role: 'user', text: 'hi', toolUses: [] }], trigger: 'manual' } as never)
  t.context = { window: 500_000 }
  await t.clock.advance(500)
  expect((await bandRows(ui))[1]).toBe('Opus 5.5  ⌛ 5h 13% (46m)')
})
