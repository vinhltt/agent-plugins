// The engine beneath tok-speed for the run tests: a clock that moves only when a test moves it,
// requests that take no time, waits on the person, agents, surfaces, a session id and a store, all
// scripted from the test. What is timed is turns and waits, spaced out by moving the clock.
import type { AgentInfo, On, RenderSurface, SessionEndReason, TurnCompleteInput, TurnStepChunk, TurnStepInput, TurnStepResult } from 'claude-code'
import { type Engine, mock } from 'claude-code/testing'

const usage = { input_tokens: 1000, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, model: 'claude-opus-5-5' }

export interface EngineOptions {
  // What $.agent.list() answers at the start; the test may change `t.agents` later.
  agents?: AgentInfo[]
  // How long $.agent.list() takes to answer.
  listMs?: number
  // How long the hooks beneath a loop's turn.complete take.
  holdMs?: (agentId?: string) => number
  // What $.session.surfaces() answers at the start; the test may change `t.surfaces` later.
  surfaces?: RenderSurface[]
  // The store's entries at the start. Without it the store answers nothing, as in the kit.
  store?: Record<string, unknown>
}

// Each tool call's wait on the person, in call order; `fail` ends it with an error, as a dismissal.
export type Answer = { ms: number; fail?: boolean }

export const beneath = (on: On, sleep: (ms: number) => Promise<void>, opts: EngineOptions) => {
  const t = {
    answers: [] as Answer[],
    statuses: [] as (string | undefined)[],
    logs: [] as string[],
    agents: opts.agents ?? [],
    listFails: false,
    lists: 0,
    surfaces: opts.surfaces ?? [],
    // What $.session.id() answers, how long it takes, and whether it fails.
    session: { id: 'session-a', ms: 0, fails: false },
    // The run records written and deleted, and how many were read.
    writes: [] as { key: string; value: unknown }[],
    deletes: [] as string[],
    reads: 0,
    // Times the store's keys were listed: once per trim.
    listings: 0,
    getFails: false,
    getMs: 0,
    setFails: false,
    setMs: 0,
    // Redraws of the band asked for.
    draws: 0,
  }
  on('agent.list', async () => {
    t.lists++
    if (opts.listMs) await sleep(opts.listMs)
    if (t.listFails) throw new Error('no list')
    return { value: t.agents } as never
  })
  on('session.surfaces', () => ({ value: t.surfaces }) as never)
  on('session.attach', (_$, e) => ({ clientId: e.clientId }))
  on('session.detach', (_$, e) => ({ clientId: e.clientId }))
  // The id as it was when asked, however late the answer.
  on('session.id', async () => {
    const { id, ms, fails } = t.session
    if (ms) await sleep(ms)
    if (fails) throw new Error('no session')
    return { value: id } as never
  })
  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))
  if (opts.store) {
    // Above the store `mock.store` keeps, and only for run records: the kit holds the rest.
    on('store.get', { key: /^run:/ }, async (_$, e, next) => {
      t.reads++
      if (t.getMs) await sleep(t.getMs)
      if (t.getFails) throw new Error('store unreadable')
      return next(e)
    })
    on('store.set', { key: /^run:/ }, async (_$, e, next) => {
      if (t.setMs) await sleep(t.setMs)
      if (t.setFails) throw new Error('store unwritable')
      t.writes.push({ key: e.key, value: e.value })
      return next(e)
    })
    on('store.keys', {}, async (_$, e, next) => {
      t.listings++
      return next(e)
    })
    on('store.delete', { key: /^run:/ }, async (_$, e, next) => {
      t.deletes.push(e.key)
      return next(e)
    })
    mock.store(on, opts.store)
  }
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', async (_$, e) => {
    const ms = opts.holdMs?.(e.agentId) ?? 0
    if (ms) await sleep(ms)
    return { text: '' }
  })
  on('turn.step', async function* (_$, e): AsyncGenerator<TurnStepChunk, TurnStepResult> {
    yield { kind: 'text', index: 0, text: 'abcd' }
    yield { kind: 'stop', stopReason: 'end_turn', usage }
    return { turnId: e.turnId, index: 0, answer: 'abcd', toolUses: [], stopReason: 'end_turn', usage }
  })
  on('tool.call', async () => {
    const a = t.answers.shift() ?? { ms: 0 }
    if (a.ms) await sleep(a.ms)
    if (a.fail) throw new Error('dismissed')
    return { result: { answers: { q: 'yes' } } } as never
  })
  on('ui.invalidate', (_$, e, next) => {
    t.draws++
    return next(e)
  })
  on('ui.status', (_$, e) => { t.statuses.push(e.text); return { value: undefined } as never })
  on('ui.log', (_$, e) => { t.logs.push(e.text); return { value: undefined } as never })
  return t
}

