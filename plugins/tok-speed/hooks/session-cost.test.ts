import type { SessionCost } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { apply, carry, costFigure, costTotal, enqueue, newCost, offset, resetCost } from './session-cost.ts'

// Amounts are sums of powers of two, so every figure is exact.
const usd = (n: number): SessionCost => ({ usd: n })

// A reading the test answers when it likes.
const later = () => {
  let answer!: (cost: SessionCost | undefined) => void
  let fail!: () => void
  const reading = new Promise<SessionCost | undefined>((resolve, reject) => {
    answer = resolve
    fail = () => reject(new Error('no ledger'))
  })
  return { reading, answer, fail }
}

test('the first reading only marks where the ledger stands; a stop reading credits its model what the ledger grew since', () => {
  const c = newCost()
  apply(c, usd(0.5), 'opus-5.5')
  expect(c.byModel.size).toBe(0)
  apply(c, usd(0.5))
  apply(c, usd(1.5), 'opus-5.5')
  apply(c, usd(1.75))
  apply(c, usd(2), 'haiku-5.5')
  expect(costFigure(c)).toEqual({
    usd: 2,
    unknown: false,
    models: [
      { tag: 'opus-5.5', usd: 1 },
      { tag: 'haiku-5.5', usd: 0.25 },
    ],
    // The first mark and what grew at the reading with no model.
    other: 0.75,
  })
})

test('a model credited again adds up, and the models go largest first, equal ones by name', () => {
  const c = newCost()
  apply(c, usd(0))
  apply(c, usd(0.25), 'sonnet-5.5')
  apply(c, usd(0.5), 'haiku-5.5')
  apply(c, usd(0.75), 'sonnet-5.5')
  apply(c, usd(1), 'fable-5')
  expect(costFigure(c)?.models).toEqual([
    { tag: 'sonnet-5.5', usd: 0.5 },
    { tag: 'fable-5', usd: 0.25 },
    { tag: 'haiku-5.5', usd: 0.25 },
  ])
})

test('a reading lower than the last credits nothing and never takes other below zero', () => {
  const c = newCost()
  apply(c, usd(1))
  apply(c, usd(2), 'opus-5.5')
  apply(c, usd(0.5), 'opus-5.5')
  expect(costFigure(c)).toEqual({ usd: 0.5, unknown: false, models: [{ tag: 'opus-5.5', usd: 1 }], other: 0 })
})

test('readings apply in the order asked, whatever order they answer in', async () => {
  const c = newCost()
  const sent = later()
  const stop = later()
  const applied = [enqueue(c, sent.reading), enqueue(c, stop.reading, 'opus-5.5')]
  // The stop's figure comes first; applied first it would be the mark, and the model credited nothing.
  stop.answer(usd(1.5))
  await Promise.resolve()
  expect(c.raw).toBeUndefined()
  sent.answer(usd(0.5))
  expect(await Promise.all(applied)).toEqual([true, true])
  expect(costFigure(c)?.models).toEqual([{ tag: 'opus-5.5', usd: 1 }])
})

test('a reading asked for before another session began is dropped, and the new one starts from zero', async () => {
  const c = newCost()
  apply(c, usd(0))
  apply(c, usd(2), 'opus-5.5')
  const late = later()
  const dropped = enqueue(c, late.reading, 'opus-5.5')
  resetCost(c)
  expect(costFigure(c)).toBeUndefined()
  const fresh = enqueue(c, Promise.resolve(usd(0)))
  late.answer(usd(3))
  expect(await dropped).toBe(false)
  expect(await fresh).toBe(true)
  expect(await enqueue(c, Promise.resolve(usd(0.25)), 'haiku-5.5')).toBe(true)
  expect(costFigure(c)).toEqual({ usd: 0.25, unknown: false, models: [{ tag: 'haiku-5.5', usd: 0.25 }], other: 0 })
})

test('a reading that fails changes nothing, and the ones after it go on', async () => {
  const c = newCost()
  const failing = later()
  const applied = [enqueue(c, Promise.resolve(usd(0))), enqueue(c, failing.reading), enqueue(c, Promise.resolve(usd(0.5)), 'opus-5.5')]
  failing.fail()
  expect(await Promise.all(applied)).toEqual([true, false, true])
  expect(costTotal(c)).toBe(0.5)
  expect(costFigure(c)?.models).toEqual([{ tag: 'opus-5.5', usd: 0.5 }])
})

test('a reading with no cost hides the figure, as a host with no ledger; one with a cost shows it again', () => {
  const c = newCost()
  apply(c, usd(0.5))
  apply(c, undefined)
  expect(c.absent).toBe(true)
  expect(costFigure(c)).toBeUndefined()
  apply(c, usd(1), 'opus-5.5')
  expect(costFigure(c)).toEqual({ usd: 1, unknown: false, models: [{ tag: 'opus-5.5', usd: 0.5 }], other: 0.5 })
})

