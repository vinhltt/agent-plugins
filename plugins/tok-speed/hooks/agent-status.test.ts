import { expect, test } from 'claude-code/testing'
import {
  backgroundSeen,
  closeForm,
  closeWait,
  fitSlot,
  loopGone,
  newStatusState,
  openForm,
  openPermit,
  openWait,
  requestSent,
  requestStopped,
  resetStatus,
  shortTool,
  startDeciding,
  type StatusState,
  statusOf,
  stopDeciding,
  toolEnded,
  toolSeen,
  turnEnded,
  turnStarted,
} from './agent-status.ts'

// The word and family shown, as one string, for short assertions.
const shown = (st: StatusState, agents = 0) => {
  const s = statusOf(st, agents)
  return s && `${s.word}:${s.family}`
}

// A state with main inside a turn.
const busy = () => {
  const st = newStatusState()
  turnStarted(st)
  return st
}

// Main's response asked for these tools.
const asked = (st: StatusState, ...names: string[]) => {
  requestSent(st)
  for (const n of names) toolSeen(st, n)
  requestStopped(st, 'tool_use')
}

test('nothing shows before main has had a turn', () => {
  expect(shown(newStatusState())).toBeUndefined()
  // Not even the rows of subagents: the count starts with main's first turn.
  expect(shown(newStatusState(), 2)).toBeUndefined()
})

test('main moves from think to its tools to the outcome of the turn', () => {
  const st = newStatusState()
  turnStarted(st)
  expect(shown(st)).toBe('think:working')
  requestSent(st)
  expect(shown(st)).toBe('think:working')
  toolSeen(st, 'Read')
  // A name streams in, but the response still runs: still thinking.
  expect(shown(st)).toBe('think:working')
  requestStopped(st, 'tool_use')
  expect(shown(st)).toBe('Read:working')
  requestSent(st)
  expect(shown(st)).toBe('think:working')
  requestStopped(st, 'end_turn')
  // Any other stop keeps think until the turn ends.
  expect(shown(st)).toBe('think:working')
  turnEnded(st, 'answer')
  expect(shown(st)).toBe('done:done')
})

test('a stream cut short, with no stop or a null one, leaves the phase where it was', () => {
  const st = busy()
  asked(st, 'Bash')
  requestSent(st)
  toolSeen(st, 'Grep')
  requestStopped(st, null)
  expect(shown(st)).toBe('think:working')
  // A request that ended without any stop: no call, the last phase stands.
  asked(st, 'Glob')
  expect(shown(st)).toBe('Glob:working')
})

test('a stop for tools with no tool name seen keeps think', () => {
  const st = busy()
  requestSent(st)
  requestStopped(st, 'tool_use')
  expect(shown(st)).toBe('think:working')
})

test('names gathered for one request do not carry into the next', () => {
  const st = busy()
  requestSent(st)
  toolSeen(st, 'Bash')
  requestStopped(st, 'end_turn')
  requestSent(st)
  toolSeen(st, 'Edit')
  requestStopped(st, 'tool_use')
  expect(shown(st)).toBe('Edit:working')
})

test('the first tool of a response names it, an MCP tool by its last part', () => {
  const st = busy()
  asked(st, 'mcp__probe-elicit__pick_color', 'Bash')
  expect(shown(st)).toBe('pick_color:working')
  expect(shortTool('mcp__plugin_x_server__ping')).toBe('ping')
  expect(shortTool('WebSearch')).toBe('WebSearch')
  expect(shortTool('mcp__')).toBe('mcp__')
})

test('a response that called Agent shows the agents while their rows show, else the tool', () => {
  const st = busy()
  asked(st, 'Bash', 'Agent')
  expect(shown(st, 0)).toBe('Bash:working')
  expect(shown(st, 2)).toBe('agents 2:delegated')
  asked(st, 'Agent')
  expect(shown(st, 0)).toBe('Agent:working')
  // A response without Agent names its tool even while other rows show.
  asked(st, 'Read')
  expect(shown(st, 1)).toBe('Read:working')
})

