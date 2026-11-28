// The readout as data: one row for the main loop, one for the session's totals, one per subagent
// shown, each row a run of spans that says what every piece of text is. The status line joins the
// text; the band above the prompt colors the status, the model and the effort. Pure: no `$`
// reaches this module.
import type { Family, Status } from './agent-status.ts'
import { compact, dur, effortLabel, money } from './format.ts'
import type { CostFigure } from './session-cost.ts'

// What a figure is tagged with: the model that made it and the effort its request asked for.
// One per request, never changed after, so a restored figure can share its tag.
export interface Tag {
  model: string
  effort?: string | number
}

// A status carries its family, so the band can color it; the other roles have one color each.
export type Span = { text: string; role: 'model' | 'effort' | 'rest' } | { text: string; role: 'status'; family: Family }

export type Row = Span[]

// Kept apart, not as one list: the band indents a subagent's row, never the main one, and labels
// the totals' row, which the status line joins to the main one.
export interface Readout {
  main?: Row
  totals?: Row // only beside a main figure
  agents: Row[]
}

export interface MainFigure {
  status?: Status // what main is doing or waiting for, ahead of the figures
  tps: string // '75.0', or '~72 (live)' while a response streams
  tag?: Tag
  runMs?: number // how long agents ran this session; absent until the clock was read
}

// The session's tokens by kind, in the API's own counts: every loop's requests and compactions.
export interface Tokens {
  input: number // uncached
  cacheRead: number
  cacheWrite: number
  output: number
}

export interface TotalsFigure {
  tokens: Tokens
  cost?: CostFigure // absent until the ledger was read, and where the host keeps none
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

// The status leads, the last field a band cut at its edge would lose; `run` ends the row.
export const mainRow = (m: MainFigure): Row => [
  ...(m.status ? [statusSpan(m.status), rest(' · ')] : []),
  rest(`tok/s: ${m.tps}`),
  ...tagSpans(m.tag),
  ...(m.runMs === undefined ? [] : [rest(` · run: ${dur(m.runMs)}`)]),
]

// A part that shows as nothing but zeros at the precision money is shown in.
const isZero = (usd: number) => /^[0.]+$/.test(money(usd))

// The session's totals: the tokens by kind, then what the session cost, an estimate (`~$`, `?`
// once a model in it had no known price), then each model's part, largest first, and `other`
// last; a part that shows as zero is left out.
export const totalsRow = ({ tokens: t, cost }: TotalsFigure): Row => {
  const row: Row = [
    rest(`in: ${compact(t.input)} · cache r: ${compact(t.cacheRead)} · cache w: ${compact(t.cacheWrite)} · out: ${compact(t.output)}`),
  ]
  if (!cost) return row
  row.push(rest(` · ~$${money(cost.usd)}${cost.unknown ? '?' : ''}`))
  const parts = [...cost.models, { tag: undefined, usd: cost.other }].filter(p => !isZero(p.usd))
  if (!parts.length) return row
  row.push(rest(' ('))
  for (const [i, p] of parts.entries()) {
    if (i > 0) row.push(rest(' · '))
    row.push(p.tag === undefined ? rest('other') : { text: p.tag, role: 'model' }, rest(` ~$${money(p.usd)}`))
  }
  row.push(rest(')'))
  return row
}

export const agentRow = (a: AgentFigure): Row => {
  const run = a.runMs === undefined ? '' : ` · ${dur(a.runMs)}`
  return a.live !== undefined
    ? [rest(a.label), ...tagSpans(a.liveTag), rest(` ~${a.live.toFixed(0)} (live)${run}`)]
    : [rest(a.label), ...tagSpans(a.tpsTag), rest(` ${a.tps!.toFixed(1)}${run}`)]
}

export const rowText = (row: Row) => row.map(s => s.text).join('')

// The one-line form, for a host with no band: the main readout with the totals joined on by ` · `,
// then the subagents, each apart by `│`, since `·` already parts the fields inside a row.
// Undefined when there is nothing to show.
export const plainText = (r: Readout) => {
  const main = r.main && [r.main, ...(r.totals ? [r.totals] : [])].map(rowText).join(' · ')
  const segs = [...(main ? [main] : []), ...r.agents.map(rowText)]
  return segs.length ? segs.join(' │ ') : undefined
}
