import { expect, test } from 'claude-code/testing'
import { contextEmptied, countsDown, limitsFigure, newLimits, noteLimits } from './session-limits.ts'

const NOW = Date.parse('2026-12-25T05:00:00Z')
const five = { kind: 'five_hour', percentUsed: 13.4, resetsAt: '2026-12-25T05:46:00Z' }
const week = { kind: 'seven_day', percentUsed: 10, resetsAt: '2026-12-30T05:00:00Z' }
const context = { tokens: 125_300, window: 500_000, percent: 25 }

const read = (u: Partial<Parameters<typeof noteLimits>[1]>) => {
  const l = newLimits()
  noteLimits(l, { context: { window: 500_000 }, rateLimits: [], ...u })
  return l
}

test('the context and both windows come out whole, the five-hour one first whatever order they came in', () => {
  expect(limitsFigure(read({ context, rateLimits: [week, five] }), NOW)).toEqual({
    context: { tokens: 125_300, window: 500_000, percent: 25 },
    windows: [
      { label: '5h', percent: 13, leftMs: 46 * 60_000 },
      { label: 'wk', percent: 10, leftMs: 5 * 24 * 3600_000 },
    ],
  })
})

test('with nothing known there is no figure', () => {
  expect(limitsFigure(newLimits(), NOW)).toBeUndefined()
  expect(limitsFigure(read({}), NOW)).toBeUndefined()
})

test('off a subscription the context stands alone; before a response the limits do', () => {
  expect(limitsFigure(read({ context }), NOW)?.windows).toEqual([])
  expect(limitsFigure(read({ rateLimits: [five] }), NOW)?.context).toBeUndefined()
})

test('the context is measured against the window the engine compacts at, else the model\'s own', () => {
  const l = read({ context: { tokens: 125_300, window: 1_000_000, percent: 13 } })
  expect(limitsFigure(l, NOW)?.context).toEqual({ tokens: 125_300, window: 1_000_000, percent: 13 })
  l.compactWindow = 500_000
  expect(limitsFigure(l, NOW)?.context).toEqual({ tokens: 125_300, window: 500_000, percent: 25 })
  l.compactWindow = 100_000
  expect(limitsFigure(l, NOW)?.context?.percent).toBe(125)
})

test('a window at or past its reset is left out, the other stays', () => {
  const l = read({ rateLimits: [five, week] })
  const labels = (at: number) => limitsFigure(l, at)?.windows.map(w => w.label)
  expect(labels(NOW + 46 * 60_000 - 1)).toEqual(['5h', 'wk'])
  expect(labels(NOW + 46 * 60_000)).toEqual(['wk'])
})

test('a window with no reset time, or one that does not parse, shows without it', () => {
  const l = read({ rateLimits: [{ kind: 'five_hour', percentUsed: 7 }, { ...week, resetsAt: 'soon' }] })
  expect(limitsFigure(l, NOW)?.windows).toEqual([{ label: '5h', percent: 7, leftMs: undefined }, { label: 'wk', percent: 10, leftMs: undefined }])
  expect(countsDown(l, NOW)).toBe(false)
})

test('a gateway\'s spend limit is no window of the row', () => {
  expect(limitsFigure(read({ rateLimits: [{ kind: 'spend_limit', percentUsed: 120 }] }), NOW)).toBeUndefined()
})

test('an emptied context goes, the account\'s limits stand', () => {
  const l = read({ context, rateLimits: [five] })
  contextEmptied(l)
  expect(limitsFigure(l, NOW)).toEqual({ context: undefined, windows: [{ label: '5h', percent: 13, leftMs: 46 * 60_000 }] })
})

test('a time counts down only while a window with one shows', () => {
  const l = read({ context, rateLimits: [five] })
  expect(countsDown(l, NOW)).toBe(true)
  expect(countsDown(l, NOW + 3600_000)).toBe(false)
  expect(countsDown(read({ context }), NOW)).toBe(false)
})