test('turn outcomes: error and refusal, aborted, answer', () => {
  for (const [reason, want] of [['error', 'error:error'], ['refusal', 'error:error'], ['aborted', 'stopped:stopped'], ['answer', 'done:done']] as const) {
    const st = busy()
    turnEnded(st, reason)
    expect(shown(st)).toBe(want)
  }
})

test('a new turn drops the old outcome and thinks at once', () => {
  const st = busy()
  turnEnded(st, 'error')
  turnStarted(st)
  expect(shown(st)).toBe('think:working')
})

test('a request going out drops an old outcome too, as for a turn whose start went unheard', () => {
  const st = busy()
  turnEnded(st, 'error')
  requestSent(st)
  expect(shown(st)).toBe('think:working')
})

test('the agents still shown after main is done, then done once they are gone', () => {
  const st = busy()
  turnEnded(st, 'answer')
  // A backgrounded Agent call has no figure yet when main ends: done shows first.
  expect(shown(st, 0)).toBe('done:done')
  expect(shown(st, 1)).toBe('agents 1:delegated')
  expect(shown(st, 0)).toBe('done:done')
})

test('background work counts shells and the like, never subagents or workflows', () => {
  const st = busy()
  const changed = backgroundSeen(st, [
    { type: 'shell' },
    { type: 'subagent' },
    { type: 'monitor' },
    { type: 'workflow' },
  ])
  expect(changed).toBe(true)
  expect(backgroundSeen(st, [{ type: 'shell' }, { type: 'monitor' }])).toBe(false)
  turnEnded(st, 'answer')
  expect(shown(st)).toBe('bg 2:delegated')
  // Agents shown rank above background work.
  expect(shown(st, 1)).toBe('agents 1:delegated')
  expect(backgroundSeen(st, undefined)).toBe(true)
  expect(shown(st)).toBe('done:done')
})

test('background work is counted whether its stop comes before or after the turn ends', () => {
  const before = busy()
  backgroundSeen(before, [{ type: 'shell' }])
  turnEnded(before, 'answer')
  const after = busy()
  turnEnded(after, 'answer')
  backgroundSeen(after, [{ type: 'shell' }])
  expect(shown(before)).toBe('bg 1:delegated')
  expect(shown(after)).toBe('bg 1:delegated')
})

test('background work clears at main\'s next turn', () => {
  const st = busy()
  backgroundSeen(st, [{ type: 'shell' }])
  turnEnded(st, 'answer')
  turnStarted(st)
  turnEnded(st, 'answer')
  expect(shown(st)).toBe('done:done')
})

test('the ladder, top to bottom: each status hides every one below it', () => {
  const st = busy()
  turnEnded(st, 'answer')
  expect(shown(st)).toBe('done:done')
  backgroundSeen(st, [{ type: 'shell' }])
  expect(shown(st)).toBe('bg 1:delegated')
  expect(shown(st, 1)).toBe('agents 1:delegated')
  turnStarted(st)
  backgroundSeen(st, [{ type: 'shell' }])
  asked(st, 'Bash')
  expect(shown(st, 1)).toBe('Bash:working')
  requestSent(st)
  expect(shown(st, 1)).toBe('think:working')
  st.compacting = true
  expect(shown(st, 1)).toBe('compact:working')
  turnEnded(st, 'error')
  expect(shown(st, 1)).toBe('error:error')
  openPermit(st, 'Bash', 'a')
  expect(shown(st, 1)).toBe('permit Bash:person')
  openForm(st, 'a')
  expect(shown(st, 1)).toBe('mcp:person')
  openWait(st, 'plan', 'a')
  expect(shown(st, 1)).toBe('plan:person')
  openWait(st, 'ask')
  expect(shown(st, 1)).toBe('ask:person')
})

