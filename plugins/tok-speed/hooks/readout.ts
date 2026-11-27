// The readout as data: one row for the main loop, one per subagent shown, each row a run of
// spans that says what every piece of text is. The status line joins the text; the band
// above the prompt colors the status, the model and the effort. Pure: no `$` reaches this module.
import type { Family, Status } from './agent-status.ts'
import { compact, dur, effortLabel } from './format.ts'

// What a figure is tagged with: the model that made it and the effort its request asked for.
// One per request, never changed after, so a restored figure can share its tag.
export interface Tag {
  model: string
  effort?: string | number
}

// A status carries its family, so the band can color it; the other roles have one color each.
export type Span = { text: string; role: 'model' | 'effort' | 'rest' } | { text: string; role: 'status'; family: Family }

export type Row = Span[]

// Kept apart, not as one list: the band indents a subagent's row, never the main one.
export interface Readout {
  main?: Row
  agents: Row[]
}

export interface MainFigure {
  status?: Status // what main is doing or waiting for, ahead of the figures
  tps: string // '75.0', or '~72 (live)' while a response streams
  tag?: Tag
  totalIn: number
  totalOut: number
  runMs?: number // how long agents ran this session; absent until the clock was read
}

// A running subagent's figures: its live estimate while one stands, else its last exact one.
export interface AgentFigure {
  label: string
  live?: number
  liveTag?: Tag
  tps?: number
  tpsTag?: Tag
  runMs?: number // how long this run of the agent has been going
}

const rest = (text: string): Span => ({ text, role: 'rest' })

// ` [opus-5.5(high)]`, or ` [opus-5.5]` for a request without effort; nothing without a model.
const tagSpans = (tag?: Tag): Span[] => {
  if (!tag?.model) return []
  const effort = effortLabel(tag.effort)
  const spans: Span[] = [rest(' ['), { text: tag.model, role: 'model' }]
  if (effort !== undefined) spans.push({ text: `(${effort})`, role: 'effort' })
  spans.push(rest(']'))
  return spans
}

// The word alone, apart from the ` · ` after it: the band pads between the two, so the fields that
// follow stand still while the word changes. The plain line has no padding.
const statusSpan = (st: Status): Span => ({ text: st.word, role: 'status', family: st.family })

// Main's row before its first figure: the status and nothing else.
export const statusRow = (st: Status): Row => [statusSpan(st)]

// The status leads, the last field a band cut at its edge would lose. `run` stands before `in`,
// so a narrow terminal keeps it.
export const mainRow = (m: MainFigure): Row => [
  ...(m.status ? [statusSpan(m.status), rest(' · ')] : []),
  rest(`tok/s: ${m.tps}`),
  ...tagSpans(m.tag),
  rest(`${m.runMs === undefined ? '' : ` · run: ${dur(m.runMs)}`} · in: ${compact(m.totalIn)} · out: ${compact(m.totalOut)}`),
]

export const agentRow = (a: AgentFigure): Row => {
  const run = a.runMs === undefined ? '' : ` · ${dur(a.runMs)}`
  return a.live !== undefined
    ? [rest(a.label), ...tagSpans(a.liveTag), rest(` ~${a.live.toFixed(0)} (live)${run}`)]
    : [rest(a.label), ...tagSpans(a.tpsTag), rest(` ${a.tps!.toFixed(1)}${run}`)]
}

export const rowText = (row: Row) => row.map(s => s.text).join('')

// The one-line form, for a host with no band: the main readout and the subagents, each apart by
// `│`, since `·` already parts the fields inside a row. Undefined when there is nothing to show.
export const plainText = (r: Readout) => {
  const segs = [...(r.main ? [r.main] : []), ...r.agents].map(rowText)
  return segs.length ? segs.join(' │ ') : undefined
}
