import { expect, test } from 'claude-code/testing'
import { openPermit, turnEnded, turnStarted } from './agent-status.ts'
import { rowText } from './readout.ts'
import { start } from './run-clock.ts'
import { addTokens, ensure, MAIN, newState, readout, startOver } from './state.ts'

// A state with a main figure and one named subagent shown.
const shown = () => {
  const s = newState()
  s.mainTps = '75.0'
  Object.assign(ensure(s, 'a'), { label: 'scout-a', tps: 75 })
  s.running.add('a')
  return s
}

test('before the clock was read, neither row has a run figure', () => {
  const r = readout(shown())
  expect(rowText(r.main!)).toBe('tok/s: 75.0')
  expect(rowText(r.agents[0]!)).toBe('scout-a 75.0')
})

test('the main row runs the clock to the last time read; a subagent row counts from its own start', () => {
  const s = shown()
  start(s.clock, MAIN, 1_000)
  s.agents.get('a')!.startedAt = 31_000
  s.now = 79_000
  const r = readout(s)
  expect(rowText(r.main!)).toBe('tok/s: 75.0 · run: 1m18s')
  expect(rowText(r.agents[0]!)).toBe('scout-a 75.0 · 48s')
})

test('a subagent whose start was never timed shows its figure without a time', () => {
  const s = shown()
  s.now = 79_000
  expect(rowText(readout(s).agents[0]!)).toBe('scout-a 75.0')
})

test('a status with no main figure yet makes a main row of its own', () => {
  const s = newState()
  expect(readout(s).main).toBeUndefined()
  turnStarted(s.status)
  expect(rowText(readout(s).main!)).toBe('think')
  s.mainTps = '75.0'
  expect(rowText(readout(s).main!)).toBe('think · tok/s: 75.0')
})

test('agents n counts the subagent rows shown, through the same filter as the rows', () => {
  const s = shown()
  turnStarted(s.status)
  turnEnded(s.status, 'answer')
  // A second agent running with no figure yet, and a third not named: neither has a row.
  ensure(s, 'b').label = 'scout-b'
  s.running.add('b')
  Object.assign(ensure(s, 'c'), { tps: 75 })
  s.running.add('c')
  const r = readout(s)
  expect(r.agents.length).toBe(1)
  expect(rowText(r.main!)).toBe('agents 1 · tok/s: 75.0')
})

test('a new session drops the status with the figures', () => {
  const s = newState()
  turnStarted(s.status)
  openPermit(s.status, 'Bash')
  s.mainTps = '75.0'
  startOver(s, 5_000)
  expect(readout(s).main).toBeUndefined()
})

test('the totals show only beside a main figure, and a new session starts them from zero', () => {
  const s = newState()
  addTokens(s, { input: 1_000, cacheRead: 85_000, cacheWrite: 3_000, output: 300 })
  addTokens(s, { input: 100, cacheRead: 0, cacheWrite: 34_000, output: 16 })
  expect(readout(s).totals).toBeUndefined()
  s.mainTps = '75.0'
  expect(rowText(readout(s).totals!)).toBe('in: 1.1K · cache r: 85K · cache w: 37K · out: 316')
  startOver(s, 5_000)
  s.mainTps = '75.0'
  expect(rowText(readout(s).totals!)).toBe('in: 0 · cache r: 0 · cache w: 0 · out: 0')
})
