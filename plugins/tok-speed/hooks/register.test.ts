import type { AgentInfo, On, RenderSurface, TurnStepChunk, TurnStepInput, TurnStepResult, TurnUsage } from 'claude-code'
import { type Engine, expect, mock, test } from 'claude-code/testing'
import { figures, head, slot } from './run-test-rig.ts'

const usage = { input_tokens: 1000, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 85000, model: 'claude-opus-5-5' }

const step = (agentId?: string, model = 'claude-opus-5-5', effort?: TurnStepInput['effort']): TurnStepInput =>
  ({ turnId: 't1', index: 0, model, messageCount: 3, ...(agentId ? { agentId } : {}), ...(effort !== undefined ? { effort } : {}) })

interface EngineOptions {
  // What $.agent.list() answers.
  agents?: AgentInfo[]
  // Overrides `agents` per call (0-based); throwing rejects that call.
  list?: (call: number) => AgentInfo[]
  // The n-th step throws after this many text chunks.
  failAt?: (n: number) => number | undefined
  // The stop chunk's usage for the n-th step the engine runs (0-based); null sends a stop without usage.
  usageFor?: (e: TurnStepInput, n: number) => TurnUsage | null
  // What $.session.surfaces() answers at each ask, now or later; throwing rejects it. None, as in a -p run, by default.
  surfaces?: () => readonly RenderSurface[] | Promise<readonly RenderSurface[]>
}

// Stands in for the engine and its clock: time is scripted, so every figure is exact.
// 1s to first token, 40 chunks 75ms apart, the stop chunk 75ms after the last one.
const fakeEngine = (on: On, opts: EngineOptions = {}) => {
  let now = 1_000_000
  let steps = 0
  let listCalls = 0
  // A hook standing at the bottom answers with { value }, as the engine would.
  on('clock.now', () => ({ value: now }) as never)
  on('agent.list', () => ({ value: opts.list ? opts.list(listCalls++) : (listCalls++, opts.agents ?? []) }) as never)
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('session.surfaces', async () => ({ value: opts.surfaces ? await opts.surfaces() : [] }) as never)
  on('session.attach', (_$, e) => ({ clientId: e.clientId }))
  on('session.detach', (_$, e) => ({ clientId: e.clientId }))
  // The session's totals load and save as they would; `clock.every` gets no answer, so the
  // ticker never runs and every figure here moves only with the requests.
  on('session.id', () => ({ value: 'session-1' }) as never)
  mock.store(on)
  on('turn.step', async function* (_$, e): AsyncGenerator<TurnStepChunk, TurnStepResult> {
    const n = steps++
    const u = opts.usageFor ? opts.usageFor(e, n) : usage
    const failAt = opts.failAt?.(n)
    now += 1000
    for (let i = 0; i < 40; i++) {
      if (i === failAt) throw new Error('request failed')
      if (i > 0) now += 75
      yield { kind: 'text', index: 0, text: 'abcd' }
    }
    now += 75
    yield { kind: 'stop', stopReason: 'end_turn', usage: u }
    return { turnId: 't1', index: 0, answer: 'abcd'.repeat(40), toolUses: [], stopReason: 'end_turn', usage }
  })
  return { listCalls: () => listCalls }
}

const capture = (on: On) => {
  const logs: string[] = []
  const statuses: (string | undefined)[] = []
  on('ui.log', (_$, e) => { logs.push(e.text); return { value: undefined } as never })
  on('ui.status', (_$, e) => { statuses.push(e.text); return { value: undefined } as never })
  return { logs, statuses }
}

// Reads a step to its end: the chunk kinds that came through, and what the step returned.
const drain = async (stream: AsyncGenerator<TurnStepChunk, TurnStepResult>) => {
  const kinds: string[] = []
  for (let r = await stream.next(); ; r = await stream.next()) {
    if (r.done) return { kinds, result: r.value }
    kinds.push(r.value.kind)
  }
}

// Reads n chunks of a step, leaving it mid-stream.
const advance = async (stream: AsyncGenerator<TurnStepChunk, TurnStepResult>, n: number) => {
  for (let i = 0; i < n; i++) await stream.next()
}

// The label lookup is left un-awaited by design; let it land before reading the status.
const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}

// Only the fields tok-speed reads; the rest of an engine's AgentInfo plays no part here.
const agent = (id: string, description: string, extra: Partial<AgentInfo> = {}): AgentInfo =>
  ({ id, description, type: 'general-purpose', status: 'running', ...extra }) as AgentInfo

