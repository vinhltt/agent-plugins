import { expect, test } from 'claude-code/testing'
import { isBusy, newRunClock, pause, rebase, resume, runMs, start, stop } from './run-clock.ts'

test('parallel loops count once and a background agent keeps the clock running', () => {
  const c = newRunClock()
  start(c, 'main', 0)
  start(c, 'a', 2_000)
  stop(c, 'main', 5_000)
  expect(runMs(c, 9_000)).toBe(9_000)
  stop(c, 'a', 15_000)
  expect(runMs(c, 99_000)).toBe(15_000)
  expect(isBusy(c)).toBe(false)
})

test('a question wait is not counted, unless another loop is busy', () => {
  const c = newRunClock()
  start(c, 'main', 0)
  const held = pause(c, 'main', 1_000)
  resume(c, held, 3_601_000)
  expect(runMs(c, 3_602_000)).toBe(2_000)
  const again = pause(c, 'main', 3_602_000)
  start(c, 'a', 3_602_000)
  stop(c, 'a', 3_607_000)
  resume(c, again, 9_000_000)
  stop(c, 'main', 9_000_000)
  expect(runMs(c, 9_000_000)).toBe(7_000)
})

test('two questions open at once: the clock runs on after the last answer', () => {
  const c = newRunClock()
  start(c, 'main', 0)
  const one = pause(c, 'main', 1_000)
  const two = pause(c, 'main', 1_000)
  resume(c, one, 5_000)
  expect(isBusy(c)).toBe(false)
  resume(c, two, 8_000)
  stop(c, 'main', 9_000)
  expect(runMs(c, 9_000)).toBe(2_000)
})

test('an answer after the turn ended changes nothing, not even for the loop next turn', () => {
  const c = newRunClock()
  start(c, 'main', 0)
  const held = pause(c, 'main', 1_000)
  stop(c, 'main', 2_000)
  start(c, 'main', 10_000)
  resume(c, held, 11_000)
  const own = pause(c, 'main', 12_000)
  expect(isBusy(c)).toBe(false)
  resume(c, own, 20_000)
  stop(c, 'main', 21_000)
  expect(runMs(c, 99_000)).toBe(4_000)
})

test('a loop woken hours later counts only its turns; stop twice is harmless', () => {
  const c = newRunClock()
  start(c, 'a', 0)
  stop(c, 'a', 1_000)
  stop(c, 'a', 5_000)
  start(c, 'a', 43_200_000)
  stop(c, 'a', 43_203_000)
  expect(runMs(c, 99_000_000)).toBe(4_000)
})

test('a new session starts at zero and keeps counting what still runs', () => {
  const c = newRunClock()
  start(c, 'main', 0)
  start(c, 'a', 0)
  stop(c, 'main', 5_000)
  expect(runMs(c, 6_000)).toBe(6_000)
  rebase(c, 6_000)
  stop(c, 'a', 10_000)
  expect(runMs(c, 99_000)).toBe(4_000)
})

test('a clock that steps back never takes time away', () => {
  const c = newRunClock()
  start(c, 'main', 10_000)
  stop(c, 'main', 4_000)
  expect(runMs(c, 99_000)).toBe(0)
  start(c, 'main', 20_000)
  expect(runMs(c, 15_000)).toBe(0)
})
