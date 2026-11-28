import type { AgentStatus, On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { agent, agentRun, ask, bandRows, beneath, done, end, figures, head, main, mountBand, request, rig, run, runOf, sub } from './run-test-rig.ts'

// How long agents ran, as the run figure and the subagent rows show it.

test('the run is the time any loop was busy, counted once, a background agent past main, never the idle time', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a'), agent('b', 'scout-b')] })

  await $.turn.start(main())                     // 1_000s
  await request($)
  await t.clock.advance(1_000)
  await $.turn.start(sub('a'))
  await $.turn.start(sub('b'))
  await request($, 'a')
  await request($, 'b')
  await t.clock.settle()
  await t.clock.advance(3_000)
  await $.turn.complete(done())                  // main ends at 4s; a and b run on
  expect(run(t.statuses)).toBe('4s')
  expect(agentRun(t.statuses, 'scout-a')).toBe('3s')

  await t.clock.advance(3_000)
  await $.turn.complete(done('a'))
  await t.clock.advance(2_000)
  await $.turn.complete(done('b'))               // the last loop ends at 9s
  expect(run(t.statuses)).toBe('9s')

  await t.clock.advance(3_600_000)               // an idle hour
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  expect(run(t.statuses)).toBe('10s')
})

test('an agent woken twelve hours later adds only its own turns, and its row starts again from zero', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  await t.clock.advance(5_000)
  await $.turn.complete(done('a'))
  await $.turn.complete(done())
  expect(run(t.statuses)).toBe('5s')

  await t.clock.advance(12 * 3_600_000)
  await $.turn.start(sub('a'))                   // named in its first run: it counts from its start
  await request($, 'a')
  expect(agentRun(t.statuses, 'scout-a')).toBe('0s')
  await t.clock.advance(3_000)
  await request($, 'a')
  expect(agentRun(t.statuses, 'scout-a')).toBe('3s')
  await $.turn.complete(done('a'))
  expect(run(t.statuses)).toBe('8s')
})

test('a question waiting an hour on the person is not counted', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(2_000)
  t.answers.push({ ms: 3_600_000 })
  const question = ask($, 'AskUserQuestion')
  await t.clock.settle()
  await t.clock.advance(3_600_000)
  expect(await question).toBe('answered')
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect(run(t.statuses)).toBe('3s')
})

test('a plan approval waits the same way, and a subagent busy meanwhile still counts', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  t.answers.push({ ms: 1_800_000 })
  const approval = ask($, 'ExitPlanMode')
  await t.clock.settle()
  await t.clock.advance(600_000)
  await $.turn.complete(done('a'))               // ten minutes of the half hour had an agent at work
  await t.clock.advance(1_200_000)
  expect(await approval).toBe('answered')
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect(run(t.statuses)).toBe('10m01s')
})

test('two questions open at once: the run goes on only after the last answer', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  t.answers.push({ ms: 4_000 }, { ms: 7_000 })
  const one = ask($, 'AskUserQuestion')
  const two = ask($, 'AskUserQuestion')
  await t.clock.settle()
  await t.clock.advance(7_000)
  expect([await one, await two]).toEqual(['answered', 'answered'])
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect(run(t.statuses)).toBe('2s')
})

test('a question cut short with its turn changes nothing when it settles, not even the next turn with a question of its own', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(1_000)
  t.answers.push({ ms: 10_000, fail: true }, { ms: 8_000 })
  const cut = ask($, 'AskUserQuestion')          // asked at 1s, settles at 11s
  await t.clock.settle()
  await t.clock.advance(1_000)
  await $.turn.complete(done(undefined, { isAborted: true }))
  await t.clock.advance(8_000)
  await $.turn.start(main('t2'))                 // 10s
  await request($)
  await t.clock.advance(1_000)
  expect(await cut).toBe('failed')
  await t.clock.advance(1_000)
  const own = ask($, 'AskUserQuestion')          // 12s, answered at 20s
  await t.clock.settle()
  await t.clock.advance(8_000)
  expect(await own).toBe('answered')
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  // 0-1s, then 10-12s, then 20-21s.
  expect(run(t.statuses)).toBe('4s')
})

