import type { ElementTable, On, RenderNode } from 'claude-code'
import { type Engine, expect, test } from 'claude-code/testing'
import { type Family, SLOT } from './agent-status.ts'
import { AGENT_INDENT, bandTree, EFFORT_COLOR, MODEL_COLOR, PREFIX, REST_COLOR, STATUS_COLOR, TOTAL_LABEL } from './band.tsx'
import { agentRow, limitsRow, mainRow, type Readout, statusRow, totalsRow } from './readout.ts'

const props = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 80,
  scroll: { offset: 0, bodyRows: 9 },
  view: {},
}

const main = mainRow({ tps: '82.4', tag: { model: 'opus-5.5', effort: 'xhigh' }, runMs: 4_332_000 })
const scout = agentRow({ label: 'scout-auth', tps: 107.8, tpsTag: { model: 'haiku-5.5', effort: 'low' }, runMs: 48_000 })
const review = agentRow({ label: 'review-pr', live: 61, liveTag: { model: 'sonnet-5.5' }, runMs: 5_000 })

// Draws the tree the way tok-speed's hook does, from a test hook at the bottom of the band's chain.
const draw = (
  $: Engine,
  on: On,
  r: Readout,
  below?: (el: Pick<ElementTable, 'Box' | 'Text'>) => RenderNode,
) => {
  on('ui.render', { component: 'AbovePrompt' }, ($$, e) => {
    const el = $$.ui.resolve(e)
    return bandTree(el, r, below?.(el))
  })
  return $.ui.mount({ plugin: 'tok-speed', surface: 'terminal', component: 'AbovePrompt', props })
}

// The band's rows: the Texts that are cut at the edge.
const rowsOf = async (ui: Awaited<ReturnType<typeof draw>>) =>
  (await ui.findAll({ type: 'Text' })).filter(t => t.props.wrap === 'truncate-end')

test('the model and the effort have colors of their own, the rest of the row another', async ($, on) => {
  const ui = await draw($, on, { main, agents: [] })

  const [row] = await rowsOf(ui)
  expect(row?.props.color).toBe(REST_COLOR)
  expect((await ui.find({ type: 'Text', text: /^opus-5\.5$/ }))?.props.color).toBe(MODEL_COLOR)
  expect((await ui.find({ type: 'Text', text: /^\(xhigh\)$/ }))?.props.color).toBe(EFFORT_COLOR)
})

test('the main row comes first with the prefix, then one indented row per subagent', async ($, on) => {
  const ui = await draw($, on, { main, agents: [scout, review] })

  expect((await rowsOf(ui)).map(r => r.text)).toEqual([
    `${PREFIX}tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m`,
    `${AGENT_INDENT}scout-auth [haiku-5.5(low)] 107.8 · 48s`,
    `${AGENT_INDENT}review-pr [sonnet-5.5] ~61 (live) · 5s`,
  ])
  expect((await ui.find({ type: 'Text', text: /^\(low\)$/ }))?.props.color).toBe(EFFORT_COLOR)
  expect((await ui.find({ type: 'Text', text: /^sonnet-5\.5$/ }))?.props.color).toBe(MODEL_COLOR)
})

test('with no main figure yet, the first subagent row takes the prefix', async ($, on) => {
  const ui = await draw($, on, { agents: [scout] })

  expect((await rowsOf(ui)).map(r => r.text)).toEqual([`${PREFIX}scout-auth [haiku-5.5(low)] 107.8 · 48s`])
})

test('what a hook beneath drew stays, after the rows', async ($, on) => {
  const ui = await draw($, on, { main, agents: [scout] }, ({ Text }) => <Text>offer</Text>)

  const drawn = (await ui.drawn()) as { children: unknown[] }
  expect(drawn.children.length).toBe(3)
  expect(drawn.children.at(-1)).toEqual({ type: 'Text', children: ['offer'] })
})

const figure = { tps: '82.4', tag: { model: 'opus-5.5', effort: 'xhigh' }, runMs: 4_332_000 }
const withStatus = (word: string, family: Family) => mainRow({ ...figure, status: { word, family } })

test('a status takes the prefix\'s place, padded to a fixed slot so the figures never move', async ($, on) => {
  const ui = await draw($, on, { main: withStatus('ask', 'person'), agents: [scout] })

  const texts = (await rowsOf(ui)).map(r => r.text)
  expect(texts).toEqual([
    `ask${' '.repeat(SLOT - 3)} · tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m`,
    `${AGENT_INDENT}scout-auth [haiku-5.5(low)] 107.8 · 48s`,
  ])
  expect(texts[0]?.indexOf(' · tok/s')).toBe(SLOT)
})

// One hook drawing whichever readout the test sets, mounted again for each.
const drawEach = (on: On) => {
  const at = { r: { agents: [] } as Readout }
  on('ui.render', { component: 'AbovePrompt' }, ($$, e) => bandTree($$.ui.resolve(e), at.r))
  return async ($: Engine, r: Readout) => {
    at.r = r
    return $.ui.mount({ plugin: 'tok-speed', surface: 'terminal', component: 'AbovePrompt', props })
  }
}

test('every status word, short or a full slot, puts tok/s at the same column', async ($, on) => {
  const mount = drawEach(on)
  for (const word of ['done', 'permit Bash', 'a_very_long…']) {
    const [row] = await rowsOf(await mount($, { main: withStatus(word, 'working'), agents: [] }))
    expect(row?.text.indexOf('tok/s')).toBe(SLOT + 3)
  }
})