test('a model with no known price marks the figure, as the ledger says it', () => {
  const c = newCost()
  apply(c, { usd: 0.5, hasUnknownPrice: true })
  expect(costFigure(c)?.unknown).toBe(true)
})

test('resumed where the engine restored the total: the stored cost is not counted twice', () => {
  const c = newCost()
  carry(c, { usd: 1.5, byModel: { 'opus-5.5': 1.25 } })
  apply(c, usd(1.5))
  apply(c, usd(2), 'opus-5.5')
  expect(offset(c)).toBe(0)
  expect(costFigure(c)).toEqual({ usd: 2, unknown: false, models: [{ tag: 'opus-5.5', usd: 1.75 }], other: 0.25 })
})

test('resumed where the engine restored more than was stored: the ledger shows, the stored total adds nothing', () => {
  const c = newCost()
  carry(c, { usd: 1.5, byModel: { 'opus-5.5': 1.25 } })
  // A side query after the last save: the engine's total is past the stored one.
  apply(c, usd(1.625))
  apply(c, usd(2), 'opus-5.5')
  expect(offset(c)).toBe(0)
  expect(costTotal(c)).toBe(2)
})

test('resumed where the engine starts from zero: the stored cost carries on under what this process spends', () => {
  const c = newCost()
  carry(c, { usd: 1.5, byModel: { 'opus-5.5': 1.25 } })
  apply(c, usd(0))
  apply(c, usd(0.5), 'opus-5.5')
  expect(offset(c)).toBe(1.5)
  expect(costFigure(c)).toEqual({ usd: 2, unknown: false, models: [{ tag: 'opus-5.5', usd: 1.75 }], other: 0.25 })
})

test('a stored total that comes in after the first response still counts all of it, set against the first reading', () => {
  const c = newCost()
  apply(c, usd(0))
  apply(c, usd(0.5), 'opus-5.5')
  carry(c, { usd: 1.5, byModel: { 'opus-5.5': 1.25 } })
  apply(c, usd(0.5))
  expect(costFigure(c)).toEqual({ usd: 2, unknown: false, models: [{ tag: 'opus-5.5', usd: 1.75 }], other: 0.25 })
})

test('a stored total shows as stored until the first reading, never less, and goes on from there', () => {
  const c = newCost()
  carry(c, { usd: 1.5, byModel: { 'opus-5.5': 1.25 } })
  expect(costTotal(c)).toBe(1.5)
  expect(costFigure(c)).toEqual({ usd: 1.5, unknown: false, models: [{ tag: 'opus-5.5', usd: 1.25 }], other: 0.25 })
  apply(c, usd(0))
  expect(costTotal(c)).toBe(1.5)
  apply(c, usd(0.25), 'opus-5.5')
  expect(costTotal(c)).toBe(1.75)
  // Read before the stored total came in, the ledger still counts: the larger of the two shows.
  const c2 = newCost()
  apply(c2, usd(2))
  carry(c2, { usd: 1.5, byModel: {} })
  expect(costTotal(c2)).toBe(2)
})

test('another session starts with no cost, no models and no offset', () => {
  const c = newCost()
  carry(c, { usd: 1.5, byModel: { 'opus-5.5': 1.25 } })
  apply(c, { usd: 0, hasUnknownPrice: true })
  resetCost(c)
  expect(c).toMatchObject({ raw: undefined, base: undefined, stored: undefined, unknown: false, absent: false, epoch: 1 })
  expect(offset(c)).toBe(0)
  expect(c.byModel.size).toBe(0)
  expect(costTotal(c)).toBeUndefined()
})

test('a pushed figure older than the last reading is passed over, so no model is credited twice', () => {
  const c = newCost()
  apply(c, usd(1))
  apply(c, usd(1.5), 'haiku-5.5')
  // Taken before the haiku reading, delivered after it.
  apply(c, usd(1), undefined, true)
  expect(c.raw).toBe(1.5)
  apply(c, usd(1.75), 'sonnet-5.5')
  expect(costFigure(c)).toEqual({
    usd: 1.75,
    unknown: false,
    models: [
      { tag: 'haiku-5.5', usd: 0.5 },
      { tag: 'sonnet-5.5', usd: 0.25 },
    ],
    other: 1,
  })
  // A pushed figure past the last reading is news, with no model of its own.
  apply(c, usd(2), undefined, true)
  expect(costFigure(c)?.other).toBe(1.25)
})

test('a read the host never answers holds up no reading of the session that follows', async () => {
  const c = newCost()
  const hung = later()
  void enqueue(c, hung.reading)
  const stuck = enqueue(c, Promise.resolve(usd(1)))
  await Promise.resolve()
  expect(c.raw).toBeUndefined()
  resetCost(c)
  expect(await enqueue(c, Promise.resolve(usd(0.25)))).toBe(true)
  expect(costTotal(c)).toBe(0.25)
  hung.answer(usd(5))
  expect(await stuck).toBe(false)
  expect(costTotal(c)).toBe(0.25)
})
