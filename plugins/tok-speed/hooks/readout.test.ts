import { expect, test } from 'claude-code/testing'
import { agentRow, levelOf, limitsRow, mainRow, plainText, rowText, type Span, statusRow, totalsRow } from './readout.ts'

const main = { tps: '82.4', tag: { model: 'opus-5.5', effort: 'xhigh' }, runMs: 4_332_000 }
const tokens = { input: 165_000, cacheRead: 1_200_000, cacheWrite: 90_000, output: 2_900 }

const roles = (spans: Span[]) => spans.filter(s => s.role !== 'rest').map(s => [s.role, s.text])

test('the main row names the model and the effort as their own spans, and the run after them', () => {
  const row = mainRow(main)
  expect(rowText(row)).toBe('tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m')
  expect(roles(row)).toEqual([['model', 'opus-5.5'], ['effort', '(xhigh)']])
})

test('a request without effort has a model span and no effort span', () => {
  const row = mainRow({ ...main, tag: { model: 'haiku-5.5' } })
  expect(rowText(row)).toBe('tok/s: 82.4 [haiku-5.5] · run: 1h12m')
  expect(roles(row)).toEqual([['model', 'haiku-5.5']])
})

test('a figure without a tag shows no brackets', () => {
  expect(rowText(mainRow({ ...main, tag: undefined }))).toBe('tok/s: 82.4 · run: 1h12m')
})

test('without a run figure the main row has no run field', () => {
  expect(rowText(mainRow({ ...main, runMs: undefined }))).toBe('tok/s: 82.4 [opus-5.5(xhigh)]')
})

test('a subagent row shows its live estimate while one stands, else its exact figure, then how long it ran', () => {
  const exact = { label: 'scout-auth', tps: 107.8, tpsTag: { model: 'opus-5.5', effort: 'xhigh' }, runMs: 48_000 }
  expect(rowText(agentRow(exact))).toBe('scout-auth [opus-5.5(xhigh)] 107.8 · 48s')
  const live = { ...exact, live: 95.4, liveTag: { model: 'haiku-5.5', effort: 'low' } }
  expect(rowText(agentRow(live))).toBe('scout-auth [haiku-5.5(low)] ~95 (live) · 48s')
  expect(roles(agentRow(live))).toEqual([['model', 'haiku-5.5'], ['effort', '(low)']])
  expect(rowText(agentRow({ ...exact, runMs: undefined }))).toBe('scout-auth [opus-5.5(xhigh)] 107.8')
})

test('the plain line parts the main readout and each subagent by │, and stands a lone one alone', () => {
  const a = agentRow({ label: 'scout-a', tps: 75, tpsTag: { model: 'opus-5.5' }, runMs: 75_000 })
  const b = agentRow({ label: 'scout-b', live: 61, liveTag: { model: 'haiku-5.5' }, runMs: 252_000 })
  expect(plainText({ main: mainRow(main), agents: [a, b] })).toBe(
    'tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m │ scout-a [opus-5.5] 75.0 · 1m15s │ scout-b [haiku-5.5] ~61 (live) · 4m12s',
  )
  expect(plainText({ agents: [a, b] })).toBe('scout-a [opus-5.5] 75.0 · 1m15s │ scout-b [haiku-5.5] ~61 (live) · 4m12s')
  expect(plainText({ agents: [a] })).toBe('scout-a [opus-5.5] 75.0 · 1m15s')
  expect(plainText({ agents: [] })).toBeUndefined()
})

test('a status leads the main row as its own span, parted from the figures by ` · `', () => {
  const row = mainRow({ ...main, status: { word: 'permit Bash', family: 'person' } })
  expect(rowText(row)).toBe('permit Bash · tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m')
  expect(row[0]).toEqual({ text: 'permit Bash', role: 'status', family: 'person' })
  expect(row[1]).toEqual({ text: ' · ', role: 'rest' })
})

test('a status with no figure yet is a row of its own, with no separator', () => {
  const row = statusRow({ word: 'think', family: 'working' })
  expect(row).toEqual([{ text: 'think', role: 'status', family: 'working' }])
  expect(plainText({ main: row, agents: [] })).toBe('think')
})

test('the plain line has the status at the head and no padding', () => {
  const a = agentRow({ label: 'scout-a', tps: 75, tpsTag: { model: 'opus-5.5' }, runMs: 75_000 })
  expect(plainText({ main: mainRow({ ...main, status: { word: 'agents 1', family: 'delegated' } }), agents: [a] })).toBe(
    'agents 1 · tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m │ scout-a [opus-5.5] 75.0 · 1m15s',
  )
  expect(plainText({ main: statusRow({ word: 'done', family: 'done' }), agents: [a] })).toBe('done │ scout-a [opus-5.5] 75.0 · 1m15s')
})

test('the totals row names each kind of token, as the API counts them', () => {
  expect(rowText(totalsRow({ tokens }))).toBe('in: 165K · cache r: 1.2M · cache w: 90K · out: 2.9K')
})

test('the plain line joins the totals to the main readout by ` · `, without a label, ahead of the subagents', () => {
  const a = agentRow({ label: 'scout-a', tps: 75, tpsTag: { model: 'opus-5.5' }, runMs: 75_000 })
  const row = mainRow({ ...main, status: { word: 'think', family: 'working' } })
  expect(plainText({ main: row, totals: totalsRow({ tokens }), agents: [a] })).toBe(
    'think · tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m · in: 165K · cache r: 1.2M · cache w: 90K · out: 2.9K │ scout-a [opus-5.5] 75.0 · 1m15s',
  )
})

const cost = { usd: 4.21, unknown: false, models: [{ tag: 'opus-5.5', usd: 3.9 }, { tag: 'haiku-5.5', usd: 0.25 }], other: 0.06 }

