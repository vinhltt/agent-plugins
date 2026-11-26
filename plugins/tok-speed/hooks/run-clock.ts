// Reference-counted stopwatch: time counts while at least one loop has a turn running and is not
// waiting on the person. Pure: every call takes the time.
export interface Turn {
  waits: number // questions and plan approvals this turn has open
}

export interface RunClock {
  total: number
  since?: number // when the first of the busy turns began; unset while nothing is busy
  turns: Map<string, Turn>
}

export const newRunClock = (): RunClock => ({ total: 0, turns: new Map() })

export const isBusy = (c: RunClock) => [...c.turns.values()].some(turn => turn.waits === 0)

// The loop has a turn open and is not waiting on the person.
export const isRunning = (c: RunClock, id: string) => c.turns.get(id)?.waits === 0

const change = (c: RunClock, at: number, edit: () => void) => {
  const was = isBusy(c)
  edit()
  const is = isBusy(c)
  if (!was && is) c.since = at
  else if (was && !is) {
    c.total += Math.max(0, at - c.since!)
    c.since = undefined
  }
}

export const start = (c: RunClock, id: string, at: number) => change(c, at, () => c.turns.set(id, { waits: 0 }))

export const stop = (c: RunClock, id: string, at: number) => change(c, at, () => c.turns.delete(id))

// The turn it paused, handed back to `resume`: an answer that comes after that turn ended, even
// when the same loop has a new turn by then, changes nothing.
export const pause = (c: RunClock, id: string, at: number): Turn | undefined => {
  const turn = c.turns.get(id)
  if (turn) change(c, at, () => turn.waits++)
  return turn
}

export const resume = (c: RunClock, turn: Turn | undefined, at: number) => {
  if (turn) change(c, at, () => turn.waits--)
}

export const runMs = (c: RunClock, now: number) => c.total + (c.since === undefined ? 0 : Math.max(0, now - c.since))

// Another session begins: what ran until now stays with the old one, what still runs counts on
// from `at`. With no time to count on from, the open turns close: each opens again at its loop's
// next request, which can only leave time out, never add any.
export const rebase = (c: RunClock, at: number | undefined) => {
  c.total = 0
  if (c.since === undefined) return
  if (at !== undefined) {
    c.since = at
    return
  }
  c.turns.clear()
  c.since = undefined
}
