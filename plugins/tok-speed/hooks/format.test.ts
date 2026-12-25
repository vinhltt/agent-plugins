import { expect, test } from 'claude-code/testing'
import { countdown, dur, effortLabel, modelName, modelTag, money, tokenCount } from './format.ts'

const cases: [id: string, tag: string][] = [
  ['claude-opus-5-5', 'opus-5.5'],
  ['claude-sonnet-4-5-20250929', 'sonnet-4.5'],
  ['claude-3-5-haiku-20241022', 'haiku-3.5'],
  ['claude-opus-4-1', 'opus-4.1'],
  ['claude-opus-4-20250514', 'opus-4'],
  ['claude-3-opus-20240229', 'opus-3'],
  ['claude-opus-5-5[1m]', 'opus-5.5'],
  ['claude-opus-4-1@20250805', 'opus-4.1'],
  ['us.anthropic.claude-opus-4-1-20250805-v1:0', 'opus-4.1'],
  ['anthropic.claude-3-5-sonnet-20240620-v2:0', 'sonnet-3.5'],
  ['global.anthropic.claude-sonnet-4-5-20250929-v1:0', 'sonnet-4.5'],
  ['arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-5-sonnet-20240620-v1:0', 'sonnet-3.5'],
  ['claude-3-7-sonnet-latest', 'sonnet-3.7'],
  ['opus', 'opus'],
  ['gpt-4o', 'gpt-4o'],
]

for (const [id, tag] of cases) {
  test(`modelTag('${id}') is '${tag}'`, () => {
    expect(modelTag(id)).toBe(tag)
  })
}

test('effortLabel keeps a level as named', () => {
  expect(effortLabel('high')).toBe('high')
  expect(effortLabel('xhigh')).toBe('xhigh')
})

test('effortLabel shortens a token budget', () => {
  expect(effortLabel(32000)).toBe('32K')
  expect(effortLabel(0)).toBe('0')
})

test('effortLabel has nothing for a request without effort', () => {
  expect(effortLabel(undefined)).toBeUndefined()
})

const durations: [ms: number, text: string][] = [
  [0, '0s'],
  [59_900, '59s'],
  [60_000, '1m00s'],
  [65_000, '1m05s'],
  [252_000, '4m12s'],
  [3_599_000, '59m59s'],
  [3_600_000, '1h00m'],
  [4_332_000, '1h12m'],
  [(26 * 3600 + 5 * 60) * 1000, '26h05m'],
  [-500, '0s'],
]

for (const [ms, text] of durations) {
  test(`dur(${ms}) is '${text}'`, () => {
    expect(dur(ms)).toBe(text)
  })
}

test('money reads as /cost prints it: four decimals up to half a dollar, two past it', () => {
  expect(money(0)).toBe('0.0000')
  expect(money(0.0001)).toBe('0.0001')
  expect(money(0.00004)).toBe('0.0000')
  expect(money(0.0068028)).toBe('0.0068')
  expect(money(0.5)).toBe('0.5000')
  expect(money(0.5001)).toBe('0.50')
  expect(money(4.214)).toBe('4.21')
})

test('tokenCount keeps one decimal, none where it is zero', () => {
  const counts: [n: number, text: string][] = [
    [0, '0'],
    [999, '999'],
    [1_000, '1k'],
    [125_300, '125.3k'],
    [500_000, '500k'],
    [999_949, '999.9k'],
    [999_950, '1M'],
    [1_000_000, '1M'],
    [1_250_000, '1.3M'],
  ]
  for (const [n, text] of counts) expect(tokenCount(n)).toBe(text)
})

test('countdown reads in minutes, hours and minutes, then days', () => {
  const MIN = 60_000
  const times: [ms: number, text: string][] = [
    [1, '<1m'],
    [MIN - 1, '<1m'],
    [MIN, '1m'],
    [46 * MIN + 59_000, '46m'],
    [60 * MIN, '1h'],
    [90 * MIN, '1h30m'],
    [24 * 60 * MIN - 1, '23h59m'],
    [24 * 60 * MIN, '1d'],
    [5.9 * 24 * 60 * MIN, '5d'],
  ]
  for (const [ms, text] of times) expect(countdown(ms)).toBe(text)
})

test('modelName writes a tag out as a name, and leaves one of another shape', () => {
  const names: [tag: string, name: string][] = [
    ['opus-5.5', 'Opus 5.5'],
    ['opus-4', 'Opus 4'],
    ['opus', 'Opus'],
    ['gpt-4o', 'gpt-4o'],
    ['', ''],
  ]
  for (const [tag, name] of names) expect(modelName(tag)).toBe(name)
})