const complete = (agentId: string, durationMs = 9500) =>
  ({ answer: '', durationMs, isAborted: false, turnId: 't1', agentId, reason: 'answer' as const })

test('logs one omp-style line per main-loop request, tok/s over the whole request', async ($, on) => {
  fakeEngine(on)
  const { logs, statuses } = capture(on)

  await $.turn.start({ text: 'hi', turnId: 't1' })
  const { kinds, result } = await drain($.turn.step(step()))

  expect(kinds.length).toBe(41)                 // every chunk passed through untouched
  expect(result.answer).toBe('abcd'.repeat(40))
  expect(logs.length).toBe(1)
  expect(logs[0]).toMatch(/Δ 4\.0s {2}in: 86K {2}out: 300 {2}t: 4\.0s {2}ttft: 1\.0s {2}tok\/s: 75\.0\/s$/)
  expect(statuses.some(s => s?.includes('(live)'))).toBe(true)
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('a stop chunk without usage after live samples falls back to the last exact figure', async ($, on) => {
  fakeEngine(on, { usageFor: (_e, n) => (n === 0 ? usage : null) })
  const { logs, statuses } = capture(on)

  await drain($.turn.step(step()))
  const before = statuses.length
  await drain($.turn.step(step()))

  expect(logs.length).toBe(1)
  expect(statuses.slice(before).some(s => s?.includes('(live)'))).toBe(true)
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 8s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('a listed subagent shows as a segment, with no per-request log line', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')] })
  const { logs, statuses } = capture(on)

  await $.turn.start({ text: 'go', turnId: 't1', agentId: 'agent-1' })
  const { kinds, result } = await drain($.turn.step(step('agent-1')))
  await settle()

  expect(kinds.length).toBe(41)                 // subagent chunks pass through untouched too
  expect(result.answer).toBe('abcd'.repeat(40))
  expect(logs).toEqual([])
  expect(statuses.some(s => s?.includes('(live)'))).toBe(true)
  // No main figure yet: the segment stands alone, without a leading separator.
  expect(statuses.at(-1)).toBe('scout-auth [opus-5.5] 75.0 · 4s')
})

test('an id $.agent.list() does not name shows nothing and logs nothing', async ($, on) => {
  fakeEngine(on)
  const { logs, statuses } = capture(on)

  await $.turn.start({ text: 'go', turnId: 't1', agentId: 'agent-x' })
  await drain($.turn.step(step('agent-x')))
  await settle()
  await $.turn.complete(complete('agent-x'))

  expect(statuses).toEqual([])
  expect(logs).toEqual([])
})

test('teammates show nothing and log nothing', async ($, on) => {
  fakeEngine(on, { agents: [agent('tm-1', 'helper', { type: 'teammate' }), agent('tm-2', 'reviewer', { teammateId: 'rev@team' })] })
  const { logs, statuses } = capture(on)

  for (const id of ['tm-1', 'tm-2']) {
    await $.turn.start({ text: 'go', turnId: 't1', agentId: id })
    await drain($.turn.step(step(id)))
    await settle()
    await $.turn.complete(complete(id))
  }

  expect(statuses).toEqual([])
  expect(logs).toEqual([])
})

test('concurrent subagents each keep their own figure, live beside exact', async ($, on) => {
  fakeEngine(on, {
    agents: [agent('agent-a', 'scout-auth'), agent('agent-b', 'review-pr')],
    usageFor: e => (e.agentId === 'agent-b' ? { ...usage, output_tokens: 600 } : usage),
  })
  const { statuses } = capture(on)

  const a = $.turn.step(step('agent-a'))
  const b = $.turn.step(step('agent-b'))
  // Interleave the 40 text chunks of both streams, then a's stop chunk while b still streams.
  for (let i = 0; i < 40; i++) {
    await a.next()
    await b.next()
    await settle()
  }
  await a.next()
  await settle()
  expect(statuses.at(-1)).toMatch(/^scout-auth \[opus-5\.5\] 37\.9 · 7s │ review-pr \[opus-5\.5\] ~\d+ \(live\) · 6s$/)

  await drain(b)
  await settle()
  // One shared clock: a spans 7.925s for 300 tokens, b (sent 1s later, finished 75ms after a) 7.0s for 600.
  expect(statuses.at(-1)).toBe('scout-auth [opus-5.5] 37.9 · 8s │ review-pr [opus-5.5] 85.7 · 7s')
})

test('a subagent stop does not overwrite the main live estimate', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')] })
  const { statuses } = capture(on)

  const main = $.turn.step(step())
  await advance(main, 20)                       // past the first live sample
  await drain($.turn.step(step('agent-1')))
  await settle()

  expect(figures(statuses.at(-1))).toMatch(/^tok\/s: ~\d+ \(live\) \[opus-5\.5\] · run: 6s · in: 1\.0K · cache r: 85K · cache w: 0 · out: 300 │ scout-auth \[opus-5\.5\] 75\.0 · 4s$/)
  await drain(main)
})

test('turn.complete removes the segment and logs one summary line for the run', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')] })
  const { logs, statuses } = capture(on)

  await drain($.turn.step(step()))
  await $.turn.start({ text: 'go', turnId: 't1', agentId: 'agent-1' })
  await drain($.turn.step(step('agent-1')))
  await drain($.turn.step(step('agent-1')))
  await settle()
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 12s · in: 3.0K · cache r: 255K · cache w: 0 · out: 900 │ scout-auth [opus-5.5] 75.0 · 8s')

  await $.turn.complete(complete('agent-1'))

  expect(logs.at(-1)).toBe('agent scout-auth  reqs: 2  in: 172K  out: 600  t: 9.5s  tok/s: 75.0/s')
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 12s · in: 3.0K · cache r: 255K · cache w: 0 · out: 900')
  expect(statuses.at(-1)).not.toContain('│')
})

test('a second agent with the same description is told apart by its id, long labels are cut', async ($, on) => {
  fakeEngine(on, {
    agents: [agent('agent-aaaa1111', 'review-pr'), agent('agent-bbbb2222', 'review-pr'), agent('agent-c', 'a much longer task description')],
  })
  const { statuses } = capture(on)

  for (const id of ['agent-aaaa1111', 'agent-bbbb2222', 'agent-c']) {
    await drain($.turn.step(step(id)))
    await settle()
  }

  expect(statuses.at(-1)).toBe('review-pr [opus-5.5] 75.0 · 12s │ review-pr-2222 [opus-5.5] 75.0 · 8s │ a much longer task… [opus-5.5] 75.0 · 4s')
})

test('a description is kept to one line, and an empty one falls back to the agent type', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', ' fix\n  auth '), agent('agent-2', '  ', { type: 'Explore' })] })
  const { statuses } = capture(on)

  for (const id of ['agent-1', 'agent-2']) {
    await drain($.turn.step(step(id)))
    await settle()
  }

  expect(statuses.at(-1)).toBe('fix auth [opus-5.5] 75.0 · 8s │ Explore [opus-5.5] 75.0 · 4s')
})

