// The readout drawn in the band above the prompt: the main row first, then one row per
// subagent shown, the model and the effort in colors of their own. Pure: the element table
// comes in from the hook, so no `$` reaches this module.
import type { ElementTable, RenderNode } from 'claude-code'
import type { Readout, Span } from './readout.ts'

// Theme keys, so every color follows the person's light or dark theme.
export const MODEL_COLOR = 'ide' // blue in every theme
export const EFFORT_COLOR = 'inactive' // gray
export const REST_COLOR = 'warning' // the yellow the status line is drawn in
// The status line's own prefix (the engine adds it there), kept so the readout looks the same.
export const PREFIX = 'tok-speed: '
export const AGENT_INDENT = '  '

const COLOR: Record<Span['role'], string> = { model: MODEL_COLOR, effort: EFFORT_COLOR, rest: REST_COLOR }

type BoxAndText = Pick<ElementTable, 'Box' | 'Text'>

/**
 * One row per line, each cut at the band's edge rather than wrapped, so the band is always
 * 1 + N rows tall. `below` is what the hooks under this one drew; it stays, after the rows.
 */
export const bandTree = ({ Box, Text }: BoxAndText, r: Readout, below?: RenderNode) => {
  const rows = r.main ? [r.main, ...r.agents] : r.agents
  return (
    <Box flexDirection="column">
      {rows.map((row, i) => (
        <Text wrap="truncate-end" color={REST_COLOR}>
          {i === 0 ? PREFIX : AGENT_INDENT}
          {row.map(span => (span.role === 'rest' ? span.text : <Text color={COLOR[span.role]}>{span.text}</Text>))}
        </Text>
      ))}
      {below}
    </Box>
  )
}