test('the cost follows the tokens, then each model\'s part, largest first, and other last', () => {
  const row = totalsRow({ tokens, cost })
  expect(rowText(row)).toBe(
    'in: 165K · cache r: 1.2M · cache w: 90K · out: 2.9K · ~$4.21 (opus-5.5 ~$3.90 · haiku-5.5 ~$0.2500 · other ~$0.0600)',
  )
  // The model names are drawn as models; `other` is no model.
  expect(roles(row)).toEqual([['model', 'opus-5.5'], ['model', 'haiku-5.5']])
})

test('a part that shows as zero is left out, and with none left there are no brackets', () => {
  const tiny = { ...cost, usd: 0.0001, models: [{ tag: 'opus-5.5', usd: 0.0001 }, { tag: 'haiku-5.5', usd: 0.00004 }], other: 0 }
  expect(rowText(totalsRow({ tokens, cost: tiny }))).toBe('in: 165K · cache r: 1.2M · cache w: 90K · out: 2.9K · ~$0.0001 (opus-5.5 ~$0.0001)')
  const none = { ...cost, usd: 0, models: [], other: 0 }
  expect(rowText(totalsRow({ tokens, cost: none }))).toBe('in: 165K · cache r: 1.2M · cache w: 90K · out: 2.9K · ~$0.0000')
})

test('a total with a model of no known price is marked, and a single model still shows its part', () => {
  const one = { usd: 0.5, unknown: true, models: [{ tag: 'opus-5.5', usd: 0.5 }], other: 0 }
  expect(rowText(totalsRow({ tokens, cost: one }))).toBe('in: 165K · cache r: 1.2M · cache w: 90K · out: 2.9K · ~$0.5000? (opus-5.5 ~$0.5000)')
})

test('with no cost known the totals are the tokens alone', () => {
  expect(rowText(totalsRow({ tokens, cost: undefined }))).toBe('in: 165K · cache r: 1.2M · cache w: 90K · out: 2.9K')
})

test('the plain line carries the cost with the totals, ahead of the subagents', () => {
  const a = agentRow({ label: 'scout-auth', tps: 61.2, tpsTag: { model: 'haiku-5.5' }, runMs: 125_000 })
  const row = mainRow({ tps: '84.9', tag: { model: 'opus-5.5', effort: 'high' }, runMs: 4_332_000, status: { word: 'think', family: 'working' } })
  const totals = totalsRow({ tokens: { input: 210_000, cacheRead: 1_200_000, cacheWrite: 90_000, output: 13_000 }, cost })
  expect(plainText({ main: row, totals, agents: [a] })).toBe(
    'think · tok/s: 84.9 [opus-5.5(high)] · run: 1h12m · in: 210K · cache r: 1.2M · cache w: 90K · out: 13K · ~$4.21 (opus-5.5 ~$3.90 · haiku-5.5 ~$0.2500 · other ~$0.0600) │ scout-auth [haiku-5.5] 61.2 · 2m05s',
  )
})

const context = { tokens: 125_300, window: 500_000, percent: 25 }
const windows = [
  { label: '5h', percent: 13, leftMs: 46 * 60_000 },
  { label: 'wk', percent: 10, leftMs: 5 * 24 * 3600_000 },
]

test('the limits row names the model and effort, the context used, then each window used and the time to its reset', () => {
  const row = limitsRow({ context, windows }, { model: 'opus-5.5', effort: 'high' })
  expect(rowText(row)).toBe('Opus 5.5(high) 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d)')
  expect(roles(row)).toEqual([
    ['model', 'Opus 5.5'],
    ['effort', '(high)'],
    ['limit', '125.3k/500k tokens (25%)'],
    ['limit', '5h 13% (46m)'],
    ['limit', 'wk 10% (5d)'],
  ])
})

test('the limits row leaves out what is not known, with no separator astray', () => {
  const tag = { model: 'opus-5.5', effort: 'high' }
  expect(rowText(limitsRow({ context, windows: [] }, tag))).toBe('Opus 5.5(high) 125.3k/500k tokens (25%)')
  expect(rowText(limitsRow({ windows }, tag))).toBe('Opus 5.5(high)  ⌛ 5h 13% (46m)  wk 10% (5d)')
  expect(rowText(limitsRow({ windows: [windows[1]!] }))).toBe('⌛ wk 10% (5d)')
  expect(rowText(limitsRow({ context, windows: [] }))).toBe('125.3k/500k tokens (25%)')
  expect(rowText(limitsRow({ windows: [{ label: '5h', percent: 7 }] }, { model: 'opus-5.5' }))).toBe('Opus 5.5  ⌛ 5h 7%')
})

test('a level is low up to 50%, mid up to 80%, high past it, each part of the row by its own', () => {
  expect([0, 50, 51, 80, 81, 100, 120].map(levelOf)).toEqual(['low', 'low', 'mid', 'mid', 'high', 'high', 'high'])
  const row = limitsRow({ context: { ...context, percent: 81 }, windows: [{ label: '5h', percent: 51 }, { label: 'wk', percent: 50 }] })
  expect(row.flatMap(s => (s.role === 'limit' ? [s.level] : []))).toEqual(['high', 'mid', 'low'])
})

test('the plain line has the limits between the main readout and the totals', () => {
  const limits = limitsRow({ context, windows }, { model: 'opus-5.5', effort: 'xhigh' })
  expect(plainText({ main: mainRow(main), limits, totals: totalsRow({ tokens }), agents: [] })).toBe(
    'tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m · Opus 5.5(xhigh) 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d) · in: 165K · cache r: 1.2M · cache w: 90K · out: 2.9K',
  )
})
