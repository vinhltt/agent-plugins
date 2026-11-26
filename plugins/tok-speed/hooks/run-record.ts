// What tok-speed keeps of a session between processes, under `run:<session id>` in its store:
// how long agents ran and the tokens in and out, with the time it was written. Pure.

export interface RunRecord {
  run: number
  in: number
  out: number
  at: number // when it was written, by the clock that wrote it
}

export const RECORD_PREFIX = 'run:'

// Records kept at most; past that, those written longest ago go.
export const KEEP = 200

export const recordKey = (sessionId: string) => `${RECORD_PREFIX}${sessionId}`

const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

// A record as stored, or undefined for anything else: a value of another shape adds nothing.
export const parseRecord = (value: unknown): RunRecord | undefined => {
  if (typeof value !== 'object' || value === null) return undefined
  const { run, in: inTok, out, at } = value as Record<string, unknown>
  return amount(run) && amount(inTok) && amount(out) && amount(at) ? { run, in: inTok, out, at } : undefined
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