test('the hooks beneath turn.complete add nothing: the clock stopped as they began', async ($, on) => {
  const t = rig(on, { holdMs: id => (id === undefined ? 5_000 : 0) })

  await $.turn.start(main())
  await request($)
  await t.clock.advance(3_000)
  const ending = $.turn.complete(done())
  await t.clock.settle()
  await t.clock.advance(2_000)
  // A loop no list names reads the clock and redraws while those hooks run, and counts nothing.
  await request($, 'x')
  expect(run(t.statuses)).toBe('3s')
  await t.clock.advance(3_000)
  await ending

  expect(run(t.statuses)).toBe('3s')
})

test('a name that lands while turn.complete waits on the hooks beneath does not reopen the turn, and the summary has it', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')], listMs: 6_000, holdMs: id => (id === 'a' ? 5_000 : 0) })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')                          // its lookup answers at 6s
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.advance(2_000)
  const ending = $.turn.complete(done('a'))      // 3s; the hooks beneath run until 8s
  await t.clock.settle()
  await t.clock.advance(5_000)
  await ending
  expect(t.logs.at(-1)).toMatch(/^agent scout-a {2}reqs: 1 /)

  await t.clock.advance(2_000)
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  // Main's two seconds: the agent's turn closed before it had a name, and stays closed.
  expect(run(t.statuses)).toBe('2s')
})

test('a clock that rejects blocks no turn, and the figures come back with the requests that read it', async ($, on) => {
  let now = 1_000_000
  let broken = true
  on('clock.now', () => {
    if (broken) throw new Error('no clock')
    return { value: now } as never
  })
  const t = beneath(on, async () => {}, { agents: [agent('a', 'scout-a')] })

  expect(await $.turn.start(main())).toEqual({ turnId: 't1' })
  expect(await $.turn.start(sub('a'))).toEqual({ turnId: 'a' })
  expect((await request($)).answer).toBe('abcd')
  expect(t.statuses).toEqual([])

  broken = false
  now += 2_000
  await request($)
  await request($, 'a')
  for (let i = 0; i < 50; i++) await Promise.resolve()
  expect(run(t.statuses)).toBe('0s')
  expect(agentRun(t.statuses, 'scout-a')).toBe('0s')

  now += 3_000
  await request($, 'a')
  expect(run(t.statuses)).toBe('3s')
  expect(agentRun(t.statuses, 'scout-a')).toBe('3s')

  broken = true
  now += 60_000
  expect((await $.turn.complete(done('a'))).text).toBe('')
  expect((await $.turn.complete(done())).text).toBe('')
  // Both ended at the last time read.
  expect(head(t.statuses.at(-1))).toBe('done')
  expect(figures(t.statuses.at(-1))).toBe('tok/s: 0.0 [opus-5.5] · run: 3s · in: 3.0K · cache r: 0 · cache w: 0 · out: 900')
})

test('an answered question returns what the tool returned, a failed one fails on, and the clock runs again after both', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  t.answers.push({ ms: 5_000 })
  const answered = $.tool.call({ tool: 'AskUserQuestion', questions: [] } as never)
  await t.clock.settle()
  await t.clock.advance(5_000)
  expect(((await answered) as { result: unknown }).result).toEqual({ answers: { q: 'yes' } })

  t.answers.push({ ms: 5_000, fail: true })
  const failed = ask($, 'ExitPlanMode')
  await t.clock.settle()
  await t.clock.advance(5_000)
  expect(await failed).toBe('failed')
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect(run(t.statuses)).toBe('1s')
})

