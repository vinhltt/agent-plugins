// What the main agent is doing or waiting for, as one short word at the head of the main row.
// The hooks write events here; the readout reads `statusOf`. Pure: no `$` reaches this module.
import type { TurnCompleteReason } from 'claude-code'

// The band keeps the status in a slot this many cells wide, so the fields after it never move.
export const SLOT = 12

// The main loop's key, here and in the run clock. No agent id has angle brackets.
export const MAIN = '<main>'

// Who the row is waiting on, or how the turn went: each maps to one theme key on the band.
// `person`: you are needed. `working`: the model or a tool is at it. `delegated`: subagents or
// background work. `done`, `error`, `stopped`: how main's last turn ended.
export type Family = 'person' | 'working' | 'delegated' | 'done' | 'error' | 'stopped'

export interface Status {
  word: string // already cut to the slot
  family: Family
}

type Outcome = 'done' | 'error' | 'stopped'

// A question or a plan approval, one per call: a key per opening, so a /clear can drop them all
// and a `finally` that comes after it deletes nothing.
interface Wait {
  kind: 'ask' | 'plan'
  loop: string
}

export interface StatusState {
  // Main has had a turn in this session. Until then, and after a /clear, only what waits on the
  // person and a compaction show: no old outcome, no subagent count.
  began: boolean
  waits: Map<number, Wait>
  lastKey: number
  // The permission dialog each loop has open, by tool name. Map order is opening order: a new
  // request of the same loop goes to the end, so the first entry is the one open longest.
  permits: Map<string, string>
  // Loops with an MCP form open.
  forms: Set<string>
  // Permission requests and forms the hooks beneath are still deciding, by key, with their loop.
  // A loop that ends meanwhile, or a /clear, drops its keys: a dialog whose loop is gone by the
  // time the hooks beneath answer never opens, as nothing would be left to close it.
  deciding: Map<number, string>
  compacting: boolean
  // Main between `turn.start` and `turn.complete`: a request in flight (`think`) or the tools its
  // last response asked for. Undefined between turns.
  main?: { phase: 'think' } | { phase: 'tools'; names: string[] }
  // Tool names the request in flight has streamed so far.
  pending: string[]
  outcome?: Outcome
  // Background shells, monitors and the like still running when main's turn stopped.
  bg: number
}

export const newStatusState = (): StatusState => ({
  began: false,
  waits: new Map(),
  lastKey: 0,
  permits: new Map(),
  forms: new Set(),
  deciding: new Map(),
  compacting: false,
  pending: [],
  bg: 0,
})

// Another session goes on in this process (a /clear, a resume): nothing of the old one shows.
// Emptied in place, so a hook holding a key closes nothing that opens later.
export const resetStatus = (st: StatusState) => {
  st.began = st.compacting = false
  st.waits.clear()
  st.permits.clear()
  st.forms.clear()
  st.deciding.clear()
  st.main = st.outcome = undefined
  st.pending = []
  st.bg = 0
}

// `mcp__server__tool` reads as `tool`; any other name as it is.
export const shortTool = (name: string) => (name.startsWith('mcp__') ? name.split('__').at(-1) || name : name)

// Cut by code point: tool and status words are ASCII, so one code point is one cell.
export const fitSlot = (word: string) => {
  const chars = [...word]
  return chars.length > SLOT ? `${chars.slice(0, SLOT - 1).join('')}…` : word
}

// ---- Waits on the person ----

export const openWait = (st: StatusState, kind: Wait['kind'], loop = MAIN) => {
  const key = ++st.lastKey
  st.waits.set(key, { kind, loop })
  return key
}

export const closeWait = (st: StatusState, key: number) => st.waits.delete(key)

// The hooks beneath start deciding a request or a form of the loop.
export const startDeciding = (st: StatusState, loop = MAIN) => {
  const key = ++st.lastKey
  st.deciding.set(key, loop)
  return key
}

// They answered: true when the loop is still there to show what they let through.
export const stopDeciding = (st: StatusState, key: number) => st.deciding.delete(key)

// The dialog opened after the hooks beneath left the request undecided.
export const openPermit = (st: StatusState, tool: string, loop = MAIN) => {
  st.permits.delete(loop)
  st.permits.set(loop, tool)
}

export const openForm = (st: StatusState, loop = MAIN) => {
  st.forms.add(loop)
}

