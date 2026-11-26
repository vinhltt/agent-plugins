import { expect, test } from 'claude-code/testing'
import { rowText } from './readout.ts'
import { start } from './run-clock.ts'
import { ensure, MAIN, newState, readout } from './state.ts'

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
  expect(rowText(r.main!)).toBe('tok/s: 75.0 · in: 0 · out: 0')
  expect(rowText(r.agents[0]!)).toBe('scout-a 75.0')
})

test('the main row runs the clock to the last time read; a subagent row counts from its own start', () => {
  const s = shown()
  start(s.clock, MAIN, 1_000)
  s.agents.get('a')!.startedAt = 31_000
  s.now = 79_000
  const r = readout(s)
  expect(rowText(r.main!)).toBe('tok/s: 75.0 · run: 1m18s · in: 0 · out: 0')
  expect(rowText(r.agents[0]!)).toBe('scout-a 75.0 · 48s')
})

test('a subagent whose start was never timed shows its figure without a time', () => {
  const s = shown()
  s.now = 79_000
  expect(rowText(readout(s).agents[0]!)).toBe('scout-a 75.0')
})