test('an agent listed only by its second request shows from then on, one lookup per request', async ($, on) => {
  const engine = fakeEngine(on, { list: call => (call === 0 ? [] : [agent('agent-1', 'scout-auth')]) })
  const { logs, statuses } = capture(on)

  await $.turn.start({ text: 'go', turnId: 't1', agentId: 'agent-1' })
  await drain($.turn.step(step('agent-1')))
  await settle()
  expect(statuses).toEqual([])
  expect(engine.listCalls()).toBe(1)

  await drain($.turn.step(step('agent-1')))
  await settle()
  expect(statuses.at(-1)).toBe('scout-auth [opus-5.5] 75.0 · 8s')
  expect(engine.listCalls()).toBe(2)

  await $.turn.complete(complete('agent-1'))
  expect(engine.listCalls()).toBe(2)            // named already: no lookup at the end
  expect(logs.at(-1)).toMatch(/^agent scout-auth {2}reqs: 2 /)
})

test('a failed lookup is retried and never hides the agent for good', async ($, on) => {
  // Every lookup of the first run fails, the end-of-run one included; the second run's succeeds.
  fakeEngine(on, { list: call => { if (call < 2) throw new Error('list failed'); return [agent('agent-1', 'scout-auth')] } })
  const { logs, statuses } = capture(on)

  await $.turn.start({ text: 'go', turnId: 't1', agentId: 'agent-1' })
  await drain($.turn.step(step('agent-1')))
  await settle()
  await $.turn.complete(complete('agent-1'))
  expect(statuses).toEqual([])
  expect(logs).toEqual([])

  await $.turn.start({ text: 'wake', turnId: 't2', agentId: 'agent-1' })
  await drain($.turn.step(step('agent-1')))
  await settle()
  expect(statuses.at(-1)).toBe('scout-auth [opus-5.5] 75.0 · 4s')
})

