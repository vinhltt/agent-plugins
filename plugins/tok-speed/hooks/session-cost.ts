// What the session has cost, as the engine's ledger totals it (`$.session.usage()`'s `cost`, the
// figure /cost prints), and each model's part of it. Pure: the readings come in from the hooks,
// so no `$` reaches this module.
//
// The ledger is read as a request goes out and again at its stop chunk, whose figure already holds
// that response: what it grew in between is credited to the model that answered. What it grew at a
// reading with no model (a side query between requests, a compaction, the engine's work after a
// turn) is no model's, and shows as `other`.
import type { SessionCost } from 'claude-code'
import type { StoredCost } from './run-record.ts'

export interface CostState {
  raw?: number // the ledger at the last reading applied; unset until the session's first
  // The ledger at the session's first reading, before this process spent anything of its own:
  // on a resume, the part of the stored total the engine already holds.
  base?: number
  // The stored total of the session that loaded, if one was stored.
  stored?: number
  byModel: Map<string, number> // by model tag, without effort
  unknown: boolean // the ledger priced a model with no known price at another's rates
  absent: boolean // the last reading had no cost: the host keeps no ledger
  epoch: number // moved on as another session begins: a reading asked for before then is dropped
  chain: Promise<void> // readings apply one at a time, in the order they were asked for
}

// The cost as shown: the total, whether a price was unknown, each model's part, largest first, and
// what no model was credited.
export interface CostFigure {
  usd: number
  unknown: boolean
  models: { tag: string; usd: number }[]
  other: number
}

export const newCost = (): CostState => ({
  byModel: new Map(),
  unknown: false,
  absent: false,
  epoch: 0,
  chain: Promise.resolve(),
})

// What the session had cost before this process's ledger began counting it: the part of the
// stored total that the ledger did not hold at the session's first reading.
export const offset = (c: CostState) =>
  c.stored === undefined || c.base === undefined ? 0 : Math.max(0, c.stored - c.base)

// One reading of the ledger, for the model `tag` names when the reading came at its stop chunk.
// The session's first reading only marks where the ledger stood. A `pushed` figure is one the
// engine sent rather than one read on the spot (`session.measure`): it may have been taken before
// the last reading, and one lower than it holds nothing newer, so it is passed over rather than
// moving the mark back, which would credit the next model again with what was credited already.
export const apply = (c: CostState, cost: SessionCost | undefined, tag?: string, pushed = false) => {
  if (!cost) {
    c.absent = true
    return
  }
  if (pushed && c.raw !== undefined && cost.usd < c.raw) return
  c.absent = false
  c.unknown = cost.hasUnknownPrice === true
  if (c.raw === undefined) c.base = cost.usd
  else if (tag !== undefined) c.byModel.set(tag, (c.byModel.get(tag) ?? 0) + Math.max(0, cost.usd - c.raw))
  c.raw = cost.usd
}

// Puts a reading in line behind every reading asked for before it. It is asked for by the caller
// at the moment it measures, so its figure is the ledger's then; it applies only if no other
// session began meanwhile. One that fails applies nothing. True once it applied.
export const enqueue = (c: CostState, reading: Promise<SessionCost | undefined>, tag?: string, pushed = false): Promise<boolean> => {
  const epoch = c.epoch
  // Settled at once, so a reading that fails while it waits its turn is never left unhandled.
  const settled = reading.then(
    cost => ({ cost }),
    () => undefined,
  )
  const applied = c.chain.then(async () => {
    const r = await settled
    if (!r || epoch !== c.epoch) return false
    apply(c, r.cost, tag, pushed)
    return true
  })
  c.chain = applied.then(() => {})
  return applied
}

// The stored cost of the session that loaded: each model's part, and the total, of which only the
// part the ledger did not hold at the session's first reading is added. The engine was seen to
// restore the whole total on every resume; one starting from zero gets the whole stored total.
export const carry = (c: CostState, stored: StoredCost) => {
  for (const [tag, usd] of Object.entries(stored.byModel)) c.byModel.set(tag, (c.byModel.get(tag) ?? 0) + usd)
  c.stored = stored.usd
}

// What the session has cost so far, or undefined while nothing is known. Before the ledger's first
// reading a stored total shows as stored.
export const costTotal = (c: CostState): number | undefined => (c.raw === undefined ? c.stored : c.raw + offset(c))

// The cost to show beside the tokens: none while nothing is known, nor where the host keeps no ledger.
export const costFigure = (c: CostState): CostFigure | undefined => {
  const usd = costTotal(c)
  if (usd === undefined || c.absent) return undefined
  const models = [...c.byModel]
    .map(([tag, part]) => ({ tag, usd: part }))
    .sort((a, b) => b.usd - a.usd || a.tag.localeCompare(b.tag))
  const credited = models.reduce((n, m) => n + m.usd, 0)
  return { usd, unknown: c.unknown, models, other: Math.max(0, usd - credited) }
}

// Another session begins (a /clear, a resume): what was spent stays with the one before, and a
// reading still on its way is dropped. The new session's readings queue apart, so one the host
// never answered holds up none of them.
export const resetCost = (c: CostState) => {
  c.epoch++
  c.raw = c.base = c.stored = undefined
  c.chain = Promise.resolve()
  c.byModel.clear()
  c.unknown = c.absent = false
}
