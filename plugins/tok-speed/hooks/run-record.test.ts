import { expect, test } from 'claude-code/testing'
import { KEEP, parseRecord, recordKey, stale } from './run-record.ts'

test('a record is keyed by the session id', () => {
  expect(recordKey('5f1c0b2e-aaaa')).toBe('run:5f1c0b2e-aaaa')
})

test('a stored record reads back as written', () => {
  const record = { run: 4_332_000, in: 210_000, out: 13_000, cr: 1_200_000, cw: 90_000, at: 1_795_686_000_000 }
  expect(parseRecord(record)).toEqual(record)
})

test('a record with its cost reads back with it', () => {
  const record = { run: 1, in: 2, out: 3, cr: 4, cw: 5, cost: { usd: 4.21, byModel: { 'opus-5.5': 3.9, 'haiku-5.5': 0.25 } }, at: 6 }
  expect(parseRecord(record)).toEqual(record)
})

test('a cost of another shape is left out, and the rest of the record still reads', () => {
  for (const cost of [null, 4.21, { usd: -1, byModel: {} }, { usd: 1 }, { usd: 1, byModel: [] }, { usd: 1, byModel: { 'opus-5.5': '1' } }]) {
    expect(parseRecord({ run: 1, in: 2, out: 3, cr: 4, cw: 5, cost, at: 6 })).toEqual({ run: 1, in: 2, out: 3, cr: 4, cw: 5, at: 6 })
  }
})

test('a record written before the cache counts were kept apart reads with none', () => {
  expect(parseRecord({ run: 4_332_000, in: 1_500_000, out: 13_000, at: 1_795_686_000_000 })).toEqual({
    run: 4_332_000,
    in: 1_500_000,
    out: 13_000,
    cr: 0,
    cw: 0,
    at: 1_795_686_000_000,
  })
})

test('a value of another shape is no record', () => {
  for (const bad of [
    undefined,
    null,
    42,
    'run',
    [],
    { run: 1, in: 2, out: 3 },
    { run: -1, in: 2, out: 3, at: 4 },
    { run: '1', in: 2, out: 3, at: 4 },
    { run: Number.NaN, in: 2, out: 3, at: 4 },
    { run: Number.POSITIVE_INFINITY, in: 2, out: 3, at: 4 },
    { run: 1, in: 2, out: 3, cr: -1, cw: 0, at: 4 },
    { run: 1, in: 2, out: 3, cr: 0, cw: '5', at: 4 },
    { run: 1, in: 2, out: 3, cr: null, cw: 0, at: 4 },
  ]) {
    expect(parseRecord(bad)).toBeUndefined()
  }
})

const record = (at: number) => ({ run: 1, in: 1, out: 1, at })

test('at the limit nothing goes', () => {
  const records = Array.from({ length: KEEP }, (_, i) => [`run:${i}`, record(i)] as const)
  expect(stale(records)).toEqual([])
})

test('past the limit the records written longest ago go, whatever order the keys came in', () => {
  const records = [['run:c', record(30)], ['run:a', record(10)], ['run:d', record(40)], ['run:b', record(20)]] as const
  expect(stale(records, 2)).toEqual(['run:a', 'run:b'])
})

test('an unreadable record goes before any readable one', () => {
  const records = [['run:a', record(10)], ['run:bad', { run: 'x' }], ['run:b', record(20)]] as const
  expect(stale(records, 2)).toEqual(['run:bad'])
})
