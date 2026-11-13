import { expect, test } from 'claude-code/testing'
import { agentRow, mainRow, plainText, rowText, type Span } from './readout.ts'

const main = { tps: '82.4', tag: { model: 'opus-5.5', effort: 'xhigh' }, totalIn: 165_000, totalOut: 2_900 }

const roles = (spans: Span[]) => spans.filter(s => s.role !== 'rest').map(s => [s.role, s.text])

test('the main row names the model and the effort as their own spans', () => {
  const row = mainRow(main)
  expect(rowText(row)).toBe('tok/s: 82.4 [opus-5.5(xhigh)] · in: 165K · out: 2.9K')
  expect(roles(row)).toEqual([['model', 'opus-5.5'], ['effort', '(xhigh)']])
})

test('a request without effort has a model span and no effort span', () => {
  const row = mainRow({ ...main, tag: { model: 'haiku-5.5' } })
  expect(rowText(row)).toBe('tok/s: 82.4 [haiku-5.5] · in: 165K · out: 2.9K')
  expect(roles(row)).toEqual([['model', 'haiku-5.5']])
})

test('a figure without a tag shows no brackets', () => {
  expect(rowText(mainRow({ ...main, tag: undefined }))).toBe('tok/s: 82.4 · in: 165K · out: 2.9K')
})

test('a subagent row shows its live estimate while one stands, else its exact figure', () => {
  const exact = { label: 'scout-auth', tps: 107.8, tpsTag: { model: 'opus-5.5', effort: 'xhigh' } }
  expect(rowText(agentRow(exact))).toBe('scout-auth [opus-5.5(xhigh)] 107.8')
  const live = { ...exact, live: 95.4, liveTag: { model: 'haiku-5.5', effort: 'low' } }
  expect(rowText(agentRow(live))).toBe('scout-auth [haiku-5.5(low)] ~95 (live)')
  expect(roles(agentRow(live))).toEqual([['model', 'haiku-5.5'], ['effort', '(low)']])
})

test('the plain line puts the subagents after the main readout, and stands a lone one alone', () => {
  const a = agentRow({ label: 'scout-a', tps: 75, tpsTag: { model: 'opus-5.5' } })
  const b = agentRow({ label: 'scout-b', live: 61, liveTag: { model: 'haiku-5.5' } })
  expect(plainText({ main: mainRow(main), agents: [a, b] })).toBe(
    'tok/s: 82.4 [opus-5.5(xhigh)] · in: 165K · out: 2.9K │ scout-a [opus-5.5] 75.0 · scout-b [haiku-5.5] ~61 (live)',
  )
  expect(plainText({ agents: [a] })).toBe('scout-a [opus-5.5] 75.0')
  expect(plainText({ agents: [] })).toBeUndefined()
})
