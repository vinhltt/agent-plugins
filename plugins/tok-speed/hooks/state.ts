// What tok-speed keeps for the session and the pure reads of it. No `$` reaches this module:
// the engine only lets `$` reach functions declared at the top of register.ts.
import { agentRow, mainRow, type Readout, type Tag } from './readout.ts'

const LABEL_MAX = 20

// One subagent's figures for its current run, plus what survives between its runs.
export interface AgentRecord {
  // Survive a new run: who the agent is does not change between its runs.
  label?: string
  ignored?: boolean // a teammate, or confirmed not listed by the time its run ended
  listing?: Promise<Listing> // the $.agent.list() lookup in flight; cleared to retry if not listed yet
  // Reset at each run's start.
  reqs: number
  inTok: number
  outTok: number
  reqMs: number
  tps?: number
  live?: number
  // One tag (model and effort) per figure: an aborted request clears `live` but leaves an earlier request's `tps`.
  tpsTag?: Tag
  liveTag?: Tag
}

// What one lookup learned: only 'absent' is proof the id is not an agent we show; 'error' says nothing.
export type Listing = 'listed' | 'absent' | 'error'

// Created per register() call: a hot reload starts the session totals over, which is fine for a readout.
// One object rather than closure variables because the engine only lets `$` reach functions
// declared at the top of register.ts, so those functions take the state as an argument.
export interface State {
  lastMark?: number
  totalIn: number
  totalOut: number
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
}

export const ensure = (s: State, id: string) => {
  let rec = s.agents.get(id)
  if (!rec) s.agents.set(id, (rec = { reqs: 0, inTok: 0, outTok: 0, reqMs: 0 }))
  return rec
}

// The one place the readout is composed: every event writes state, then renders.
// A subagent shows from its first figure until its run ends, and only once it has a label.
export const readout = (s: State): Readout => ({
  main:
    s.mainTps === undefined
      ? undefined
      : mainRow({ tps: s.mainTps, tag: s.mainTag, totalIn: s.totalIn, totalOut: s.totalOut }),
  agents: [...s.running]
    .map(id => s.agents.get(id))
    .filter(
      (r): r is AgentRecord & { label: string } =>
        !!r && r.label !== undefined && !r.ignored && (r.live ?? r.tps) !== undefined,
    )
    .map(agentRow),
})

// Agent descriptions are a few words; one line, cut by code point, and an id suffix keeps two alike apart.
export const uniqueLabel = (s: State, description: string, id: string) => {
  const chars = [...description]
  const base = chars.length > LABEL_MAX ? `${chars.slice(0, LABEL_MAX - 1).join('').trimEnd()}…` : description
  const taken = [...s.running].some(o => o !== id && s.agents.get(o)?.label === base)
  return taken ? `${base}-${id.slice(-4)}` : base
}

export const newState = (): State => ({
  totalIn: 0,
  totalOut: 0,
  inBand: false,
  asks: 0,
  agents: new Map(),
  running: new Set(),
})
