// How full the session's context is and how much of the account's rate-limit windows is used, as the
// engine last reported them (`$.session.usage()`'s `context` and `rateLimits`). The context is
// measured against the window the engine compacts at, the model's own or a smaller one the person set
// (`autoCompactWindow`), since that is the room the conversation has. Pure: the
// readings come in from the hooks, so no `$` reaches this module.
import type { SessionContextUsage, SessionRateLimit, SessionUsage } from 'claude-code'

export interface LimitsState {
  context?: SessionContextUsage
  compactWindow?: number // unset until read: the model's own window stands in
  windows: SessionRateLimit[]
  emptied: number // times the context was emptied: a reading asked for before the last tells no fill
  windowAsks: number // readings of `compactWindow` asked for, so only the latest one's answer applies
}

export interface ContextFigure {
  tokens: number
  window: number
  percent: number // of the window, whole; past 100 when over it
}

export interface WindowFigure {
  label: string
  percent: number // used, whole
  leftMs?: number // until the window resets; absent where the engine named no time
}

export interface LimitsFigure {
  context?: ContextFigure
  windows: WindowFigure[]
}

// The windows shown, in the order shown. A gateway's `spend_limit` is not one of them.
const LABELS: readonly [kind: string, label: string][] = [
  ['five_hour', '5h'],
  ['seven_day', 'wk'],
]

export const newLimits = (): LimitsState => ({ windows: [], emptied: 0, windowAsks: 0 })

// `emptied` is the count as the reading was asked for.
export const noteLimits = (l: LimitsState, u: Pick<SessionUsage, 'context' | 'rateLimits'>, emptied = l.emptied) => {
  if (emptied === l.emptied) l.context = u.context
  l.windows = u.rateLimits ?? []
}

// The live window was emptied (a compaction, a /clear): its fill is unknown until the next response.
// The rate limits are the account's, so they stand.
export const contextEmptied = (l: LimitsState) => {
  l.emptied++
  l.context = undefined
}

// The engine's own `percent` is of the model's window, so it is worked out here.
const contextFigure = ({ context: c, compactWindow }: LimitsState): ContextFigure | undefined => {
  const window = compactWindow ?? c?.window
  if (c?.tokens === undefined || !window) return undefined
  return { tokens: c.tokens, window, percent: Math.round((c.tokens / window) * 100) }
}

// How long until the window resets. A time that does not parse is as good as none.
const leftMs = (w: SessionRateLimit, now: number | undefined) => {
  const at = w.resetsAt === undefined ? NaN : Date.parse(w.resetsAt)
  return now === undefined || Number.isNaN(at) ? undefined : at - now
}

// What there is to show at `now`, or undefined with nothing known. A window past its reset is left
// out: what was used of it says nothing about the one that began since.
export const limitsFigure = (l: LimitsState, now: number | undefined): LimitsFigure | undefined => {
  const context = contextFigure(l)
  const windows = LABELS.flatMap(([kind, label]): WindowFigure[] => {
    const w = l.windows.find(x => x.kind === kind)
    if (!w) return []
    const left = leftMs(w, now)
    return left !== undefined && left <= 0 ? [] : [{ label, percent: Math.round(w.percentUsed), leftMs: left }]
  })
  return context || windows.length ? { context, windows } : undefined
}

// Whether a time until a reset shows, and so goes stale by itself.
export const countsDown = (l: LimitsState, now: number | undefined) =>
  limitsFigure(l, now)?.windows.some(w => w.leftMs !== undefined) ?? false
