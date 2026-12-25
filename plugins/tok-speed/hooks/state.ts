// What tok-speed keeps for the session and the pure reads of it. No `$` reaches this module:
// the engine lets `$` reach only functions declared at a module's top level, which take the state.
import type { Timer } from 'claude-code'
import { MAIN, newStatusState, resetStatus, type StatusState, statusOf } from './agent-status.ts'
import { agentRow, limitsRow, mainRow, type Readout, statusRow, type Tag, type Tokens, totalsRow } from './readout.ts'
import { newRunClock, rebase, type RunClock, runMs } from './run-clock.ts'
import { costFigure, type CostState, newCost, resetCost } from './session-cost.ts'
import { contextEmptied, limitsFigure, type LimitsState, newLimits } from './session-limits.ts'

const LABEL_MAX = 20

export { MAIN }

// One subagent's figures for its current run, plus what survives between its runs.
export interface AgentRecord {
  // Survive a new run: who the agent is does not change between its runs.
  label?: string
  ignored?: boolean // a teammate, or confirmed not listed by the time its run ended
  listing?: Promise<Listing> // the $.agent.list() lookup in flight; cleared to retry if not listed yet
  // Reset at each run's start; for its summary line, apart from the session's totals.
  reqs: number
  inTok: number
  outTok: number
  reqMs: number
  tps?: number
  live?: number
  // One tag (model and effort) per figure: an aborted request clears `live` but leaves an earlier request's `tps`.
  tpsTag?: Tag
  liveTag?: Tag
  startedAt?: number // when this run began, as the clock read it: at its start, or its first request when the start went unheard
  // Its turn is open: from its start or first request until turn.complete. Apart from `running`,
  // which keeps the row until the hooks beneath turn.complete return.
  open?: boolean
}

// What one lookup learned: only 'absent' is proof the id is not an agent we show; 'error' says nothing.
export type Listing = 'listed' | 'absent' | 'error'

// Created per register() call. A hot reload starts it over; the session's stored totals come
// back at the next main turn. One object rather than closure variables because `$` reaches only
// top-level function declarations, so those take the state as an argument.
export interface State {
  lastMark?: number
  now?: number // the latest time the clock was read; the readout's figures run to it
  clock: RunClock
  // The session's tokens: every loop's requests that reported usage, row or not, and every
  // compaction's own request.
  totals: Tokens
  // What the session has cost, from the engine's ledger, and each model's part.
  cost: CostState
  // How full the context and the account's rate-limit windows are, as last read.
  limits: LimitsState
  // Redraws the time until a rate-limit window resets while no loop is busy.
  countdown?: Timer
  // Reads the ledger a while after main's turn, for what the engine spends once it is over.
  costPoll?: Timer
  ended?: boolean // the session ended, and main's next turn has not started yet: no cost is read
  lastTps?: number
  lastTag?: Tag // tags lastTps
  // The main loop's figure as shown: '75.0' or '~72 (live)'.
  mainTps?: string
  mainTag?: Tag // tags mainTps
  // Last readout sent, as text, so an unchanged one costs no host call.
  shown?: string
  // Where the readout goes: the band above the prompt where a surface draws one, else the
  // status line, which also has it until the surfaces are known.
  inBand: boolean
  // Surface asks made, so only the latest answer moves the readout; 0 until the first render.
  asks: number
  agents: Map<string, AgentRecord>
  // Insertion order is segment order.
  running: Set<string>
  // Draws the run each second while the band shows it and a loop is busy.
  timer?: Timer
  // When the ticker last saved the totals and checked for agents that ended unheard.
  minuteAt?: number
  // The session whose stored totals were added in. Until then nothing is saved: a write would
  // put this process's part over what the session already had.
  session?: string
  // Session loads started, so only the latest one's answer applies.
  loads: number
  // The first save after a load also trims the store.
  prune?: boolean
  // What main is doing or waiting for: the word at the head of the main row.
  status: StatusState
}

export const ensure = (s: State, id: string) => {
  let rec = s.agents.get(id)
  if (!rec) s.agents.set(id, (rec = { reqs: 0, inTok: 0, outTok: 0, reqMs: 0 }))
  return rec
}

// Adds one model call to the session's totals.
export const addTokens = (s: State, t: Tokens) => {
  s.totals.input += t.input
  s.totals.cacheRead += t.cacheRead
  s.totals.cacheWrite += t.cacheWrite
  s.totals.output += t.output
}

const noTokens = (): Tokens => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 })

// The one place the readout is composed: every event writes state, then renders.
// A subagent shows from its first figure until its run ends, and only once it has a label.
// Run figures need a time read: before the first, neither row has one. A status with no main
// figure yet is a main row of its own; the limits and the totals show beside main's first figure.
export const readout = (s: State): Readout => {
  const shown = [...s.running]
    .map(id => s.agents.get(id))
    .filter(
      (r): r is AgentRecord & { label: string } =>
        !!r && r.label !== undefined && !r.ignored && (r.live ?? r.tps) !== undefined,
    )
  // Counted from the rows shown, so `agents n` and the rows under it always agree.
  const status = statusOf(s.status, shown.length)
  const limits = s.mainTps === undefined ? undefined : limitsFigure(s.limits, s.now)
  return {
    main:
      s.mainTps === undefined
        ? status && statusRow(status)
        : mainRow({
            status,
            tps: s.mainTps,
            tag: s.mainTag,
            runMs: s.now === undefined ? undefined : runMs(s.clock, s.now),
          }),
    limits: limits && limitsRow(limits, s.mainTag),
    totals: s.mainTps === undefined ? undefined : totalsRow({ tokens: s.totals, cost: costFigure(s.cost) }),
    agents: shown.map(r =>
      agentRow({ ...r, runMs: s.now === undefined || r.startedAt === undefined ? undefined : Math.max(0, s.now - r.startedAt) }),
    ),
  }
}

// Agent descriptions are a few words; one line, cut by code point, and an id suffix keeps two alike apart.
export const uniqueLabel = (s: State, description: string, id: string) => {
  const chars = [...description]
  const base = chars.length > LABEL_MAX ? `${chars.slice(0, LABEL_MAX - 1).join('').trimEnd()}…` : description
  const taken = [...s.running].some(o => o !== id && s.agents.get(o)?.label === base)
  return taken ? `${base}-${id.slice(-4)}` : base
}

// Another session goes on in this process (a /clear, a resume): what ran and was spent stays
// with the one before. A turn still busy counts on, from `at`, in the new one.
export const startOver = (s: State, at: number | undefined) => {
  s.session = undefined
  rebase(s.clock, at)
  s.totals = noTokens()
  resetCost(s.cost)
  contextEmptied(s.limits)
  s.mainTps = s.lastTps = s.mainTag = s.lastTag = undefined
  resetStatus(s.status)
}

export const newState = (): State => ({
  totals: noTokens(),
  cost: newCost(),
  limits: newLimits(),
  inBand: false,
  asks: 0,
  loads: 0,
  clock: newRunClock(),
  agents: new Map(),
  running: new Set(),
  status: newStatusState(),
})
