// The readout drawn in the band above the prompt: the main row first, the limits and the session's
// totals under it, then one row per subagent shown, the status, the model, the effort and each
// limit in colors of their own. Pure: the element table comes in from the hook, so no `$` reaches this module.
import type { ElementTable, RenderNode } from 'claude-code'
import { type Family, SLOT } from './agent-status.ts'
import type { Level, Readout, Row, Span } from './readout.ts'

// Theme keys, so every color follows the person's light or dark theme.
export const MODEL_COLOR = 'ide' // blue in every theme
export const EFFORT_COLOR = 'inactive' // gray
export const REST_COLOR = 'warning' // the yellow the status line is drawn in
// The status line's own prefix (the engine adds it there), kept so the readout looks the same.
// On the band a status takes its place.
export const PREFIX = 'tok-speed: '
export const AGENT_INDENT = '  '
// The totals' row leads with this word, padded to the status slot like main's word, then ` · `.
export const TOTAL_LABEL = 'total'
const TOTAL_LEAD = `${TOTAL_LABEL.padEnd(SLOT)} · `

// One theme key per family. What needs the person is also drawn inverse, so it stands out of the
// yellow row whatever the theme makes of the hue.
export const STATUS_COLOR: Record<Family, string> = {
  person: 'permission',
  working: 'claude',
  delegated: 'merged',
  done: 'success',
  error: 'error',
  stopped: 'inactive',
}

// How much of the context or of a rate-limit window is used: green, yellow, red.
export const LEVEL_COLOR: Record<Level, string> = { low: 'success', mid: 'warning', high: 'error' }

const COLOR = { model: MODEL_COLOR, effort: EFFORT_COLOR }

type BoxAndText = Pick<ElementTable, 'Box' | 'Text'>

// A status is its word in its family's color, then plain spaces out to the slot's width.
const spanNodes = (Text: BoxAndText['Text'], span: Span): RenderNode[] => {
  if (span.role === 'rest') return [span.text]
  if (span.role === 'limit') return [<Text color={LEVEL_COLOR[span.level]}>{span.text}</Text>]
  if (span.role !== 'status') return [<Text color={COLOR[span.role]}>{span.text}</Text>]
  const pad = ' '.repeat(Math.max(0, SLOT - [...span.text].length))
  const word = (
    <Text color={STATUS_COLOR[span.family]} {...(span.family === 'person' ? { inverse: true } : {})}>
      {span.text}
    </Text>
  )
  return pad ? [word, pad] : [word]
}

// The first row leads with the prefix, or with nothing where a status takes its place.
const firstLead = (row: Row) => (row[0]?.role === 'status' ? '' : PREFIX)

/**
 * One row per line, each cut at the band's edge rather than wrapped, so the band is always
 * 1 + N rows tall, one more with the limits and one more with the totals. `below` is what the hooks under this one drew;
 * it stays, after the rows.
 */
export const bandTree = ({ Box, Text }: BoxAndText, r: Readout, below?: RenderNode) => {
  const agents = r.agents.map((row): [string, Row] => [AGENT_INDENT, row])
  // With no main row the first subagent row takes the prefix.
  const lines: [lead: string, row: Row][] = r.main
    ? [
        [firstLead(r.main), r.main],
        ...(r.limits ? [['', r.limits] as [string, Row]] : []),
        ...(r.totals ? [[TOTAL_LEAD, r.totals] as [string, Row]] : []),
        ...agents,
      ]
    : agents.map(([lead, row], i) => [i === 0 ? firstLead(row) : lead, row])
  return (
    <Box flexDirection="column">
      {lines.map(([lead, row]) => (
        <Text wrap="truncate-end" color={REST_COLOR}>
          {lead}
          {row.flatMap(span => spanNodes(Text, span))}
        </Text>
      ))}
      {below}
    </Box>
  )
}
