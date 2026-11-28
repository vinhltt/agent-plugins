import { type Engine, expect, test } from 'claude-code/testing'
import { agent, bandRows, done, drain, end, main, measure, mountBand, openRequest, request, rig, runOf, slot, sub } from './run-test-rig.ts'

// The run, token and cost totals of a session, across a /clear, a resume, another process and a
// reload. Requests take no time and each spends 1.0K in and 300 out; the clock starts at 1_000_000.
// Dollar amounts are sums of powers of two where a record compares them, so they are exact.

const record = (run: number, inTok: number, out: number, at: number) => ({ run, in: inTok, out, cr: 0, cw: 0, at })
// The totals' row on the band: requests spend no cache here.
const totals = (inTok: string, out: string) => `${slot('total')}in: ${inTok} · cache r: 0 · cache w: 0 · out: ${out}`

test('the record is the session run, the tokens in and out, and when it was written, under the session id', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {} })

  await $.turn.start(main())
  await request($)
  await t.clock.advance(3_000)
  await $.turn.complete(done())                  // the clock goes idle: written
  await t.clock.settle()

  expect(t.writes).toEqual([{ key: 'run:session-a', value: record(3_000, 1_000, 300, 1_003_000) }])
})

// Session

test('/clear hides the main row and starts from zero before the write lands, which keeps the totals of before', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {} })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(3_000)
  await $.turn.complete(done())
  t.setMs = 5_000
  const ending = $.session.end(end('clear'))
  await t.clock.settle()
  expect(await bandRows(ui)).toEqual([])
  await t.clock.advance(5_000)
  await ending
  expect(t.writes.at(-1)).toEqual({ key: 'run:session-a', value: record(3_000, 1_000, 300, 1_003_000) })

  t.setMs = 0
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(2_000)
  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('think')}tok/s: 0.0 [opus-5.5] · run: 2s`, totals('1.0K', '300')])
})

test('A, /clear, /resume A: the session goes on with all three figures', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {} })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(5_000)
  await $.turn.complete(done())
  await $.session.end(end('clear'))
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(2_000)
  await $.turn.complete(done())
  await $.session.end(end('resume', 'session-b'))
  t.session.id = 'session-a'
  await $.turn.start(main('t3'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 6s`, totals('2.0K', '600')])
  expect(t.writes.at(-1)).toEqual({ key: 'run:session-a', value: record(6_000, 2_000, 600, 1_008_000) })
  expect(t.writes.filter(w => w.key === 'run:session-b').at(-1)?.value).toEqual(record(2_000, 1_000, 300, 1_007_000))
})

test('A, /clear, no prompt, /resume A: the session never loaded writes nothing, and A goes on', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {} })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(5_000)
  await $.turn.complete(done())
  await $.session.end(end('clear'))
  const writes = t.writes.length
  t.session.id = 'session-b'
  await $.session.end(end('resume', 'session-b'))
  expect(t.writes.length).toBe(writes)

  t.session.id = 'session-a'
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()
  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 6s`, totals('2.0K', '600')])
})

test('a background agent that ends between session.end and the first turn counts in the new session', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, agents: [agent('a', 'scout-a')] })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.advance(2_000)
  await $.turn.complete(done())
  await t.clock.advance(1_000)
  await $.session.end(end('clear'))              // 3s; the agent runs on until 6s
  await t.clock.advance(3_000)
  await $.turn.complete(done('a'))
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(runOf((await bandRows(ui))[0])).toBe('4s')
  expect(t.writes.at(-1)).toEqual({ key: 'run:session-b', value: record(4_000, 1_000, 300, 1_007_000) })
})

test('a fork, a new id with no record, starts from zero', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': record(60_000, 5_000, 500, 1) } })
  const ui = await mountBand($)
  t.session.id = 'session-f'

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 1s`, totals('1.0K', '300')])
})

test('an id that changes with no session.end heard: the session before keeps its totals, the new one starts from zero', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {} })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(3_000)
  await $.turn.complete(done())
  await t.clock.advance(10_000)
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))                 // 13s
  await t.clock.settle()
  expect(t.writes.at(-1)).toEqual({ key: 'run:session-a', value: record(3_000, 1_000, 300, 1_013_000) })

  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 1s`, totals('1.0K', '300')])
})

test('a session id that lands after its session ended is dropped, and the next session keeps its figures', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': record(3_600_000, 0, 0, 1) } })
  const ui = await mountBand($)
  t.session.ms = 5_000

  await $.turn.start(main())                     // its id answers at 5s
  await $.session.end(end('clear'))
  t.session = { id: 'session-b', ms: 0, fails: false }
  await $.turn.start(main('t2'))                 // session-b loads at once
  await request($)
  await t.clock.advance(5_000)
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 6s`, totals('1.0K', '300')])
})