test('an agent no list names, or a teammate, adds nothing', async ($, on) => {
  const t = rig(on, { agents: [agent('tm', 'helper', { type: 'teammate' })] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('x'))
  await request($, 'x')
  await $.turn.start(sub('tm'))
  await request($, 'tm')
  await t.clock.settle()
  await t.clock.advance(1_000)
  await $.turn.complete(done())
  await t.clock.advance(9_000)
  await $.turn.complete(done('x'))
  await $.turn.complete(done('tm'))
  await $.turn.start(main('t2'))
  await request($)
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect(run(t.statuses)).toBe('2s')
})

test('with no band, the status line changes with the figures and the status, and once more as the main turn ends', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  // The request going out, then its figure.
  expect(t.statuses.map(head)).toEqual(['think', 'think'])
  expect(figures(t.statuses[0])).toBeUndefined()
  await t.clock.advance(2_000)
  t.answers.push({ ms: 3_600_000 })
  const question = ask($, 'AskUserQuestion')
  await t.clock.settle()
  expect(head(t.statuses.at(-1))).toBe('ask')
  await t.clock.advance(3_600_000)
  await question
  // The question shows while it waits and goes with the answer; the hour is not run time.
  expect(t.statuses.map(head)).toEqual(['think', 'think', 'ask', 'think'])
  expect(t.statuses.slice(1).map(runOf)).toEqual(['0s', '2s', '2s'])
  await t.clock.advance(1_000)
  await $.turn.complete(done())

  expect(t.statuses.map(head)).toEqual(['think', 'think', 'ask', 'think', 'done'])
  expect(run(t.statuses)).toBe('3s')
})

// The ticker: on the band, the run moves each second while a loop is busy.

test('on the band the run moves each second while a loop is busy, and the ticker ends once all are idle', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'] })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.settle()
  const draws = t.draws
  await t.clock.advance(3_000)
  expect(t.draws - draws).toBe(3)                // one redraw a second
  expect(runOf((await bandRows(ui))[0])).toBe('3s')

  await $.turn.complete(done())
  await t.clock.settle()
  const periods = t.ticker.periods
  await t.clock.advance(10_000)
  expect(t.ticker.periods).toBe(periods)         // no period asked while idle
  expect(t.draws - draws).toBe(4)                // and one as the turn's end turns the status to done
  expect(head((await bandRows(ui))[0])).toBe('done')
  expect(runOf((await bandRows(ui))[0])).toBe('3s')
})

test('past an hour the main row is drawn again only as the minute turns', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], store: { 'run:session-a': { run: 3_570_000, in: 0, out: 0, at: 1 } } })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.settle()
  expect(runOf((await bandRows(ui))[0])).toBe('59m30s')
  const draws = t.draws
  await t.clock.advance(30_000)
  expect(runOf((await bandRows(ui))[0])).toBe('1h00m')
  expect(t.draws - draws).toBe(30)
  await t.clock.advance(59_000)
  expect(t.draws - draws).toBe(30)               // 1h00m all that minute
  await t.clock.advance(1_000)
  expect(runOf((await bandRows(ui))[0])).toBe('1h01m')
  expect(t.draws - draws).toBe(31)
})

test('a question stops the ticker, and the answer starts it again', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'] })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(2_000)
  t.answers.push({ ms: 60_000 })
  const question = ask($, 'AskUserQuestion')
  await t.clock.settle()
  const periods = t.ticker.periods
  await t.clock.advance(59_000)
  expect(t.ticker.periods).toBe(periods)
  expect(runOf((await bandRows(ui))[0])).toBe('2s')

  await t.clock.advance(1_000)
  expect(await question).toBe('answered')
  await t.clock.advance(3_000)
  expect(t.ticker.periods).toBeGreaterThan(periods)
  expect(runOf((await bandRows(ui))[0])).toBe('5s')
})

test('with no band there is no ticker', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  await t.clock.advance(5_000)

  expect(t.ticker.periods).toBe(0)
  // The request going out and its figure; nothing each second.
  expect(t.statuses.map(head)).toEqual(['think', 'think'])
  expect(t.statuses.length).toBe(2)
})

test('the band leaving mid-run ends the ticker', async ($, on) => {
  const t = rig(on)
  const ui = await mountBand($, 'desktop')

  await $.turn.start(main())
  await request($)
  t.surfaces = ['desktop']
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await t.clock.advance(2_000)
  expect(runOf((await bandRows(ui))[0])).toBe('2s')

  t.surfaces = []
  await $.session.detach({ surface: 'desktop', clientId: 'desktop:default', reason: 'detach' })
  await t.clock.settle()
  const periods = t.ticker.periods
  await t.clock.advance(5_000)
  expect(t.ticker.periods).toBe(periods)
  expect(await bandRows(ui)).toEqual([])
})

