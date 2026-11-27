import { expect, test } from 'claude-code/testing'
import { agentRow, mainRow, plainText, rowText, type Span, statusRow } from './readout.ts'

const main = { tps: '82.4', tag: { model: 'opus-5.5', effort: 'xhigh' }, totalIn: 165_000, totalOut: 2_900, runMs: 4_332_000 }

const roles = (spans: Span[]) => spans.filter(s => s.role !== 'rest').map(s => [s.role, s.text])

test('the main row names the model and the effort as their own spans, and the run after them', () => {
  const row = mainRow(main)
  expect(rowText(row)).toBe('tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m · in: 165K · out: 2.9K')
  expect(roles(row)).toEqual([['model', 'opus-5.5'], ['effort', '(xhigh)']])
})

test('a request without effort has a model span and no effort span', () => {
  const row = mainRow({ ...main, tag: { model: 'haiku-5.5' } })
  expect(rowText(row)).toBe('tok/s: 82.4 [haiku-5.5] · run: 1h12m · in: 165K · out: 2.9K')
  expect(roles(row)).toEqual([['model', 'haiku-5.5']])
})

test('a figure without a tag shows no brackets', () => {
  expect(rowText(mainRow({ ...main, tag: undefined }))).toBe('tok/s: 82.4 · run: 1h12m · in: 165K · out: 2.9K')
})

test('without a run figure the main row has no run field', () => {
  expect(rowText(mainRow({ ...main, runMs: undefined }))).toBe('tok/s: 82.4 [opus-5.5(xhigh)] · in: 165K · out: 2.9K')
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
    'tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m · in: 165K · out: 2.9K │ scout-a [opus-5.5] 75.0 · 1m15s │ scout-b [haiku-5.5] ~61 (live) · 4m12s',
  )
  expect(plainText({ agents: [a, b] })).toBe('scout-a [opus-5.5] 75.0 · 1m15s │ scout-b [haiku-5.5] ~61 (live) · 4m12s')
  expect(plainText({ agents: [a] })).toBe('scout-a [opus-5.5] 75.0 · 1m15s')
  expect(plainText({ agents: [] })).toBeUndefined()
})

test('a status leads the main row as its own span, parted from the figures by ` · `', () => {
  const row = mainRow({ ...main, status: { word: 'permit Bash', family: 'person' } })
  expect(rowText(row)).toBe('permit Bash · tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m · in: 165K · out: 2.9K')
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
    'agents 1 · tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m · in: 165K · out: 2.9K │ scout-a [opus-5.5] 75.0 · 1m15s',
  )
  expect(plainText({ main: statusRow({ word: 'done', family: 'done' }), agents: [a] })).toBe('done │ scout-a [opus-5.5] 75.0 · 1m15s')
})