test('a load still on its way when the session ends is dropped, with no turn between', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': record(3_600_000, 0, 0, 1) } })
  const ui = await mountBand($)
  t.session.ms = 5_000

  await $.turn.start(main())
  await $.session.end(end('clear'))
  await t.clock.advance(5_000)                   // the id answers now, for the session that ended
  t.session = { id: 'session-b', ms: 0, fails: false }
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect(runOf((await bandRows(ui))[0])).toBe('1s')
})

test('a /clear that cuts a main turn short stops main and the ticker', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {} })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(3_000)
  await $.session.end(end('clear'))              // no turn.complete follows
  await t.clock.settle()
  const periods = t.ticker.periods
  await t.clock.advance(10_000)
  expect(t.ticker.periods).toBe(periods)

  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  expect(runOf((await bandRows(ui))[0])).toBe('1s')
})

test('a stored record that lands after its session ended is dropped', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': record(3_600_000, 0, 0, 1) } })
  const ui = await mountBand($)
  t.getMs = 5_000

  await $.turn.start(main())                     // its record answers at 5s
  await t.clock.settle()
  await $.session.end(end('clear'))
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(6_000)
  await $.turn.complete(done())

  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 6s`, totals('1.0K', '300')])
})

// Store

test('with no band nothing is written', async ($, on) => {
  const t = rig(on, { store: {} })

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await $.session.end(end('prompt_input_exit'))

  expect(t.writes).toEqual([])
})

test('a record that cannot be read is not written over, and the next turn adds it in', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': record(60_000, 5_000, 500, 1) } })
  const ui = await mountBand($)
  t.getFails = true

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await $.session.end(end('other'))
  expect(t.writes).toEqual([])

  t.getFails = false
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()
  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 1m02s`, totals('7.0K', '1.1K')])
  expect(t.writes).toEqual([{ key: 'run:session-a', value: record(62_000, 7_000, 1_100, 1_002_000) }])
})

test('written each minute while busy, as the clock goes idle, and once at session.end', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {} })

  await $.turn.start(main())
  await request($)
  await t.clock.advance(150_000)
  expect(t.writes.map(w => (w.value as { run: number }).run)).toEqual([60_000, 120_000])

  await $.turn.complete(done())
  await t.clock.settle()
  await $.session.end(end('prompt_input_exit'))
  expect(t.writes.map(w => (w.value as { run: number }).run)).toEqual([60_000, 120_000, 150_000, 150_000])
})