// Agents that ended unheard: checked against $.agent.list() as main ends and each minute after.

const STATES = ['pending', 'running', 'waiting', 'idle', 'completed', 'failed', 'killed', 'absent'] as const

test('as main ends, an agent the engine no longer runs stops counting and leaves its row', async ($, on) => {
  const ids = STATES.map((_, i) => `a${i}`)
  const t = rig(on, { surfaces: ['terminal'], agents: ids.map(id => agent(id, `scout-${id}`)) })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  for (const id of ids) {
    await $.turn.start(sub(id))
    await request($, id)
  }
  await t.clock.settle()
  expect((await bandRows(ui)).length).toBe(2 + ids.length)

  t.agents = ids.flatMap((id, i) => (STATES[i] === 'absent' ? [] : [agent(id, `scout-${id}`, { status: STATES[i] as AgentStatus })]))
  await $.turn.complete(done())
  await t.clock.settle()

  const rows = await bandRows(ui)
  expect(rows.slice(2).map(r => r.trim().split(' ')[0])).toEqual(['scout-a0', 'scout-a1', 'scout-a2'])
})

test('agents that all ended unheard stop the run', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], agents: [agent('a', 'scout-a')] })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.advance(2_000)
  t.agents = [agent('a', 'scout-a', { status: 'completed' })]
  await $.turn.complete(done())
  await t.clock.advance(5_000)

  expect(runOf((await bandRows(ui))[0])).toBe('2s')
})

test('a list that fails ends nothing', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], agents: [agent('a', 'scout-a')] })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  t.listFails = true
  await $.turn.complete(done())
  await t.clock.advance(3_000)

  const rows = await bandRows(ui)
  expect(runOf(rows[0])).toBe('3s')
  expect(rows[2]).toBe('  scout-a [opus-5.5] 0.0 · 3s')
})

test('a stuck agent is ended within a minute while main is idle', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], agents: [agent('a', 'scout-a')] })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await $.turn.complete(done())                  // still running then: kept
  await t.clock.settle()
  t.agents = [agent('a', 'scout-a', { status: 'completed' })]
  await t.clock.advance(90_000)

  expect(runOf((await bandRows(ui))[0])).toBe('1m00s')
  expect(t.ticker.periods).toBeLessThan(70)      // idle since: no period after
})

test('a stuck agent is ended within a minute while main waits on the person', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], agents: [agent('a', 'scout-a')] })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  t.agents = [agent('a', 'scout-a', { status: 'completed' })]
  t.answers.push({ ms: 3_600_000 })
  void ask($, 'AskUserQuestion')
  await t.clock.advance(90_000)

  expect(runOf((await bandRows(ui))[0])).toBe('1m00s')
  expect((await bandRows(ui)).length).toBe(2)
})

test('while main is at work the agents are not checked', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  const lists = t.lists
  await t.clock.advance(150_000)

  expect(t.lists).toBe(lists)
})

test('an agent woken while the list is on its way keeps its new turn', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], agents: [agent('a', 'scout-a')], listMs: 1_000 })
  const ui = await mountBand($)

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.advance(1_000)                   // named
  t.agents = [agent('a', 'scout-a', { status: 'idle' })]
  await $.turn.complete(done())                  // the list answers at 2s
  await $.turn.complete(done('a'))
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.advance(1_000)
  await t.clock.advance(3_000)

  const rows = await bandRows(ui)
  expect(runOf(rows[0])).toBe('5s')
  expect(rows[2]).toBe('  scout-a [opus-5.5] 0.0 · 4s')
})

test('with no subagent turn open, main ending asks no list', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'] })

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  await t.clock.settle()

  expect(t.lists).toBe(0)
})

test('a turn.complete that comes after the agent was ended still logs its summary', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'], agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  t.agents = [agent('a', 'scout-a', { status: 'killed' })]
  await $.turn.complete(done())
  await t.clock.advance(4_000)
  await $.turn.complete(done('a'))

  expect(t.logs.at(-1)).toMatch(/^agent scout-a {2}reqs: 1 /)
})