test('a new run starts its counters over and keeps its label', async ($, on) => {
  const engine = fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')] })
  const { logs, statuses } = capture(on)

  await $.turn.start({ text: 'go', turnId: 't1', agentId: 'agent-1' })
  await drain($.turn.step(step('agent-1')))
  await drain($.turn.step(step('agent-1')))
  await settle()
  await $.turn.complete(complete('agent-1'))

  await $.turn.start({ text: 'wake', turnId: 't2', agentId: 'agent-1' })
  expect(statuses.at(-1)).toBeUndefined()       // hidden again until the new run's first figure
  await drain($.turn.step(step('agent-1')))
  await $.turn.complete(complete('agent-1', 4000))

  expect(engine.listCalls()).toBe(1)
  expect(logs).toEqual([
    'agent scout-auth  reqs: 2  in: 172K  out: 600  t: 9.5s  tok/s: 75.0/s',
    'agent scout-auth  reqs: 1  in: 86K  out: 300  t: 4.0s  tok/s: 75.0/s',
  ])
})

test('a run whose requests reported no usage logs no summary line', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')], usageFor: () => null })
  const { logs } = capture(on)

  await $.turn.start({ text: 'go', turnId: 't1', agentId: 'agent-1' })
  await drain($.turn.step(step('agent-1')))
  await settle()
  await $.turn.complete(complete('agent-1'))

  expect(logs).toEqual([])
})

test('a subagent request that fails mid-stream leaves no live estimate standing', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')], failAt: n => (n === 1 ? 20 : undefined) })
  const { statuses } = capture(on)

  await drain($.turn.step(step('agent-1')))
  await settle()
  let failed = false
  try {
    await drain($.turn.step(step('agent-1')))
  } catch {
    failed = true
  }
  await settle()

  expect(failed).toBe(true)
  expect(statuses.some(s => s?.includes('(live)'))).toBe(true)
  expect(statuses.at(-1)).toBe('scout-auth [opus-5.5] 75.0 · 6s')
})