test('stopped ranks above done and below background work', () => {
  const st = busy()
  turnEnded(st, 'aborted')
  expect(shown(st)).toBe('stopped:stopped')
  backgroundSeen(st, [{ type: 'shell' }])
  expect(shown(st)).toBe('bg 1:delegated')
})

test('a compaction shows even before main\'s first turn, and an error turn stays above it', () => {
  const st = newStatusState()
  st.compacting = true
  expect(shown(st)).toBe('compact:working')
  st.compacting = false
  turnStarted(st)
  turnEnded(st, 'refusal')
  st.compacting = true
  expect(shown(st)).toBe('error:error')
})

test('a question or a plan of any loop shows before main has had a turn', () => {
  const st = newStatusState()
  const key = openWait(st, 'ask', 'a')
  expect(shown(st)).toBe('ask:person')
  closeWait(st, key)
  expect(shown(st)).toBeUndefined()
})

test('each question closes by its own key; a close for a key gone does nothing', () => {
  const st = busy()
  const one = openWait(st, 'ask')
  const two = openWait(st, 'ask')
  expect(closeWait(st, one)).toBe(true)
  expect(shown(st)).toBe('ask:person')
  expect(closeWait(st, one)).toBe(false)
  expect(shown(st)).toBe('ask:person')
  closeWait(st, two)
  expect(shown(st)).toBe('think:working')
})

test('a question ranks above a plan approval open at the same time', () => {
  const st = busy()
  const plan = openWait(st, 'plan')
  const ask = openWait(st, 'ask', 'a')
  expect(shown(st)).toBe('ask:person')
  closeWait(st, ask)
  expect(shown(st)).toBe('plan:person')
  closeWait(st, plan)
  expect(shown(st)).toBe('think:working')
})

test('a wait whose loop ended closes with it; a /clear closes them all, and a late close is harmless', () => {
  const st = busy()
  const sub = openWait(st, 'ask', 'a')
  expect(loopGone(st, 'a')).toBe(true)
  expect(shown(st)).toBe('think:working')
  expect(closeWait(st, sub)).toBe(false)
  const own = openWait(st, 'plan')
  resetStatus(st)
  expect(shown(st)).toBeUndefined()
  expect(closeWait(st, own)).toBe(false)
  // A key taken after the reset is never one of the old ones.
  const next = openWait(st, 'ask')
  expect(next).not.toBe(own)
  closeWait(st, own)
  expect(shown(st)).toBe('ask:person')
})

test('main\'s turn end closes a question main left open', () => {
  const st = busy()
  openWait(st, 'ask')
  turnEnded(st, 'aborted')
  expect(shown(st)).toBe('stopped:stopped')
})

test('a permission dialog names its tool, cut to the slot with the word', () => {
  const st = busy()
  openPermit(st, 'mcp__probe-elicit__pick_color')
  expect(shown(st)).toBe('permit pick…:person')
  openPermit(st, 'Bash')
  expect(shown(st)).toBe('permit Bash:person')
})

test('main\'s dialog shows first, then the one a subagent opened earliest', () => {
  const st = busy()
  openPermit(st, 'Bash', 'b')
  openPermit(st, 'Edit', 'a')
  expect(shown(st)).toBe('permit Bash:person')
  openPermit(st, 'Write')
  expect(shown(st)).toBe('permit Write:person')
  toolEnded(st)
  expect(shown(st)).toBe('permit Bash:person')
  // A new request of the same loop is the newest open.
  openPermit(st, 'Grep', 'b')
  expect(shown(st)).toBe('permit Edit:person')
})

test('a permit closes when its loop\'s tool ends, fails or is refused', () => {
  const st = busy()
  openPermit(st, 'Bash', 'a')
  // Another loop's tool ending leaves it open.
  expect(toolEnded(st)).toBe(false)
  expect(shown(st)).toBe('permit Bash:person')
  expect(toolEnded(st, 'a')).toBe(true)
  expect(shown(st)).toBe('think:working')
  expect(toolEnded(st, 'a')).toBe(false)
})

