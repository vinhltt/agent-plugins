import { expect, test } from 'claude-code/testing'
import { agent, bandRows, done, end, main, mountBand, request, rig, runOf, slot, sub } from './run-test-rig.ts'

// The run and token totals of a session, across a /clear, a resume, another process and a reload.
// Requests take no time and each spends 1.0K in and 300 out; the clock starts at 1_000_000.

const record = (run: number, inTok: number, out: number, at: number) => ({ run, in: inTok, out, at })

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
  expect((await bandRows(ui))[0]).toBe(`${slot('think')}tok/s: 0.0 [opus-5.5] · run: 2s · in: 1.0K · out: 300`)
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

  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 6s · in: 2.0K · out: 600`)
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
  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 6s · in: 2.0K · out: 600`)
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

  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 1s · in: 1.0K · out: 300`)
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
  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 1s · in: 1.0K · out: 300`)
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

  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 6s · in: 1.0K · out: 300`)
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

  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 6s · in: 1.0K · out: 300`)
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
  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 1m02s · in: 7.0K · out: 1.1K`)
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
  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 2s · in: 1.0K · out: 300`)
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
    `${slot('think')}tok/s: 0.0 [opus-5.5] · run: 2s · in: 1.0K · out: 300`,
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
  expect((await bandRows(ui))[0]).toBe(`${slot('done')}tok/s: 0.0 [opus-5.5] · run: 10m03s · in: 52K · out: 2.6K`)
  expect(t.writes).toEqual([{ key: 'run:session-a', value: record(603_000, 52_000, 2_600, 1_003_000) }])
})