test('the totals count each kind of token over main, every subagent, row or not, and every compaction that made a request', async ($, on) => {
  fakeEngine(on, {
    agents: [agent('agent-1', 'scout-auth')],
    usageFor: e =>
      e.agentId === undefined
        ? { input_tokens: 10, output_tokens: 200, cache_read_input_tokens: 90_000, cache_creation_input_tokens: 3_000, model: 'claude-opus-5-5' }
        : { input_tokens: 1_100, output_tokens: 16, cache_read_input_tokens: 0, cache_creation_input_tokens: 34_000, model: 'claude-haiku-5-5' },
  })
  // What each compaction's own request spent, in call order; none where core made no request.
  const spent = [
    { input_tokens: 40_000, output_tokens: 2_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    { input_tokens: 5_000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    { input_tokens: 30_000, output_tokens: 1_500, cache_read_input_tokens: 1_000, cache_creation_input_tokens: 0 },
    undefined,
  ]
  const returned: object[] = []
  on('session.compact', (_$, e) => {
    const usage = spent.shift()
    const r = usage ? { messages: e.messages, usage } : { messages: e.messages }
    returned.push(r)
    return r as never
  })
  const { logs, statuses } = capture(on)
  const messages = [{ role: 'user', text: 'hi', toolUses: [] }]

  await drain($.turn.step(step()))
  await drain($.turn.step(step('agent-1')))
  await drain($.turn.step(step('agent-x')))     // no list names it: no row, its tokens count all the same
  // What the compaction beneath returned goes on as it was, its usage with it. Compared by value:
  // the kit does not keep an object's identity across the hooks.
  expect(await $.session.compact({ trigger: 'manual', messages } as never)).toEqual(returned[0])
  await $.session.compact({ trigger: 'auto', agentId: 'agent-1', messages } as never)
  await $.session.compact({ trigger: 'precompute', messages } as never)
  await $.session.compact({ trigger: 'manual', messages } as never)
  await settle()

  // 10 + 2 × 1.1K + 40K + 5K + 30K uncached, 90K + 1K read, 3K + 2 × 34K written, 200 + 2 × 16 + 2K + 500 + 1.5K out.
  expect(figures(statuses.at(-1))).toBe(
    'tok/s: 50.0 [opus-5.5] · run: 12s · in: 77K · cache r: 91K · cache w: 71K · out: 4.2K │ scout-auth [haiku-5.5] 4.0 · 8s',
  )
  // The request's own line keeps the three input counts merged.
  expect(logs[0]).toMatch(/ {2}in: 93K {2}out: 200 {2}/)
})

// The fake engine answers with the model the request named, unless a test says otherwise.
const answeredBy = (e: TurnStepInput): TurnUsage => ({ ...usage, model: e.model })

test('a new model shows only with its own figure, never beside the previous one', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')], usageFor: answeredBy })
  const { statuses } = capture(on)

  await drain($.turn.step(step()))
  const main = $.turn.step(step(undefined, 'claude-sonnet-5-5'))
  await advance(main, 5)                        // sent, but before its first live sample
  await drain($.turn.step(step('agent-1', 'claude-haiku-5-5')))
  await settle()
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 9s · in: 2.0K · cache r: 170K · cache w: 0 · out: 600 │ scout-auth [haiku-5.5] 75.0 · 4s')

  await advance(main, 15)                       // past the first live sample
  expect(figures(statuses.at(-1))).toMatch(/^tok\/s: ~\d+ \(live\) \[sonnet-5\.5\] · /)
  await drain(main)
  // One shared clock: the second main request also spans the subagent's 4s, so 300 tokens over 8s.
  expect(figures(statuses.at(-1))).toBe('tok/s: 37.5 [sonnet-5.5] · run: 12s · in: 3.0K · cache r: 255K · cache w: 0 · out: 900 │ scout-auth [haiku-5.5] 75.0 · 6s')
})

test('the live estimate is tagged with the model named, the exact figure with the model that answered', async ($, on) => {
  fakeEngine(on, { usageFor: () => ({ ...usage, model: 'claude-haiku-5-5' }) })
  const { statuses } = capture(on)

  await drain($.turn.step(step(undefined, 'claude-sonnet-5-5')))

  expect(statuses.some(s => /^tok\/s: ~\d+ \(live\) \[sonnet-5\.5\] · /.test(figures(s) ?? ''))).toBe(true)
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [haiku-5.5] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('a main request that fails mid-stream restores the last figure together with its model', async ($, on) => {
  fakeEngine(on, { usageFor: answeredBy, failAt: n => (n === 1 ? 20 : undefined) })
  const { statuses } = capture(on)

  await drain($.turn.step(step()))
  const before = statuses.length
  let failed = false
  try {
    await drain($.turn.step(step(undefined, 'claude-sonnet-5-5')))
  } catch {
    failed = true
  }

  expect(failed).toBe(true)
  expect(statuses.slice(before).some(s => s?.includes('(live) [sonnet-5.5]'))).toBe(true)
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 6s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('a subagent request on another model that fails mid-stream keeps the earlier figure and its model', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')], usageFor: answeredBy, failAt: n => (n === 1 ? 20 : undefined) })
  const { statuses } = capture(on)

  await drain($.turn.step(step('agent-1', 'claude-haiku-5-5')))
  await settle()
  let failed = false
  try {
    await drain($.turn.step(step('agent-1', 'claude-sonnet-5-5')))
  } catch {
    failed = true
  }
  await settle()

  expect(failed).toBe(true)
  expect(statuses.some(s => s?.includes('scout-auth [sonnet-5.5] ~'))).toBe(true)
  expect(statuses.at(-1)).toBe('scout-auth [haiku-5.5] 75.0 · 6s')
})

test('a subagent segment carries its own model, apart from the main one', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')], usageFor: answeredBy })
  const { statuses } = capture(on)

  await drain($.turn.step(step()))
  await drain($.turn.step(step('agent-1', 'claude-haiku-5-5')))
  await settle()

  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 8s · in: 2.0K · cache r: 170K · cache w: 0 · out: 600 │ scout-auth [haiku-5.5] 75.0 · 4s')
})

test('a subagent figure, like the main one, is tagged with the model that answered', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')], usageFor: () => ({ ...usage, model: 'claude-haiku-5-5' }) })
  const { statuses } = capture(on)

  await drain($.turn.step(step('agent-1', 'claude-sonnet-5-5')))
  await settle()

  expect(statuses.some(s => /^scout-auth \[sonnet-5\.5\] ~\d+ \(live\) · \d+s$/.test(s ?? ''))).toBe(true)
  expect(statuses.at(-1)).toBe('scout-auth [haiku-5.5] 75.0 · 4s')
})

test('a stop chunk that names no model keeps the model the request named', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')], usageFor: () => ({ ...usage, model: '' }) })
  const { statuses } = capture(on)

  await drain($.turn.step(step(undefined, 'claude-sonnet-5-5')))
  await drain($.turn.step(step('agent-1', 'claude-haiku-5-5')))
  await settle()

  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [sonnet-5.5] · run: 8s · in: 2.0K · cache r: 170K · cache w: 0 · out: 600 │ scout-auth [haiku-5.5] 75.0 · 4s')
})

test('a figure carries the effort its request asked for, live and exact', async ($, on) => {
  fakeEngine(on)
  const { statuses } = capture(on)

  await drain($.turn.step(step(undefined, 'claude-opus-5-5', 'high')))

  expect(statuses.some(s => /^tok\/s: ~\d+ \(live\) \[opus-5\.5\(high\)\] · /.test(figures(s) ?? ''))).toBe(true)
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5(high)] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('an effort given as a token budget is shortened', async ($, on) => {
  fakeEngine(on)
  const { statuses } = capture(on)

  await drain($.turn.step(step(undefined, 'claude-opus-5-5', 32000)))

  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5(32K)] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('an exact figure answered by another model than the one named drops the effort', async ($, on) => {
  fakeEngine(on, { usageFor: () => ({ ...usage, model: 'claude-haiku-5-5' }) })
  const { statuses } = capture(on)

  await drain($.turn.step(step(undefined, 'claude-sonnet-5-5', 'high')))

  expect(statuses.some(s => /^tok\/s: ~\d+ \(live\) \[sonnet-5\.5\(high\)\] · /.test(figures(s) ?? ''))).toBe(true)
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [haiku-5.5] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('a stop chunk that names no model keeps the effort the request named', async ($, on) => {
  fakeEngine(on, { usageFor: () => ({ ...usage, model: '' }) })
  const { statuses } = capture(on)

  await drain($.turn.step(step(undefined, 'claude-sonnet-5-5', 'high')))

  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [sonnet-5.5(high)] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('a main request that fails mid-stream restores the last figure together with its effort', async ($, on) => {
  fakeEngine(on, { usageFor: answeredBy, failAt: n => (n === 1 ? 20 : undefined) })
  const { statuses } = capture(on)

  await drain($.turn.step(step(undefined, 'claude-opus-5-5', 'high')))
  const before = statuses.length
  let failed = false
  try {
    await drain($.turn.step(step(undefined, 'claude-sonnet-5-5', 'low')))
  } catch {
    failed = true
  }

  expect(failed).toBe(true)
  expect(statuses.slice(before).some(s => s?.includes('(live) [sonnet-5.5(low)]'))).toBe(true)
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5(high)] · run: 6s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
})

test('a subagent segment carries its own effort, apart from the main one', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')], usageFor: answeredBy })
  const { statuses } = capture(on)

  await drain($.turn.step(step(undefined, 'claude-opus-5-5', 'high')))
  await drain($.turn.step(step('agent-1', 'claude-haiku-5-5', 'low')))
  await settle()

  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5(high)] · run: 8s · in: 2.0K · cache r: 170K · cache w: 0 · out: 600 │ scout-auth [haiku-5.5(low)] 75.0 · 4s')
})

test('a subagent effort change shows only with the figure of the request that asked for it', async ($, on) => {
  fakeEngine(on, { agents: [agent('agent-1', 'scout-auth')] })
  const { statuses } = capture(on)

  await drain($.turn.step(step('agent-1', 'claude-opus-5-5', 'high')))
  await settle()
  const second = $.turn.step(step('agent-1', 'claude-opus-5-5', 'low'))
  await advance(second, 5)                      // sent, but before its first live sample
  // A main request redraws the line meanwhile: the subagent still shows its earlier figure and effort.
  await drain($.turn.step(step()))
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 7s · in: 2.0K · cache r: 170K · cache w: 0 · out: 600 │ scout-auth [opus-5.5(high)] 75.0 · 9s')

  await advance(second, 15)                     // past the first live sample
  expect(statuses.at(-1)).toMatch(/ │ scout-auth \[opus-5\.5\(low\)\] ~\d+ \(live\) · 10s$/)
  await drain(second)
  // One shared clock: the second subagent request also spans the main request's 4s, so 300 tokens over 8s.
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 9s · in: 3.0K · cache r: 255K · cache w: 0 · out: 900 │ scout-auth [opus-5.5(low)] 37.5 · 12s')
})

// The band above the prompt, as the terminal raises it.
const BAND = {
  plugin: 'tok-speed',
  surface: 'terminal',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 9 }, view: {} },
} as const

type Drawing = Awaited<ReturnType<typeof mountBand>>
const mountBand = ($: Engine, props: Partial<{ hasSurvey: boolean; isCollapsed: boolean }> = {}) =>
  $.ui.mount({ ...BAND, props: { ...BAND.props, ...props } })

// tok-speed's rows in the band: the Texts it cuts at the edge.
const bandRows = async (ui: Pick<Drawing, 'findAll'>) =>
  (await ui.findAll({ type: 'Text' })).filter(t => t.props.wrap === 'truncate-end').map(t => t.text)

test('on a terminal the readout is drawn in the band: the main row, then a row per subagent', async ($, on) => {
  fakeEngine(on, {
    surfaces: () => ['terminal'],
    agents: [agent('agent-a', 'scout-auth'), agent('agent-b', 'review-pr')],
    usageFor: answeredBy,
  })
  capture(on)
  const ui = await mountBand($)

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step(undefined, 'claude-opus-5-5', 'xhigh')))
  await drain($.turn.step(step('agent-a', 'claude-haiku-5-5', 'low')))
  await drain($.turn.step(step('agent-b')))
  await settle()

  expect(await bandRows(ui)).toEqual([
    `${slot('think')}tok/s: 75.0 [opus-5.5(xhigh)] · run: 12s`,
    `${slot('total')}in: 3.0K · cache r: 255K · cache w: 0 · out: 900`,
    '  scout-auth [haiku-5.5(low)] 75.0 · 8s',
    '  review-pr [opus-5.5] 75.0 · 4s',
  ])
  expect((await ui.find({ type: 'Text', text: /^haiku-5\.5$/ }))?.props.color).toBe('ide')
  expect((await ui.find({ type: 'Text', text: /^\(xhigh\)$/ }))?.props.color).toBe('inactive')
})

