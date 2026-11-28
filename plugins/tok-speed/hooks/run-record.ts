// What tok-speed keeps of a session between processes, under `run:<session id>` in its store:
// how long agents ran, the session's tokens by kind and what it cost, with the time it was
// written. Pure.

// The session's cost as shown when it was written, and each model's part of it, by model tag.
export interface StoredCost {
  usd: number
  byModel: Record<string, number>
}

export interface RunRecord {
  run: number
  // Uncached input. A record written before the cache counts were kept apart has main's input
  // with its cache reads and writes here, and no `cr` or `cw`.
  in: number
  out: number
  cr: number // cache reads
  cw: number // cache writes
  cost?: StoredCost // absent while the cost was not known
  at: number // when it was written, by the clock that wrote it
}

export const RECORD_PREFIX = 'run:'

// Records kept at most; past that, those written longest ago go.
export const KEEP = 200

export const recordKey = (sessionId: string) => `${RECORD_PREFIX}${sessionId}`

const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// A stored cost, or undefined for anything else.
const parseCost = (value: unknown): StoredCost | undefined => {
  if (!isObject(value) || !amount(value.usd) || !isObject(value.byModel)) return undefined
  const byModel: Record<string, number> = {}
  for (const [tag, usd] of Object.entries(value.byModel)) {
    if (!amount(usd)) return undefined
    byModel[tag] = usd
  }
  return { usd: value.usd, byModel }
}

// A record as stored, or undefined for anything else: a value of another shape adds nothing.
// One written before the cache counts were kept apart reads with none, and one with no cost or a
// cost of another shape reads without one.
export const parseRecord = (value: unknown): RunRecord | undefined => {
  if (!isObject(value)) return undefined
  const { run, in: inTok, out, cr = 0, cw = 0, at } = value
  if (!(amount(run) && amount(inTok) && amount(out) && amount(cr) && amount(cw) && amount(at))) return undefined
  const cost = parseCost(value.cost)
  return { run, in: inTok, out, cr, cw, ...(cost ? { cost } : {}), at }
}

// The keys to delete so that `keep` records stay: the oldest by `at`, an unreadable one first.
export const stale = (records: readonly (readonly [key: string, value: unknown])[], keep = KEEP): string[] => {
  if (records.length <= keep) return []
  const at = (value: unknown) => parseRecord(value)?.at ?? -1
  return [...records]
    .sort((a, b) => at(a[1]) - at(b[1]))
    .slice(0, records.length - keep)
    .map(([key]) => key)
}