test('a write that fails changes no figure', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {} })
  const ui = await mountBand($)
  t.setFails = true

  await $.turn.start(main())
  await request($)
  await t.clock.advance(2_000)
  await $.turn.complete(done())
  await $.session.end(end('prompt_input_exit'))
  await t.clock.settle()

  expect(t.writes).toEqual([])
  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 2s`, totals('1.0K', '300')])
})

test('a detach that comes with the end leaves the band, so the totals are still written', async ($, on) => {
  const t = rig(on, { store: {} })
  await mountBand($, 'desktop')

  await $.turn.start(main())
  await request($)
  t.surfaces = ['desktop']
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await t.clock.advance(2_000)
  await $.turn.complete(done())
  await t.clock.settle()
  const writes = t.writes.length

  t.surfaces = []
  await $.session.detach({ surface: 'desktop', clientId: 'desktop:default', reason: 'end' })
  await t.clock.settle()
  await $.session.end(end('prompt_input_exit'))
  expect(t.writes.length).toBe(writes + 1)
})

test('an ordinary detach takes the band away, and with it the write', async ($, on) => {
  const t = rig(on, { store: {} })
  await mountBand($, 'desktop')

  await $.turn.start(main())
  await request($)
  t.surfaces = ['desktop']
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await t.clock.advance(2_000)
  await $.turn.complete(done())
  await t.clock.settle()
  const writes = t.writes.length

  t.surfaces = []
  await $.session.detach({ surface: 'desktop', clientId: 'desktop:default', reason: 'detach' })
  await t.clock.settle()
  await $.session.end(end('prompt_input_exit'))
  expect(t.writes.length).toBe(writes)
})

test('a stored value of another shape adds nothing, and a sound record takes its place', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': { run: 'an hour' } } })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(runOf((await bandRows(ui))[0])).toBe('1s')
  expect(t.writes).toEqual([{ key: 'run:session-a', value: record(1_000, 1_000, 300, 1_001_000) }])
})

// Records of other sessions, the last inserted written longest ago: `at` decides, not the order.
const others = (n: number) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`run:old-${i}`, record(1, 1, 1, 1_000 + (((i + 1) * 119) % n))]))

test('past 200 records the one written longest ago goes, once after the load', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: others(200) })

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()
  expect(t.deletes).toEqual(['run:old-199'])

  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()
  expect(t.deletes).toEqual(['run:old-199'])     // the same session: no load, no trim
  expect(t.listings).toBe(1)
})

test('a trim waits for a write that lands', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: others(200) })
  t.setFails = true

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()
  expect(t.deletes).toEqual([])

  t.setFails = false
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()
  expect(t.deletes).toEqual(['run:old-199'])
})

test('at 200 records none is read', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: others(199) })

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(t.reads).toBe(1)                        // the load's own
  expect(t.deletes).toEqual([])
})

test('a session id that cannot be read leaves every row standing', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, agents: [agent('a', 'scout-a')] })
  const ui = await mountBand($)
  t.session.fails = true

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.advance(2_000)

  expect(await bandRows(ui)).toEqual([
    `${slot('think')}tok/s: 0.0 [opus-5.5] · run: 2s`,
    totals('2.0K', '600'),
    '  scout-a [opus-5.5] 0.0 · 2s',
  ])
})

// Reload

test('after a reload mid-turn nothing is written until the next turn adds the stored totals in', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': record(600_000, 50_000, 2_000, 1) } })
  const ui = await mountBand($)

  await request($)                               // the reloaded module hears the turn from its next request
  await t.clock.advance(2_000)
  await $.turn.complete(done())
  await t.clock.settle()
  expect(t.writes).toEqual([])

  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()
  expect((await bandRows(ui)).slice(0, 2)).toEqual([`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 10m03s`, totals('52K', '2.6K')])
  expect(t.writes).toEqual([{ key: 'run:session-a', value: record(603_000, 52_000, 2_600, 1_003_000) }])
})

// Cost

// The totals' row on the band, with its cost.
const totalsRow = async (ui: Parameters<typeof bandRows>[0]) => (await bandRows(ui))[1]
const costOf = (row?: string) => row?.replace(/^.* · out: \S+/, '')

test('each model is credited what the ledger grew by its stop chunk; what grew between requests is other', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, agents: [agent('a', 'scout-a')], ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 1.2 }, { model: 'claude-haiku-5-5', spend: 0.05 })

  await $.turn.start(main())
  await request($)
  t.ledger!.usd += 0.02                          // a side query of the engine's, between requests
  await $.turn.start(sub('a'))
  await request($, 'a')
  await $.turn.complete(done('a'))
  await $.turn.complete(done())
  await t.clock.settle()

  expect((await bandRows(ui)).slice(1)).toEqual([
    `${slot('total')}in: 2.0K · cache r: 0 · cache w: 0 · out: 600 · ~$1.27 (opus-5.5 ~$1.20 · haiku-5.5 ~$0.0500 · other ~$0.0200)`,
  ])
  expect((await ui.find({ type: 'Text', text: /^haiku-5\.5$/ }))?.props.color).toBe('ide')
})

test('without a band the cost joins the main segment of the status line, and nothing is written', async ($, on) => {
  const t = rig(on, { store: {}, ledger: 0 })
  t.steps.push({ spend: 0.3 })

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  await t.clock.settle()
  await $.session.end(end('prompt_input_exit'))

  expect(t.statuses.at(-1)).toBe('done · tok/s: 0.0 [opus-5.5] · run: 0s · in: 1.0K · cache r: 0 · cache w: 0 · out: 300 · ~$0.3000 (opus-5.5 ~$0.3000)')
  expect(t.writes).toEqual([])
})

test('after main\'s turn the ledger is read every 5s for 30s, so what the engine spends then shows, and is written', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 1 })

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  await t.clock.settle()
  const calls = t.usageCalls
  await t.clock.advance(3_000)
  t.ledger!.usd += 0.25                          // the engine's own work after the turn: no event tells of it
  await t.clock.advance(2_000)
  expect(costOf(await totalsRow(ui))).toBe(' · ~$1.25 (opus-5.5 ~$1.00 · other ~$0.2500)')

  await t.clock.advance(60_000)
  expect(t.usageCalls - calls).toBe(6)
  t.ledger!.usd += 0.5                           // past the 30s: read only by the next turn
  await t.clock.advance(60_000)
  expect(costOf(await totalsRow(ui))).toBe(' · ~$1.25 (opus-5.5 ~$1.00 · other ~$0.2500)')

  await $.session.end(end('prompt_input_exit'))
  expect((t.writes.at(-1)?.value as { cost?: unknown }).cost).toEqual({ usd: 1.25, byModel: { 'opus-5.5': 1 } })
})

test('the reading after a turn stops at main\'s next turn and at the session\'s end', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  await t.clock.settle()
  let calls = t.usageCalls
  await t.clock.advance(5_000)
  expect(t.usageCalls - calls).toBe(1)
  await $.turn.start(main('t2'))                 // the same session: nothing loads, nothing reads
  await t.clock.advance(60_000)
  expect(t.usageCalls - calls).toBe(1)

  await request($)
  await $.turn.complete(done())
  await t.clock.settle()
  calls = t.usageCalls
  await $.session.end(end('prompt_input_exit'))
  await t.clock.advance(60_000)
  expect(t.usageCalls).toBe(calls)
})

test('the figure the engine pushes after a turn applies with no model, and costs no host call', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 1 })

  await $.turn.start(main())
  await request($)
  await t.clock.settle()
  const calls = t.usageCalls
  expect(await measure($, 1.5)).toEqual({ changed: ['cost'] })
  await t.clock.settle()

  expect(t.usageCalls).toBe(calls)
  expect(costOf(await totalsRow(ui))).toBe(' · ~$1.50 (opus-5.5 ~$1.00 · other ~$0.5000)')
})

test('readings apply in the order asked: a late answer holds back the ones after it', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 1 })
  t.usageMs = call => (call === 0 ? 5_000 : 0)   // the reading as the request goes out answers last

  await $.turn.start(main())
  await t.clock.settle()
  await request($)
  await t.clock.settle()
  // Applied as they land, the stop's figure would be the mark and the request's 0 would come after it.
  expect(costOf(await totalsRow(ui))).toBe('')
  await t.clock.advance(5_000)
  expect(costOf(await totalsRow(ui))).toBe(' · ~$1.00 (opus-5.5 ~$1.00)')
})

test('what the ledger grew while main\'s tools ran, between two of its requests, is no model\'s', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 1, tools: ['Read'] }, { spend: 0.5 })

  await $.turn.start(main())
  await request($)
  t.ledger!.usd += 0.25                          // a side query of the engine's while the tool runs
  await request($)
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$1.75 (opus-5.5 ~$1.50 · other ~$0.2500)')
})

test('one reading after a turn at a time: a second turn end starts it over, it does not run twice', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  await $.turn.complete(done())
  await t.clock.settle()
  const calls = t.usageCalls
  await t.clock.advance(60_000)

  expect(t.usageCalls - calls).toBe(6)
})

test('no reading after a turn starts once the session ended, for a turn end the hooks beneath held past it', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0, holdMs: id => (id === undefined ? 5_000 : 0) })

  await $.turn.start(main())
  await request($)
  const completing = $.turn.complete(done())
  await t.clock.settle()
  await $.session.end(end('prompt_input_exit'))
  await t.clock.advance(5_000)
  await completing
  await t.clock.settle()
  const calls = t.usageCalls
  await t.clock.advance(60_000)

  expect(t.usageCalls).toBe(calls)
})

test('a figure the engine pushed before a subagent\'s reading, delivered after it, credits no model twice', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  // In the order the requests go out: main, then b, then a.
  t.steps.push({ spend: 1 }, { model: 'claude-sonnet-5-5', spend: 0.25 }, { model: 'claude-haiku-5-5', spend: 0.5 })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('b'))
  await $.turn.start(sub('a'))
  const b = openRequest($, 'b')
  await b.next()                                 // b's request is out; its answer comes last
  await request($, 'a')
  await measure($, 1)                            // taken before a's response, delivered after it
  await drain(b)
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$1.75 (opus-5.5 ~$1.00 · haiku-5.5 ~$0.5000 · sonnet-5.5 ~$0.2500)')
})

test('after /clear the next turn reads the ledger again, at its end and for 30s after', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  await t.clock.settle()
  await $.session.end(end('clear'))
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await request($)
  await $.turn.complete(done())
  await t.clock.settle()
  const calls = t.usageCalls
  await t.clock.advance(60_000)

  expect(t.usageCalls - calls).toBe(6)
})

const stored = (usd: number, byModel: Record<string, number>) => ({ ...record(60_000, 5_000, 500, 1), cost: { usd, byModel } })

test('resumed where the engine restored the total, the stored cost is not counted twice', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': stored(1.5, { 'opus-5.5': 1.25 }) }, ledger: 1.5 })
  const ui = await mountBand($)
  t.steps.push({ spend: 0.5 })

  await $.turn.start(main())
  await t.clock.settle()
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$2.00 (opus-5.5 ~$1.75 · other ~$0.2500)')
  expect(t.writes.at(-1)?.value).toEqual({ ...record(61_000, 6_000, 800, 1_001_000), cost: { usd: 2, byModel: { 'opus-5.5': 1.75 } } })
})

test('resumed where the engine holds more than was stored, the ledger shows and the stored total adds nothing', async ($, on) => {
  // A side query ran after the last save: the engine's total is past the stored one.
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': stored(1.5, { 'opus-5.5': 1.25 }) }, ledger: 1.75 })
  const ui = await mountBand($)
  t.steps.push({ spend: 0.5 })

  await $.turn.start(main())
  await t.clock.settle()
  await request($)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$2.25 (opus-5.5 ~$1.75 · other ~$0.5000)')
})

test('resumed where the engine starts from zero and the store answers after the first response, all of the stored cost counts', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': stored(1.5, { 'opus-5.5': 1.25 }) }, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 0.5 })
  t.getMs = 3_000

  await $.turn.start(main())
  await request($)
  await t.clock.settle()
  await t.clock.advance(3_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$2.00 (opus-5.5 ~$1.75 · other ~$0.2500)')
})

test('a reading of the session before, landing after a /resume, is not the resumed session\'s mark: its stored cost counts once', async ($, on) => {
  const t = rig(on, {
    surfaces: ['terminal'],
    store: { 'run:session-b': stored(3, { 'opus-5.5': 3 }) },
    ledger: 0,
    holdMs: id => (id === undefined ? 5_000 : 0),
  })
  const ui = await mountBand($)
  t.steps.push({ spend: 1 }, { spend: 0.5 })

  await $.turn.start(main())
  await t.clock.settle()
  await request($)
  const completing = $.turn.complete(done())     // held beneath past the resume
  await t.clock.settle()
  await $.session.end(end('resume'))
  const calls = t.usageCalls
  await t.clock.advance(5_000)                   // main's turn end lands while the ledger still holds a's 1.00
  await completing
  await measure($, 1)                            // a's figure, pushed late
  await t.clock.settle()
  expect(t.usageCalls).toBe(calls)

  t.ledger = { usd: 3 }                          // the engine restores b
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await t.clock.settle()
  await request($)
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$3.50 (opus-5.5 ~$3.50)')
})

// A subagent's request while session.end writes the store, on the ledger of the session that ends.
const subagentSpendsAsTheSessionEnds = async ($: Engine, t: ReturnType<typeof rig>, reason: 'resume' | 'clear') => {
  t.steps.push({ spend: 1 })
  await $.turn.start(main())
  await t.clock.settle()
  await request($)
  await $.turn.start(sub('a'))
  await $.turn.complete(done())
  await t.clock.settle()
  t.setMs = 1_000
  const ending = $.session.end(end(reason))
  await t.clock.settle()
  t.steps.push({ model: 'claude-haiku-5-5', spend: 0.25 })
  await request($, 'a')                          // lands in a's ledger: 1.25
  await t.clock.advance(1_000)
  await ending
  t.setMs = 0
}

test('a subagent\'s request while the session ends, on its ledger, is not the resumed session\'s mark', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-b': stored(3, { 'opus-5.5': 3 }) }, ledger: 0 })
  const ui = await mountBand($)
  await subagentSpendsAsTheSessionEnds($, t, 'resume')
  t.ledger = { usd: 3 }                          // the engine restores b
  t.session.id = 'session-b'
  t.steps.push({ spend: 0.5 })
  await $.turn.start(main('t2'))
  await t.clock.settle()
  await request($)
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$3.50 (opus-5.5 ~$3.50)')
})

test('a subagent\'s request while /clear ends the session credits nothing the new session\'s total does not hold', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  await subagentSpendsAsTheSessionEnds($, t, 'clear')
  t.ledger = { usd: 0 }                          // the engine starts the new session from zero
  t.session.id = 'session-b'
  t.steps.push({ spend: 0.5 })
  await $.turn.start(main('t2'))
  await t.clock.settle()
  await request($)
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$0.5000 (opus-5.5 ~$0.5000)')
})

test('a subagent turn that starts after the session ended opens no reading of the ledger', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-b': stored(3, { 'opus-5.5': 3 }) }, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 1 })
  await $.turn.start(main())
  await t.clock.settle()
  await request($)
  await $.turn.complete(done())
  await t.clock.settle()
  await $.session.end(end('resume'))
  await $.turn.start(sub('b'))
  t.steps.push({ model: 'claude-haiku-5-5', spend: 0.25 })
  await request($, 'b')                          // still a's ledger: 1.25
  await t.clock.settle()
  t.ledger = { usd: 3 }
  t.session.id = 'session-b'
  t.steps.push({ spend: 0.5 })
  await $.turn.start(main('t2'))
  await t.clock.settle()
  await request($)
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$3.50 (opus-5.5 ~$3.50)')
})

test('resumed where the engine starts from zero, the stored cost carries on', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': stored(1.5, { 'opus-5.5': 1.25 }) }, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 0.5 })

  await $.turn.start(main())
  await t.clock.settle()
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$2.00 (opus-5.5 ~$1.75 · other ~$0.2500)')
  expect(t.writes.at(-1)?.value).toEqual({ ...record(61_000, 6_000, 800, 1_001_000), cost: { usd: 2, byModel: { 'opus-5.5': 1.75 } } })
})

test('a stored cost no reading can settle shows and is written as stored, never less', async ($, on) => {
  // No ledger answers.
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': stored(1.5, { 'opus-5.5': 1.25 }) } })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$1.50 (opus-5.5 ~$1.25 · other ~$0.2500)')
  expect(t.writes.at(-1)?.value).toEqual({ ...record(61_000, 6_000, 800, 1_001_000), cost: { usd: 1.5, byModel: { 'opus-5.5': 1.25 } } })
})

test('a reading asked before a /resume that lands after it is dropped, and the resumed session carries its own cost', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-b': stored(1, { 'opus-5.5': 1 }) }, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 2 }, { spend: 0.5 })

  await $.turn.start(main())
  await t.clock.settle()
  await request($)
  t.usageMs = () => 5_000                        // the reading at the turn's end answers late: 2.00
  await $.turn.complete(done())
  await $.session.end(end('resume'))
  expect(t.writes.at(-1)).toEqual({ key: 'run:session-a', value: { ...record(0, 1_000, 300, 1_000_000), cost: { usd: 2, byModel: { 'opus-5.5': 2 } } } })

  // Session b comes back with the engine starting from zero; the late reading of a is dropped.
  t.usageMs = () => 0
  t.ledger = { usd: 0 }
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await t.clock.settle()
  await request($)
  await t.clock.advance(5_000)

  // Settled against the late 2.00, the stored 1.00 would be lost.
  expect(await totalsRow(ui)).toBe(`${slot('total')}in: 6.0K · cache r: 0 · cache w: 0 · out: 800 · ~$1.50 (opus-5.5 ~$1.50)`)
})

test('/clear starts the cost from zero for the session that follows', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 1 }, { spend: 0.25 })

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  await $.session.end(end('clear'))
  t.ledger = { usd: 0 }                          // the engine's total starts over too
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await t.clock.settle()
  await request($)
  await t.clock.settle()

  expect(await totalsRow(ui)).toBe(`${slot('total')}in: 1.0K · cache r: 0 · cache w: 0 · out: 300 · ~$0.2500 (opus-5.5 ~$0.2500)`)
})

test('where the host keeps no ledger the totals are the tokens alone, and the record has no cost', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  t.ledger = undefined

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(await totalsRow(ui)).toBe(`${slot('total')}in: 1.0K · cache r: 0 · cache w: 0 · out: 300`)
  expect(t.writes.at(-1)?.value).toEqual(record(1_000, 1_000, 300, 1_001_000))
})

test('a model with no known price in the ledger marks the total', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: {}, ledger: 0 })
  const ui = await mountBand($)
  t.steps.push({ spend: 1 })
  t.ledger!.hasUnknownPrice = true

  await $.turn.start(main())
  await request($)
  await t.clock.settle()

  expect(costOf(await totalsRow(ui))).toBe(' · ~$1.00? (opus-5.5 ~$1.00)')
})