// A clock the test sets by hand that refuses the next `refuse` reads, and answers that wait for the test.

const handClock = (on: On) => {
  const c = { now: 1_000_000, refuse: 0 }
  on('clock.now', () => {
    if (c.refuse) {
      c.refuse--
      throw new Error('no clock')
    }
    return { value: c.now } as never
  })
  return c
}

const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}

test('an answer the clock could not time adds no wait: the run goes on at the next request', async ($, on) => {
  const c = handClock(on)
  const gates: (() => void)[] = []
  const t = beneath(on, () => new Promise<void>(open => gates.push(open)), {})

  await $.turn.start(main())
  await request($)
  c.now += 2_000
  t.answers.push({ ms: 1 })
  const question = ask($, 'AskUserQuestion')
  await settle()
  c.now += 3_600_000
  c.refuse = 1
  gates.shift()!()
  expect(await question).toBe('answered')
  await request($)
  c.now += 1_000
  await $.turn.complete(done())

  expect(run(t.statuses)).toBe('3s')
})

test('a start the clock could not time opens at the first request, never at a mark from before the idle hour', async ($, on) => {
  const c = handClock(on)
  const t = beneath(on, async () => {}, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await settle()
  c.now += 2_000
  await $.turn.complete(done('a'))
  await $.turn.complete(done())
  expect(run(t.statuses)).toBe('2s')

  c.now += 3_600_000
  c.refuse = 1
  await $.turn.start(main('t2'))
  await request($)
  c.now += 1_000
  await $.turn.complete(done())
  expect(run(t.statuses)).toBe('3s')

  c.now += 3_600_000
  c.refuse = 1
  await $.turn.start(sub('a'))
  await request($, 'a')
  c.now += 1_000
  await request($, 'a')
  expect(agentRun(t.statuses, 'scout-a')).toBe('1s')
  await $.turn.complete(done('a'))
  await $.turn.start(main('t3'))
  await request($)
  expect(run(t.statuses)).toBe('4s')
})

test('a subagent question holds that agent, not main', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  t.answers.push({ ms: 3_600_000 })
  const question = $.tool.call({ tool: 'AskUserQuestion', questions: [], agentId: 'a' } as never)
  await t.clock.settle()
  await t.clock.advance(3_600_000)
  await question
  await t.clock.advance(1_000)
  await $.turn.complete(done('a'))
  await $.turn.start(main('t2'))
  await request($)

  expect(run(t.statuses)).toBe('1s')
})

test('a later run whose start went unheard shows its own time from zero', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.advance(5_000)
  await $.turn.complete(done('a'))
  await $.turn.complete(done())
  await t.clock.advance(3_600_000)
  await request($, 'a')                          // woken, its turn.start never heard
  expect(agentRun(t.statuses, 'scout-a')).toBe('0s')
  await t.clock.advance(2_000)
  await request($, 'a')
  expect(agentRun(t.statuses, 'scout-a')).toBe('2s')
})

test('an agent ended unheard and woken later without a heard start shows its new run from zero', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  t.agents = [agent('a', 'scout-a', { status: 'completed' })]
  await $.turn.complete(done())                  // ended here, with no turn.complete of its own
  await t.clock.settle()
  t.agents = [agent('a', 'scout-a')]
  await t.clock.advance(3_600_000)
  await request($, 'a')

  expect(agentRun(t.statuses, 'scout-a')).toBe('0s')
  expect(run(t.statuses)).toBe('0s')
})

test('a /clear with no time ever read still starts the run from zero', async ($, on) => {
  const c = handClock(on)
  const t = beneath(on, async () => {}, { store: { 'run:session-a': { run: 3_600_000, in: 0, out: 0, at: 1 } } })
  c.refuse = 2

  await $.turn.start(main())                     // the stored hour is added in, with no time read
  await settle()
  await $.session.end(end('clear'))
  t.session.id = 'session-b'
  await $.turn.start(main('t2'))
  await request($)
  c.now += 1_000
  await $.turn.complete(done())

  expect(run(t.statuses)).toBe('1s')
})