test('main\'s permit closes at main\'s next request', () => {
  const st = busy()
  openPermit(st, 'Bash')
  requestSent(st)
  expect(shown(st)).toBe('think:working')
})

test('a permit main left open at its turn\'s end was answered No: stopped, not done', () => {
  const st = busy()
  openPermit(st, 'Bash')
  turnEnded(st, 'answer')
  expect(shown(st)).toBe('stopped:stopped')
  // An error still reads as an error.
  const err = busy()
  openPermit(err, 'Bash')
  turnEnded(err, 'error')
  expect(shown(err)).toBe('error:error')
})

test('a subagent\'s permit closes when its loop is gone, and only its own', () => {
  const st = busy()
  openPermit(st, 'Bash', 'a')
  openPermit(st, 'Edit', 'b')
  expect(loopGone(st, 'a')).toBe(true)
  expect(shown(st)).toBe('permit Edit:person')
  expect(loopGone(st, 'a')).toBe(false)
})

test('a subagent\'s permit outlives main\'s turn end, which closes only main\'s', () => {
  const st = busy()
  openPermit(st, 'Bash', 'a')
  turnEnded(st, 'answer')
  expect(shown(st)).toBe('permit Bash:person')
})

test('a /clear closes every permit and form', () => {
  const st = busy()
  openPermit(st, 'Bash')
  openPermit(st, 'Bash', 'a')
  openForm(st, 'a')
  resetStatus(st)
  expect(shown(st)).toBeUndefined()
})

test('a request the hooks beneath still decide lasts as long as its loop: its end or a /clear drops it, another loop\'s end does not', () => {
  const st = busy()
  const ofMain = startDeciding(st)
  const ofA = startDeciding(st, 'a')
  const ofB = startDeciding(st, 'b')
  // Nothing shows while they decide, so dropping it changes nothing on the row.
  expect(loopGone(st, 'a')).toBe(false)
  expect(stopDeciding(st, ofA)).toBe(false)
  expect(stopDeciding(st, ofB)).toBe(true)
  turnEnded(st, 'answer')
  expect(stopDeciding(st, ofMain)).toBe(false)
  const late = startDeciding(st, 'b')
  resetStatus(st)
  expect(stopDeciding(st, late)).toBe(false)
})

test('an MCP form ranks above the permit of the same call', () => {
  const st = busy()
  openPermit(st, 'mcp__lab__pick')
  openForm(st)
  expect(shown(st)).toBe('mcp:person')
  expect(closeForm(st)).toBe(true)
  expect(shown(st)).toBe('permit pick:person')
  expect(closeForm(st)).toBe(false)
})

test('an MCP form closes at its result, its loop\'s tool end, main\'s turn end, or its loop gone', () => {
  const st = busy()
  openForm(st)
  closeForm(st)
  expect(shown(st)).toBe('think:working')
  openForm(st)
  toolEnded(st)
  expect(shown(st)).toBe('think:working')
  openForm(st)
  turnEnded(st, 'answer')
  expect(shown(st)).toBe('done:done')
  openForm(st, 'a')
  loopGone(st, 'a')
  expect(shown(st)).toBe('done:done')
})

test('a /clear leaves nothing of the old session, not the outcome nor the background count', () => {
  const st = busy()
  backgroundSeen(st, [{ type: 'shell' }])
  turnEnded(st, 'answer')
  st.compacting = true
  resetStatus(st)
  expect(shown(st)).toBeUndefined()
  expect(shown(st, 1)).toBeUndefined()
})

test('a word longer than the slot is cut to 11 characters and an ellipsis', () => {
  expect(fitSlot('think')).toBe('think')
  expect(fitSlot('123456789012')).toBe('123456789012')
  expect(fitSlot('1234567890123')).toBe('12345678901…')
  const st = busy()
  asked(st, 'mcp__s__a_very_long_tool_name')
  expect(statusOf(st, 0)?.word).toBe('a_very_long…')
})
