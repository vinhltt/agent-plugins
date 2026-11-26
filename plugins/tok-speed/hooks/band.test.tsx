import type { ElementTable, On, RenderNode } from 'claude-code'
import { type Engine, expect, test } from 'claude-code/testing'
import { AGENT_INDENT, bandTree, EFFORT_COLOR, MODEL_COLOR, PREFIX, REST_COLOR } from './band.tsx'
import { agentRow, mainRow, type Readout } from './readout.ts'

const props = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 80,
  scroll: { offset: 0, bodyRows: 9 },
  view: {},
}

const main = mainRow({ tps: '82.4', tag: { model: 'opus-5.5', effort: 'xhigh' }, totalIn: 165_000, totalOut: 2_900, runMs: 4_332_000 })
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
    `${PREFIX}tok/s: 82.4 [opus-5.5(xhigh)] · run: 1h12m · in: 165K · out: 2.9K`,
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