test('each family has its theme key; only what needs the person is drawn inverse', async ($, on) => {
  const families: Family[] = ['person', 'working', 'delegated', 'done', 'error', 'stopped']
  expect(families.map(f => STATUS_COLOR[f])).toEqual(['permission', 'claude', 'merged', 'success', 'error', 'inactive'])
  const mount = drawEach(on)
  for (const family of families) {
    const word = `w-${family}`
    const ui = await mount($, { main: withStatus(word, family), agents: [] })
    const span = await ui.find({ type: 'Text', text: new RegExp(`^${word}$`) })
    expect(span?.props.color).toBe(STATUS_COLOR[family])
    expect(span?.props.inverse).toBe(family === 'person' ? true : undefined)
  }
})

test('the inverse covers the word alone, not the padding or the separator', async ($, on) => {
  const ui = await draw($, on, { main: withStatus('plan', 'person'), agents: [] })
  const inverse = (await ui.findAll({ type: 'Text' })).filter(t => t.props.inverse)
  expect(inverse.map(t => t.text)).toEqual(['plan'])
})

test('a status with no figure yet is the whole main row, without the prefix', async ($, on) => {
  const ui = await draw($, on, { main: statusRow({ word: 'think', family: 'working' }), agents: [scout] })

  const [first] = await rowsOf(ui)
  expect(first?.text.trimEnd()).toBe('think')
  expect(first?.text.startsWith(PREFIX)).toBe(false)
})

test('a main row with no status keeps the prefix', async ($, on) => {
  const ui = await draw($, on, { main, agents: [] })

  const [first] = await rowsOf(ui)
  expect(first?.text).toBe(`${PREFIX}tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m`)
})

const totals = totalsRow({ tokens: { input: 210_000, cacheRead: 1_200_000, cacheWrite: 90_000, output: 13_000 } })

test('the totals stand under the main row, unindented, their label padded to the status slot; the subagents after', async ($, on) => {
  const ui = await draw($, on, { main: withStatus('think', 'working'), totals, agents: [scout] })

  const texts = (await rowsOf(ui)).map(r => r.text)
  expect(texts).toEqual([
    `think${' '.repeat(SLOT - 5)} · tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m`,
    `${TOTAL_LABEL}${' '.repeat(SLOT - TOTAL_LABEL.length)} · in: 210K · cache r: 1.2M · cache w: 90K · out: 13K`,
    `${AGENT_INDENT}scout-auth [haiku-5.5(low)] 107.8 · 48s`,
  ])
  // The totals' fields start where main's do after its status.
  expect(texts[1]?.indexOf('in:')).toBe(texts[0]?.indexOf('tok/s'))
})

test('the limits stand between the main row and the totals, unindented, each part in the color of its level', async ($, on) => {
  const limits = limitsRow(
    {
      context: { tokens: 125_300, window: 500_000, percent: 25 },
      windows: [{ label: '5h', percent: 80, leftMs: 46 * 60_000 }, { label: 'wk', percent: 81, leftMs: 5 * 24 * 3600_000 }],
    },
    { model: 'opus-5.5', effort: 'high' },
  )
  const ui = await draw($, on, { main: withStatus('think', 'working'), limits, totals, agents: [scout] })

  const rows = await rowsOf(ui)
  expect(rows.length).toBe(4)
  expect(rows[1]?.text).toBe('Opus 5.5(high) 125.3k/500k tokens (25%)  ⌛ 5h 80% (46m)  wk 81% (5d)')
  expect(rows[2]?.text.startsWith(TOTAL_LABEL)).toBe(true)
  const colorOf = async (text: RegExp) => (await ui.find({ type: 'Text', text }))?.props.color
  expect(await colorOf(/^Opus 5\.5$/)).toBe(MODEL_COLOR)
  expect(await colorOf(/^\(high\)$/)).toBe(EFFORT_COLOR)
  expect(await colorOf(/^125\.3k\/500k tokens \(25%\)$/)).toBe('success')
  expect(await colorOf(/^5h 80% \(46m\)$/)).toBe('warning')
  expect(await colorOf(/^wk 81% \(5d\)$/)).toBe('error')
})

test('the totals\' model names have the model color, the cost the rest\'s', async ($, on) => {
  const withCost = totalsRow({
    tokens: { input: 210_000, cacheRead: 1_200_000, cacheWrite: 90_000, output: 13_000 },
    cost: { usd: 4.21, unknown: false, models: [{ tag: 'haiku-5.5', usd: 0.25 }], other: 3.96 },
  })
  const ui = await draw($, on, { main, totals: withCost, agents: [] })

  const [, row] = await rowsOf(ui)
  expect(row?.text).toBe(`${TOTAL_LABEL}${' '.repeat(SLOT - TOTAL_LABEL.length)} · in: 210K · cache r: 1.2M · cache w: 90K · out: 13K · ~$4.21 (haiku-5.5 ~$0.2500 · other ~$3.96)`)
  expect(row?.props.color).toBe(REST_COLOR)
  expect((await ui.find({ type: 'Text', text: /^haiku-5\.5$/ }))?.props.color).toBe(MODEL_COLOR)
})
