// Keeps the readout current: reads the clock and the cost ledger, draws the readout where it goes,
// moves the run each second on the band, writes the totals, and ends the turns of agents that
// ended unheard.
import type { AgentInfo, EngineInterface, SessionCost, Timer } from 'claude-code'
import { loopGone } from './agent-status.ts'
import { plainText } from './readout.ts'
import { isBusy, stop } from './run-clock.ts'
import { enqueue } from './session-cost.ts'
import { save } from './session-totals.ts'
import { MAIN, readout, type State } from './state.ts'

// After main's turn the ledger is read every 5s for 30s: what the engine spends once a turn is
// over (a suggestion of the next prompt, a title) raises no event of its own.
const COST_POLL_MS = 5_000
const COST_POLLS = 6

// Reads the clock for the run figures and keeps the mark. A clock that rejects leaves the hook
// running: undefined. A stop or a pause may then fall back to the last mark, which can only
// leave time out. A start or an answer may not: the last mark can lie far back in idle time, or
// before the wait, so the loop opens again at its next request instead.
export async function now($: EngineInterface, s: State): Promise<number | undefined> {
  try {
    return (s.now = await $.clock.now())
  } catch {
    return undefined
  }
}

// The ticker: on the band, the run moves each second while a loop is busy; the status line
// changes only with the figures, as before. Called after every change to the clock or the band,
// inside the hooks around a question, a turn and a request, so it never throws.
export function pace($: EngineInterface, s: State) {
  const want = s.inBand && isBusy(s.clock)
  if (want === (s.timer !== undefined)) return
  if (want) {
    s.minuteAt = s.now
    try {
      s.timer = $.clock.every(1000, () => void tick($, s))
    } catch {
      // No ticker: the run still moves with the figures.
    }
    return
  }
  try {
    s.timer?.cancel()
  } catch {
    // A timer that cannot be stopped is dropped all the same.
  }
  s.timer = undefined
  // Gone idle: what ran is kept.
  void save($, s)
}

async function tick($: EngineInterface, s: State) {
  const at = await now($, s)
  if (at === undefined) return
  render($, s)
  if (at - (s.minuteAt ??= at) < 60_000) return
  s.minuteAt = at
  void save($, s)
  // A stuck agent keeps the clock busy while main is idle or waits on the person, for hours.
  // Main at work has its turn.complete check soon enough.
  const held = s.clock.turns.get(MAIN)
  if (!held || held.waits > 0) void reconcile($, s)
}

// Closes the turns of agents the engine no longer runs: a turn.complete never heard would keep
// the clock busy for good, and a dialog or a form it left open would wait on the person for good.
// Only a turn seen open before asking: one the agent began while the list was on its way stays.
// A list that fails ends nothing.
export async function reconcile($: EngineInterface, s: State) {
  const open = [...s.clock.turns].filter(([id]) => id !== MAIN)
  if (!open.length) return
  let list: readonly AgentInfo[]
  try {
    list = await $.agent.list()
  } catch {
    return
  }
  const running = new Set(
    list.filter(a => a.status === 'pending' || a.status === 'running' || a.status === 'waiting').map(a => a.id),
  )
  const ended = open.filter(([id]) => !running.has(id))
  if (!ended.length) return
  const at = (await now($, s)) ?? s.now
  if (at === undefined) return
  for (const [id, turn] of ended) {
    if (s.clock.turns.get(id) !== turn) continue
    stop(s.clock, id, at)
    const rec = s.agents.get(id)
    if (rec) rec.open = false
    s.running.delete(id)
    loopGone(s.status, id)
  }
  pace($, s)
  render($, s)
}

// Reads what the session has cost from the engine's ledger, for the model `tag` names when the
// reading comes at that model's stop chunk. Asked for at once, so the figure is the ledger's at this
// moment, and applied in the order asked. A read that fails, or lands after another session began,
// changes nothing. From the session's end to main's next turn nothing is read: the ledger may
// still hold the session that ended, and its total would become the next session's first reading,
// the mark a resumed session's stored cost is set against.
export function readCost($: EngineInterface, s: State, tag?: string): Promise<void> {
  if (s.ended) return Promise.resolve()
  let reading: Promise<SessionCost | undefined>
  try {
    reading = $.session.usage().then(u => u.cost)
  } catch {
    return Promise.resolve()
  }
  return costRead($, s, reading, tag)
}

// The ledger's figure the engine pushed (`session.measure`), applied as a reading with no model,
// unless it is older than the last reading.
export function costMeasured($: EngineInterface, s: State, cost: SessionCost | undefined): Promise<void> {
  if (s.ended) return Promise.resolve()
  return costRead($, s, Promise.resolve(cost), undefined, true)
}

async function costRead($: EngineInterface, s: State, reading: Promise<SessionCost | undefined>, tag?: string, pushed = false) {
  if (await enqueue(s.cost, reading, tag, pushed)) render($, s)
}

// Reads the ledger for a while after main's turn. Stopped by main's next turn, by the session's end,
// and by another session beginning; one poll at a time. None starts once the session ended, for a
// turn whose end the hooks beneath held past it.
export function pollCost($: EngineInterface, s: State) {
  stopCostPoll(s)
  if (s.ended) return
  const epoch = s.cost.epoch
  let left = COST_POLLS
  let timer: Timer | undefined
  const halt = () => {
    try {
      timer?.cancel()
    } catch {
      // A timer that cannot be stopped is dropped all the same.
    }
    if (s.costPoll === timer) s.costPoll = undefined
  }
  try {
    timer = s.costPoll = $.clock.every(COST_POLL_MS, () => {
      if (s.cost.epoch !== epoch) return halt()
      void readCost($, s)
      if (--left === 0) halt()
    })
  } catch {
    // No poll: the next request, turn end or measure reads the ledger again.
  }
}

export function stopCostPoll(s: State) {
  try {
    s.costPoll?.cancel()
  } catch {
    // A timer that cannot be stopped is dropped all the same.
  }
  s.costPoll = undefined
}

export function render($: EngineInterface, s: State) {
  if (s.asks === 0) place($, s)
  const text = plainText(readout(s))
  if (text === s.shown) return
  s.shown = text
  // The band's hook reads the state when it draws; the status line takes the text.
  if (s.inBand) $.ui.invalidate('ui.render')
  else $.ui.status(text)
}

// Moves the readout to the band where a surface draws one (the terminal, the desktop app), else
// to the status line (a -p run, the SDK). Asked once at the start, then at each attach or detach.
export function place($: EngineInterface, s: State) {
  const ask = ++s.asks
  void $.session
    .surfaces()
    .then(
      list => list.some(x => x === 'terminal' || x === 'desktop'),
      () => false,
    )
    .then(inBand => {
      // An attach or detach since asked again: its answer decides.
      if (ask !== s.asks || inBand === s.inBand) return
      s.inBand = inBand
      // Off the place that had it, then drawn anew where it goes now.
      if (inBand) $.ui.status(undefined)
      else $.ui.invalidate('ui.render')
      s.shown = undefined
      pace($, s)
      render($, s)
    })
}