test('the desktop app draws the band too', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['desktop'] })
  const { statuses } = capture(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step(undefined, 'claude-opus-5-5', 'high')))
  await settle()

  expect(statuses).toEqual([undefined])
  expect(await bandRows(ui)).toEqual([`${slot('think')}tok/s: 75.0 [opus-5.5(high)] · run: 4s`, `${slot('total')}in: 1.0K · cache r: 85K · cache w: 0 · out: 300`])
})

test('a phone alone has no band, so the readout stays on the status line', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['mobile'] })
  const { statuses } = capture(on)

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step(undefined, 'claude-opus-5-5', 'high')))
  await settle()

  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5(high)] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
  expect(statuses).not.toContain(undefined)
})

test('once the readout is in the band, the status line is cleared and gets no text after', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['terminal'] })
  const { statuses } = capture(on)
  const ui = await mountBand($)

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step()))
  await drain($.turn.step(step()))
  await settle()

  expect(statuses).toEqual([undefined])
  expect((await bandRows(ui)).length).toBe(2)
})

test('the band follows the live estimate without being mounted again', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['terminal'] })
  capture(on)
  const ui = await mountBand($)

  await $.turn.start({ text: 'hi', turnId: 't1' })
  const main = $.turn.step(step(undefined, 'claude-opus-5-5', 'high'))
  await advance(main, 20)                       // past the first live sample
  await settle()
  expect(await bandRows(ui)).toEqual([
    expect.stringMatching(new RegExp(`^${slot('think')}tok/s: ~\\d+ \\(live\\) \\[opus-5\\.5\\(high\\)\\] · `)),
    `${slot('total')}in: 0 · cache r: 0 · cache w: 0 · out: 0`,
  ])

  await drain(main)
  await settle()
  expect(await bandRows(ui)).toEqual([`${slot('think')}tok/s: 75.0 [opus-5.5(high)] · run: 4s`, `${slot('total')}in: 1.0K · cache r: 85K · cache w: 0 · out: 300`])
})