export const rig = (on: On, opts: EngineOptions = {}) => {
  // The ticker's periods asked for, counted above the clock that answers them.
  const ticker = { periods: 0 }
  on('clock.every', { ms: 1000 }, (_$, e, next) => {
    ticker.periods++
    return next(e)
  })
  const clock = mock.clock(on, { now: 1_000_000 })
  return Object.assign(beneath(on, ms => clock.sleep(ms), opts), { clock, ticker })
}

export const agent = (id: string, description: string, extra: Partial<AgentInfo> = {}): AgentInfo =>
  ({ id, description, type: 'general-purpose', status: 'running', ...extra }) as AgentInfo

export const main = (turnId = 't1') => ({ text: 'go', turnId })
export const sub = (agentId: string) => ({ text: 'go', turnId: agentId, agentId })
const step = (agentId?: string): TurnStepInput =>
  ({ turnId: agentId ?? 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1, ...(agentId ? { agentId } : {}) })
export const done = (agentId?: string, extra: Partial<TurnCompleteInput> = {}): TurnCompleteInput =>
  ({ answer: '', durationMs: 0, isAborted: false, turnId: agentId ?? 't1', reason: 'answer', ...(agentId ? { agentId } : {}), ...extra }) as TurnCompleteInput
export const end = (reason: SessionEndReason, sessionId = 'session-a') => ({ reason, sessionId, resume: { id: sessionId } })

const drain = async (stream: AsyncGenerator<TurnStepChunk, TurnStepResult>) => {
  for (let r = await stream.next(); ; r = await stream.next()) if (r.done) return r.value
}

export const request = ($: Engine, agentId?: string) => drain($.turn.step(step(agentId)))

export const ask = ($: Engine, tool: 'AskUserQuestion' | 'ExitPlanMode') =>
  $.tool.call({ tool, ...(tool === 'AskUserQuestion' ? { questions: [] } : {}) } as never).then(
    () => 'answered',
    () => 'failed',
  )

// The band above the prompt, as the terminal raises it, and tok-speed's rows in it.
export const mountBand = ($: Engine, surface: 'terminal' | 'desktop' = 'terminal') =>
  $.ui.mount({
    plugin: 'tok-speed',
    surface,
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 9 }, view: {} },
  })
type Drawing = Awaited<ReturnType<typeof mountBand>>
export const bandRows = async (ui: Pick<Drawing, 'findAll'>) =>
  (await ui.findAll({ type: 'Text' })).filter(t => t.props.wrap === 'truncate-end').map(t => t.text)

// The run figure in a main row or on the status line, and a subagent's own time: the last field of its row.
export const runOf = (line?: string) => / · run: (\S+) · /.exec(line ?? '')?.[1]
export const run = (statuses: (string | undefined)[]) => runOf(statuses.at(-1))
export const agentRun = (statuses: (string | undefined)[], label: string) =>
  statuses.at(-1)?.split(' │ ').find(seg => seg.startsWith(`${label} `))?.split(' · ').at(-1)
