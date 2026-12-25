// The engine beneath tok-speed for the run and status tests: a clock that moves only when a test
// moves it, requests that take no time, waits on the person, agents, surfaces, a session id, a store,
// the cost ledger, the classic events and compactions, all scripted from the test. What is timed is
// turns and waits, spaced out by moving the clock.
import type { AgentInfo, On, RenderSurface, SessionContextUsage, SessionCost, SessionEndReason, SessionRateLimit, TurnCompleteInput, TurnStepChunk, TurnStepInput, TurnStepResult, TurnStepStopChunk } from 'claude-code'
import { type Engine, mock } from 'claude-code/testing'
import { SLOT } from './agent-status.ts'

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
  // What the cost ledger holds at the start. Without it $.session.usage() answers nothing, as in the kit.
  ledger?: number
}

// Each tool call's wait on the person, in call order; `fail` ends it with an error, as a dismissal.
export type Answer = { ms: number; fail?: boolean }

// What one request streams: the tools its response calls, why it stops (`tool_use` when it calls
// any, else `end_turn`), the model its usage names, and what it adds to the ledger by its stop chunk.
export type Step = { tools?: string[]; stop?: TurnStepStopChunk['stopReason']; model?: string; spend?: number }

// The classic events tok-speed listens to, each answered at the bottom of its chain.
const CLASSIC = ['PermissionRequest', 'PostToolUse', 'PostToolUseFailure', 'PermissionDenied', 'Stop', 'Elicitation', 'ElicitationResult'] as const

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
    // The requests to come, in order; a plain answer once they run out.
    steps: [] as Step[],
    // What the bottom answers each classic event (`{}` unless set), and whether it throws instead.
    classic: {} as Partial<Record<(typeof CLASSIC)[number], object>>,
    classicFails: false,
    // While set, the bottom holds every classic event until it settles, as a slow hook beneath would.
    classicHold: undefined as Promise<void> | undefined,
    // How long a compaction takes beneath, and whether it throws.
    compactMs: 0,
    compactFails: false,
    // Whether the bottom vetoes a compaction.
    compactSkips: false,
    // The ledger $.session.usage() answers from, as it stands when asked; undefined answers with no
    // cost, as a host that keeps none. How long each call (0-based) takes, and how many were made.
    ledger: opts.ledger === undefined ? undefined : ({ usd: opts.ledger } as SessionCost | undefined),
    // The context window's fill and the rate-limit windows it answers with the cost.
    context: { window: 200_000 } as SessionContextUsage,
    // The window it compacts at, told only by a call that asks for the breakdown, and how many asked.
    compactWindow: undefined as number | undefined,
    breakdowns: 0,
    breakdownMs: (_call: number) => 0,
    rateLimits: [] as SessionRateLimit[],
    usageMs: (_call: number) => 0,
    usageCalls: 0,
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
  if (opts.ledger !== undefined) {
    on('session.usage', async (_$, e) => {
      if (e.breakdown) {
        const { context, compactWindow } = t
        const ms = t.breakdownMs(t.breakdowns++)
        if (ms) await sleep(ms)
        return { value: { startedAt: 0, context: { ...context, ...(compactWindow ? { breakdown: { rawMaxTokens: compactWindow } } : {}) }, rateLimits: [] } } as never
      }
      const call = t.usageCalls++
      const cost = t.ledger && { ...t.ledger }
      const { context, rateLimits } = t
      const ms = t.usageMs(call)
      if (ms) await sleep(ms)
      return { value: { startedAt: 0, context, rateLimits, ...(cost ? { cost } : {}) } } as never
    })
  }
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('turn.step', async function* (_$, e): AsyncGenerator<TurnStepChunk, TurnStepResult> {
    const { tools = [], stop = tools.length ? 'tool_use' : 'end_turn', model = usage.model, spend = 0 } = t.steps.shift() ?? {}
    yield { kind: 'text', index: 0, text: 'abcd' }
    for (const [i, name] of tools.entries()) yield { kind: 'tool', index: i + 1, id: `toolu_${i}`, name }
    // The ledger holds the response by its stop chunk.
    if (t.ledger) t.ledger.usd += spend
    yield { kind: 'stop', stopReason: stop, usage: { ...usage, model } }
    return { turnId: e.turnId, index: 0, answer: 'abcd', toolUses: tools.map(name => ({ name, input: {} })), stopReason: stop, usage }
  })
  for (const name of CLASSIC)
    on(`classic.${name}`, async () => {
      if (t.classicHold) await t.classicHold
      if (t.classicFails) throw new Error(`${name} failed beneath`)
      return (t.classic[name] ?? {}) as never
    })
  on('session.compact', async (_$, e) => {
    if (t.compactMs) await sleep(t.compactMs)
    if (t.compactFails) throw new Error('compaction failed')
    if (t.compactSkips) return { skip: 'vetoed' } as never
    return { messages: e.messages } as never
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
// The ledger's figure as the engine pushes it after a main turn.
export const measure = ($: Engine, usd: number) =>
  $.session.measure({ context: { window: 200_000 } as never, rateLimits: [], cost: { usd }, changed: ['cost'] })

const drain = async (stream: AsyncGenerator<TurnStepChunk, TurnStepResult>) => {
  for (let r = await stream.next(); ; r = await stream.next()) if (r.done) return r.value
}

export const request = ($: Engine, agentId?: string) => drain($.turn.step(step(agentId)))
// A request whose stream the test takes on chunk by chunk, so another loop's can run meanwhile.
export const openRequest = ($: Engine, agentId?: string) => $.turn.step(step(agentId))
export { drain }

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

// The status at the head of a status line or a band row, and the readout without it. The main row
// is `<status> · tok/s: …` (padded to its slot on the band), or the status alone before main's
// first figure, then ` │ ` and the subagent rows on the status line.
const LEAD = /^([^·│]+?)\s*· (?=tok\/s: )/
const ALONE = /^(ask|plan|mcp|permit \S+|error|compact|think|agents \d+|bg \d+|stopped|done)\s*(?: │ |$)/
export const head = (line?: string) => (line === undefined ? undefined : (LEAD.exec(line) ?? ALONE.exec(line))?.[1])
export const figures = (line?: string) => (line === undefined ? undefined : line.replace(LEAD, '').replace(ALONE, '') || undefined)
// How a band's main row begins with this status: the word padded to its slot, then the separator.
export const slot = (word: string) => `${word.padEnd(SLOT)} · `

// The run figure in a main row or on the status line, and a subagent's own time: the last field of its row.
export const runOf = (line?: string) => / · run: (\S+)(?: · |$)/.exec(line ?? '')?.[1]
export const run = (statuses: (string | undefined)[]) => runOf(statuses.at(-1))
export const agentRun = (statuses: (string | undefined)[], label: string) =>
  statuses.at(-1)?.split(' │ ').find(seg => seg.startsWith(`${label} `))?.split(' · ').at(-1)