test('a survey has the band to itself', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['terminal'] })
  capture(on)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step()))
  await settle()

  const ui = await mountBand($, { hasSurvey: true })
  expect(await bandRows(ui)).toEqual([])
})

test('a collapsed band still gets the rows, for the engine to show when it opens', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['terminal'] })
  capture(on)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step()))
  await settle()

  const ui = await mountBand($, { isCollapsed: true })
  expect((await bandRows(ui)).length).toBe(2)
})

test('with no status and no figure yet the band is left as the hooks beneath draw it', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['terminal'] })
  capture(on)
  on('ui.render', { component: 'AbovePrompt' }, ($$, e) => h($$.ui.resolve(e).Text, null, 'offer') as never)
  await $.session.attach({ surface: 'terminal', clientId: 'terminal:default' })
  await settle()

  const ui = await mountBand($)
  expect(await ui.drawn()).toMatchObject({ type: 'Text', children: ['offer'] })
})

test('from main\'s first turn the band has the main row, its status alone until the first figure', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['terminal'] })
  capture(on)
  on('ui.render', { component: 'AbovePrompt' }, ($$, e) => h($$.ui.resolve(e).Text, null, 'offer') as never)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()

  const ui = await mountBand($)
  const drawn = (await ui.drawn()) as { children: unknown[] }
  expect((await bandRows(ui)).map(r => r.trimEnd())).toEqual(['think'])
  expect(drawn.children.at(-1)).toMatchObject({ type: 'Text', children: ['offer'] })
})