export const closeForm = (st: StatusState, loop = MAIN) => st.forms.delete(loop)

// A tool of the loop ended, failed or was refused. The dialog and the form belong to a tool call,
// and a loop's calls ask one at a time, so the first end closes both: closing early beats sticking.
// True when something closed, so a call that changes nothing costs nothing.
export const toolEnded = (st: StatusState, loop = MAIN) => {
  const permit = st.permits.delete(loop)
  const form = st.forms.delete(loop)
  return permit || form
}

// A loop that ended, or that the engine no longer runs: whatever it had open is gone with it.
export const loopGone = (st: StatusState, loop: string) => {
  let changed = toolEnded(st, loop)
  for (const [key, wait] of st.waits) if (wait.loop === loop) changed = st.waits.delete(key) || changed
  // Nothing shows for these yet, so dropping them changes nothing on the row.
  for (const [key, of] of st.deciding) if (of === loop) st.deciding.delete(key)
  return changed
}

// ---- Main's turn ----

// A new turn of main: the last one's outcome and background count go, and it thinks until its
// first request is out, so the slot never goes blank in between.
export const turnStarted = (st: StatusState) => {
  st.began = true
  st.outcome = undefined
  st.bg = 0
  st.main = { phase: 'think' }
  st.pending = []
}

// Main's request is out: the tools it waited on are over, and so is any dialog or form of theirs.
export const requestSent = (st: StatusState) => {
  st.began = true
  st.outcome = undefined
  st.main = { phase: 'think' }
  st.pending = []
  toolEnded(st, MAIN)
}

export const toolSeen = (st: StatusState, name: string) => {
  st.pending.push(name)
}

// Only a response that stopped to run tools changes the phase; any other stop, or none at all,
// leaves it where it was until the next request or the turn's end.
export const requestStopped = (st: StatusState, reason: string | null) => {
  if (reason === 'tool_use' && st.pending.length) st.main = { phase: 'tools', names: st.pending }
  st.pending = []
}

// A dialog still open when the turn ends was answered No: the person stopped it, nothing finished.
export const turnEnded = (st: StatusState, reason: TurnCompleteReason) => {
  const refused = st.permits.has(MAIN)
  loopGone(st, MAIN)
  st.main = undefined
  st.pending = []
  st.outcome = reason === 'error' || reason === 'refusal' ? 'error' : reason === 'aborted' || refused ? 'stopped' : 'done'
}

// Background work main's turn left running. Subagents count in the agents shown; a workflow is
// not shown at all.
export const backgroundSeen = (st: StatusState, tasks: readonly { type: string }[] | undefined) => {
  const was = st.bg
  st.bg = (tasks ?? []).filter(t => t.type !== 'subagent' && t.type !== 'workflow').length
  return st.bg !== was
}

// ---- The word shown ----

const as = (family: Family) => (word: string): Status => ({ word: fitSlot(word), family })
const person = as('person')
const working = as('working')
const delegated = as('delegated')

/**
 * The highest of these that holds. `agentsShown` is the count of subagent rows the readout shows,
 * so the count and the rows always agree.
 */
export const statusOf = (st: StatusState, agentsShown: number): Status | undefined => {
  const waits = [...st.waits.values()]
  if (waits.some(w => w.kind === 'ask')) return person('ask')
  if (waits.some(w => w.kind === 'plan')) return person('plan')
  if (st.forms.size) return person('mcp')
  const permit = st.permits.get(MAIN) ?? st.permits.values().next().value
  if (permit !== undefined) return person(`permit ${shortTool(permit)}`)
  if (!st.began) return st.compacting ? working('compact') : undefined
  if (st.outcome === 'error') return as('error')('error')
  if (st.compacting) return working('compact')
  if (st.main?.phase === 'think') return working('think')
  if (st.main?.phase === 'tools') {
    const { names } = st.main
    // An Agent call runs in the background: while its rows show, main waits on them.
    if (names.includes('Agent') && agentsShown > 0) return delegated(`agents ${agentsShown}`)
    return working(shortTool(names[0]!))
  }
  if (agentsShown > 0) return delegated(`agents ${agentsShown}`)
  if (st.bg > 0) return delegated(`bg ${st.bg}`)
  if (st.outcome) return as(st.outcome)(st.outcome)
  return undefined
}
