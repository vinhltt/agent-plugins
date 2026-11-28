// The session's run, token and cost totals across processes: added in from the store when a
// session's first main turn starts, written back while the band shows them, so a `--resume`, a
// /resume or a hot reload goes on from where the session was. What the session ran while this
// process was not there is never counted: the time a turn began is not stored.
import type { EngineInterface } from 'claude-code'
import { runMs } from './run-clock.ts'
import { KEEP, parseRecord, RECORD_PREFIX, recordKey, type RunRecord, stale } from './run-record.ts'
import { carry, costTotal } from './session-cost.ts'
import { addTokens, type State, startOver } from './state.ts'

export interface Pending {
  key: string
  value: RunRecord
}

// What to write for the session now, or undefined: nothing is kept without the band, before the
// session's totals were added in, or before the clock was read. The cost is the total as shown,
// with each model's part, once it is known.
export const pending = (s: State): Pending | undefined => {
  if (!s.inBand || s.session === undefined || s.now === undefined) return undefined
  const usd = costTotal(s.cost)
  return {
    key: recordKey(s.session),
    value: {
      run: runMs(s.clock, s.now),
      in: s.totals.input,
      out: s.totals.output,
      cr: s.totals.cacheRead,
      cw: s.totals.cacheWrite,
      ...(usd === undefined ? {} : { cost: { usd, byModel: Object.fromEntries(s.cost.byModel) } }),
      at: s.now,
    },
  }
}

// Writes what `pending` holds. Taken before the first await, so a caller that clears the state
// right after has the totals of before written.
export async function save($: EngineInterface, s: State): Promise<void> {
  const p = pending(s)
  if (!p) return
  try {
    await $.store.set(p.key, p.value)
  } catch {
    return
  }
  if (!s.prune) return
  s.prune = false
  await prune($)
}

// Keeps the KEEP records written last. Only past the limit are the records read.
async function prune($: EngineInterface): Promise<void> {
  try {
    const keys = (await $.store.keys()).filter(k => k.startsWith(RECORD_PREFIX))
    if (keys.length <= KEEP) return
    const records = await Promise.all(keys.map(async k => [k, await $.store.get(k)] as const))
    await Promise.all(stale(records).map(k => $.store.delete(k)))
  } catch {
    // Tried again after the next load.
  }
}

// Adds the session's stored totals to the counts, once per session, at a main turn that began
// at `at`. True when it did. A read that fails leaves the session unloaded, so nothing smaller is
// written over its record, and the next main turn tries again.
export async function load($: EngineInterface, s: State, at: number | undefined): Promise<boolean> {
  const ask = ++s.loads
  let id: string
  try {
    id = await $.session.id()
  } catch {
    return false
  }
  if (ask !== s.loads || id === s.session) return false
  // Another session with no session.end heard: the one before keeps what it had.
  if (s.session !== undefined) {
    void save($, s)
    startOver(s, at)
  }
  let stored: unknown
  try {
    stored = await $.store.get(recordKey(id))
  } catch {
    return false
  }
  if (ask !== s.loads) return false
  const r = parseRecord(stored)
  if (r) {
    s.clock.total += r.run
    addTokens(s, { input: r.in, cacheRead: r.cr, cacheWrite: r.cw, output: r.out })
    // Set against the ledger's first reading of the session: only what the engine does not hold counts.
    if (r.cost) carry(s.cost, r.cost)
  }
  s.session = id
  s.prune = true
  return true
}