test('what a hook beneath drew stays in the band, under the rows', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['terminal'] })
  capture(on)
  on('ui.render', { component: 'AbovePrompt' }, ($$, e) => h($$.ui.resolve(e).Text, null, 'offer') as never)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step()))
  await settle()

  const ui = await mountBand($)
  const drawn = (await ui.drawn()) as { children: unknown[] }
  expect(await bandRows(ui)).toEqual([`${slot('think')}tok/s: 75.0 [opus-5.5] · run: 4s`, `${slot('total')}in: 1.0K · cache r: 85K · cache w: 0 · out: 300`])
  expect(drawn.children.at(-1)).toMatchObject({ type: 'Text', children: ['offer'] })
})

test('where the surfaces cannot be read, the readout stays on the status line', async ($, on) => {
  fakeEngine(on, { surfaces: () => { throw new Error('no roster') } })
  const { statuses } = capture(on)
  const ui = await mountBand($)

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step()))
  await settle()

  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
  expect(await bandRows(ui)).toEqual([])
})

test('the desktop app attaching moves the readout to the band, and its leaving moves it back', async ($, on) => {
  // A terminal's own attachment raises nothing: a client attaches to a session that has none.
  let surfaces: RenderSurface[] = []
  fakeEngine(on, { surfaces: () => surfaces })
  const { statuses } = capture(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step()))
  await settle()
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
  expect(await bandRows(ui)).toEqual([])

  surfaces = ['desktop']
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await settle()
  expect(statuses.at(-1)).toBeUndefined()
  expect(await bandRows(ui)).toEqual([`${slot('think')}tok/s: 75.0 [opus-5.5] · run: 4s`, `${slot('total')}in: 1.0K · cache r: 85K · cache w: 0 · out: 300`])

  surfaces = []
  await $.session.detach({ surface: 'desktop', clientId: 'desktop:default', reason: 'detach' })
  await settle()
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
  expect(await bandRows(ui)).toEqual([])
})

test('an earlier surface answer that lands late does not move the readout', async ($, on) => {
  const answers: ((list: RenderSurface[]) => void)[] = []
  fakeEngine(on, { surfaces: () => new Promise(resolve => answers.push(resolve)) })
  const { statuses } = capture(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step()))
  answers[0]!([])
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await $.session.detach({ surface: 'desktop', clientId: 'desktop:default', reason: 'detach' })
  // The detach's answer lands first and keeps the status line; the attach's, older, lands after it.
  answers[2]!([])
  await settle()
  answers[1]!(['desktop'])
  await settle()

  expect(answers.length).toBe(3)
  expect(statuses).not.toContain(undefined)
  expect(figures(statuses.at(-1))).toBe('tok/s: 75.0 [opus-5.5] · run: 4s · in: 1.0K · cache r: 85K · cache w: 0 · out: 300')
  expect(await bandRows(ui)).toEqual([])
})

test('a figure that comes before any turn start, as after a reload mid-turn, still finds the band', async ($, on) => {
  fakeEngine(on, { surfaces: () => ['terminal'] })
  const { statuses } = capture(on)
  const ui = await mountBand($)

  await drain($.turn.step(step()))
  await settle()

  expect(statuses.at(-1)).toBeUndefined()
  expect(await bandRows(ui)).toEqual([`${slot('think')}tok/s: 75.0 [opus-5.5] · run: 4s`, `${slot('total')}in: 1.0K · cache r: 85K · cache w: 0 · out: 300`])
})

test('beside a terminal, a phone gets no readout while the band draws it', async ($, on) => {
  // Two readouts on the terminal would be worse; the band has no place on a phone.
  fakeEngine(on, { surfaces: () => ['terminal', 'mobile'] })
  const { statuses } = capture(on)
  const ui = await mountBand($)

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await drain($.turn.step(step()))
  await settle()

  expect(statuses).toEqual([undefined])
  expect((await bandRows(ui)).length).toBe(2)
})
