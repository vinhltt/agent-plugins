// The readout as data: one row for the main loop, one per subagent shown, each row a run of
// spans that says what every piece of text is. The status line joins the text; the band
// above the prompt colors the model and the effort. Pure: no `$` reaches this module.
import { compact, effortLabel } from './format.ts'

// What a figure is tagged with: the model that made it and the effort its request asked for.
// One per request, never changed after, so a restored figure can share its tag.
export interface Tag {
  model: string
  effort?: string | number
}

export interface Span {
  text: string
  role: 'model' | 'effort' | 'rest'
}

export type Row = Span[]

// Kept apart, not as one list: the status line puts `│` only after a main row.
export interface Readout {
  main?: Row
  agents: Row[]
}

export interface MainFigure {
  tps: string // '75.0', or '~72 (live)' while a response streams
  tag?: Tag
  totalIn: number
  totalOut: number
}

// A running subagent's figures: its live estimate while one stands, else its last exact one.
export interface AgentFigure {
  label: string
  live?: number
  liveTag?: Tag
  tps?: number
  tpsTag?: Tag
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

export const mainRow = (m: MainFigure): Row => [
  rest(`tok/s: ${m.tps}`),
  ...tagSpans(m.tag),
  rest(` · in: ${compact(m.totalIn)} · out: ${compact(m.totalOut)}`),
]

export const agentRow = (a: AgentFigure): Row =>
  a.live !== undefined
    ? [rest(a.label), ...tagSpans(a.liveTag), rest(` ~${a.live.toFixed(0)} (live)`)]
    : [rest(a.label), ...tagSpans(a.tpsTag), rest(` ${a.tps!.toFixed(1)}`)]

export const rowText = (row: Row) => row.map(s => s.text).join('')

// The one-line form, for a host with no band: the main readout, then `│` and the subagents joined
// by `·`; a lone subagent stands without a separator. Undefined when there is nothing to show.
export const plainText = (r: Readout) => {
  const main = r.main && rowText(r.main)
  const segs = r.agents.map(rowText)
  if (!segs.length) return main
  return main ? `${main} │ ${segs.join(' · ')}` : segs.join(' · ')
}
