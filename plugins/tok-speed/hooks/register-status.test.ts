// The status through the real hooks: what each event shows on the main row, how each wait on the
// person closes (and the fallback that closes it when its own event never comes), and that the
// classic hooks only look.
import { expect, test } from 'claude-code/testing'
import { agent, ask, bandRows, beneath, done, end, figures, head, main, mountBand, request, rig, slot, sub } from './run-test-rig.ts'

type Lines = { statuses: (string | undefined)[] }
// The status the status line shows now.
const shown = (t: Lines) => head(t.statuses.at(-1))

// A tool call's classic fields, as the events carry them; the input is never read.
const call = { tool_name: 'Bash', tool_input: { command: 'sleep 20' }, tool_use_id: 'toolu_0' }
const post = { ...call, tool_response: '' }
const failure = { ...call, error: 'interrupted' }
const denial = { ...call, reason: 'refused' }
const form = { mcp_server_name: 'lab', message: 'pick one', mode: 'form' }
const formResult = { mcp_server_name: 'lab', action: 'accept', content: { color: 'red' } }
const MESSAGES = [{ role: 'user', text: 'hi', toolUses: [] }]

const asAgent = <E extends object>(e: E, id: string) => ({ ...e, agent_id: id })

test('main thinks, then shows the first tool its response called, then how its turn ended', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  t.steps.push({ tools: ['mcp__lab__pick_color', 'Bash'] })
  await request($)
  expect(t.statuses.map(head)).toEqual(['think', 'pick_color'])
  await request($)
  expect(shown(t)).toBe('think')
  await $.turn.complete(done())
  expect(shown(t)).toBe('done')
  // The fields after the status are the readout as before.
  expect(figures(t.statuses.at(-1))).toBe('tok/s: 0.0 [opus-5.5] · run: 0s · in: 2.0K · cache r: 0 · cache w: 0 · out: 600')
})

test('a turn that ends in an error or a refusal shows error, Esc shows stopped, and the next turn thinks at once', async ($, on) => {
  const t = rig(on)
  const ends = [] as (string | undefined)[]
  for (const extra of [{ reason: 'error' }, { reason: 'refusal' }, { reason: 'aborted', isAborted: true }, {}] as const) {
    await $.turn.start(main())
    await request($)
    await $.turn.complete(done(undefined, extra))
    ends.push(shown(t))
  }
  expect(ends).toEqual(['error', 'error', 'stopped', 'done'])

  await $.turn.start(main())
  expect(shown(t)).toBe('think')
})

test('a question or a plan of any loop shows on the main row while it waits, and goes with the call', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  t.answers.push({ ms: 5_000 })
  const question = ask($, 'AskUserQuestion')
  await t.clock.settle()
  expect(shown(t)).toBe('ask')
  await t.clock.advance(5_000)
  expect(await question).toBe('answered')
  expect(shown(t)).toBe('think')

  // A subagent's plan, dismissed: shown all the same, and gone once the call fails.
  await $.turn.start(sub('a'))
  await request($, 'a')
  t.answers.push({ ms: 5_000, fail: true })
  const plan = $.tool.call({ tool: 'ExitPlanMode', agentId: 'a' } as never).then(() => 'answered', () => 'failed')
  await t.clock.settle()
  expect(shown(t)).toBe('plan')
  await t.clock.advance(5_000)
  expect(await plan).toBe('failed')
  expect(shown(t)).toBe('think')
})

test('a /clear while a question waits drops it, and its late answer brings nothing back', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  t.answers.push({ ms: 5_000 })
  const question = ask($, 'AskUserQuestion')
  await t.clock.settle()
  expect(shown(t)).toBe('ask')
  await $.session.end(end('clear'))
  expect(t.statuses.at(-1)).toBeUndefined()
  await t.clock.advance(5_000)
  await question
  expect(t.statuses.at(-1)).toBeUndefined()
})

test('a permission dialog shows with its tool until the tool ends', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  t.steps.push({ tools: ['Bash'] })
  await request($)
  expect(shown(t)).toBe('Bash')
  await $.classic.PermissionRequest(call as never)
  expect(shown(t)).toBe('permit Bash')
  await $.classic.PostToolUse(post as never)
  expect(shown(t)).toBe('Bash')
})

test('a permission closes when its tool fails, is refused, or main sends its next request', async ($, on) => {
  const t = rig(on)
  const closed = [] as (string | undefined)[]

  await $.turn.start(main())
  t.steps.push({ tools: ['Bash'] }, { tools: ['Bash'] }, { tools: ['Bash'] })
  for (const close of [() => $.classic.PostToolUseFailure(failure as never), () => $.classic.PermissionDenied(denial as never), () => request($)]) {
    await request($)
    await $.classic.PermissionRequest(call as never)
    expect(shown(t)).toBe('permit Bash')
    await close()
    closed.push(shown(t))
  }
  expect(closed).toEqual(['Bash', 'Bash', 'think'])
})

test('a dialog main leaves open as its turn ends was answered No: stopped, and nothing stays waiting', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  t.steps.push({ tools: ['Bash'] })
  await request($)
  await $.classic.PermissionRequest(call as never)
  expect(shown(t)).toBe('permit Bash')
  await $.turn.complete(done())
  expect(shown(t)).toBe('stopped')
})

test('a request a hook beneath decided, or blocked, shows no dialog', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  t.steps.push({ tools: ['Bash'] })
  await request($)
  t.classic.PermissionRequest = { decision: { behavior: 'allow' } }
  await $.classic.PermissionRequest(call as never)
  expect(shown(t)).toBe('Bash')
  t.classic.PermissionRequest = { block: 'not here' }
  await $.classic.PermissionRequest(call as never)
  expect(shown(t)).toBe('Bash')
})

test('a subagent\'s dialog shows on the main row, and main\'s own comes first', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  t.steps.push({ tools: ['Agent'] })
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await $.classic.PermissionRequest(asAgent({ ...call, tool_name: 'Edit' }, 'a') as never)
  expect(shown(t)).toBe('permit Edit')
  await $.classic.PermissionRequest(call as never)
  expect(shown(t)).toBe('permit Bash')
  await $.classic.PostToolUse(post as never)
  expect(shown(t)).toBe('permit Edit')
  // Main's tool ending leaves the subagent's dialog; its own request closes it.
  await request($, 'a')
  expect(shown(t)).toBe('agents 1')
})

test('a subagent\'s dialog closes with its run, at its turn.complete', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await $.classic.PermissionRequest(asAgent(call, 'a') as never)
  expect(shown(t)).toBe('permit Bash')
  await $.turn.complete(done('a'))
  expect(shown(t)).toBe('think')
})

test('a subagent that ended unheard has its dialog closed once main ends and finds it gone', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await $.classic.PermissionRequest(asAgent(call, 'a') as never)
  t.agents = [agent('a', 'scout-a', { status: 'killed' })]
  await $.turn.complete(done())
  expect(shown(t)).toBe('permit Bash')            // until the list answers
  await t.clock.settle()
  expect(shown(t)).toBe('done')
})

test('a dialog or a form the hooks beneath let through after their subagent ended never shows', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })
  let release = () => {}

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  t.classicHold = new Promise<void>(r => (release = r))
  const dialog = $.classic.PermissionRequest(asAgent(call, 'a') as never)
  const asked = $.classic.Elicitation(asAgent(form, 'a') as never)
  await $.turn.complete(done('a'))
  await $.turn.complete(done())
  release()
  await Promise.all([dialog, asked])
  expect(shown(t)).toBe('done')
  // Nothing of them comes back with main's next turn either.
  await $.turn.start(main('t2'))
  await request($)
  await $.turn.complete(done(undefined, { turnId: 't2' }))
  expect(shown(t)).toBe('done')
})

test('a dialog the hooks beneath let through after main\'s turn was cut short, or after a /clear, never shows; one of a loop still there does', async ($, on) => {
  const t = rig(on)
  let release = () => {}
  const hold = () => (t.classicHold = new Promise<void>(r => (release = r)))

  await $.turn.start(main())
  t.steps.push({ tools: ['Bash'] }, { tools: ['Bash'] })
  await request($)
  hold()
  const cut = $.classic.PermissionRequest(call as never)
  await $.turn.complete(done(undefined, { reason: 'aborted', isAborted: true }))
  release()
  await cut
  expect(shown(t)).toBe('stopped')

  await $.turn.start(main('t2'))
  await request($)
  hold()
  const cleared = $.classic.PermissionRequest(call as never)
  await $.session.end(end('clear'))
  release()
  await cleared
  expect(t.statuses.at(-1)).toBeUndefined()

  await $.turn.start(main('t3'))
  await request($)
  hold()
  const slow = $.classic.PermissionRequest(call as never)
  release()
  await slow
  expect(shown(t)).toBe('permit Bash')
})

test('a /clear that cuts a turn short with a dialog open leaves nothing on the main row', async ($, on) => {
  const t = rig(on, { surfaces: ['terminal'] })
  const ui = await mountBand($)

  await $.turn.start(main())
  t.steps.push({ tools: ['Bash'] })
  await request($)
  await $.classic.PermissionRequest(call as never)
  await t.clock.settle()
  expect(head((await bandRows(ui))[0])).toBe('permit Bash')
  await $.session.end(end('clear'))
  await t.clock.settle()
  expect(await bandRows(ui)).toEqual([])
})

test('an MCP form shows above the dialog of its own call, and closes at its result', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  t.steps.push({ tools: ['mcp__lab__pick_color'] })
  await request($)
  await $.classic.PermissionRequest({ ...call, tool_name: 'mcp__lab__pick_color' } as never)
  expect(shown(t)).toBe('permit pick…')
  await $.classic.Elicitation(form as never)
  expect(shown(t)).toBe('mcp')
  await $.classic.ElicitationResult(formResult as never)
  expect(shown(t)).toBe('permit pick…')
  await $.classic.PostToolUse({ ...post, tool_name: 'mcp__lab__pick_color' } as never)
  expect(shown(t)).toBe('pick_color')
})

test('an MCP form whose result never comes closes with its tool, its turn, or a /clear', async ($, on) => {
  const t = rig(on)
  const closed = [] as (string | undefined)[]

  for (const close of [() => $.classic.PostToolUseFailure(failure as never), () => $.turn.complete(done())]) {
    await $.turn.start(main())
    await request($)
    await $.classic.Elicitation(form as never)
    expect(shown(t)).toBe('mcp')
    await close()
    closed.push(shown(t))
  }
  expect(closed).toEqual(['think', 'done'])

  await $.turn.start(main())
  await $.classic.Elicitation(form as never)
  await $.session.end(end('clear'))
  expect(t.statuses.at(-1)).toBeUndefined()
})

test('a form a hook beneath blocked shows nothing', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  t.classic.Elicitation = { block: 'not here' }
  await $.classic.Elicitation(form as never)
  expect(shown(t)).toBe('think')
})

test('a backgrounded Agent call shows the agents once their rows show; done may come first', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  t.steps.push({ tools: ['Agent'] })
  await request($)
  expect(shown(t)).toBe('Agent')                 // no row yet
  await request($)
  await $.turn.start(sub('a'))
  await $.turn.complete(done())
  expect(shown(t)).toBe('done')                  // the agent has no figure yet
  await request($, 'a')
  await t.clock.settle()
  expect(shown(t)).toBe('agents 1')
  await $.turn.complete(done('a'))
  expect(shown(t)).toBe('done')
})

test('a response that calls Agent while a row shows says agents, not the tool', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.settle()
  t.steps.push({ tools: ['Agent'] })
  await request($)
  expect(shown(t)).toBe('agents 1')
})

test('background shells left at main\'s stop show once its turn ends, until the next turn', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  const stop = {
    stop_hook_active: false,
    background_tasks: [
      { id: 'b1', type: 'shell', status: 'running', description: 'sleep' },
      { id: 'b2', type: 'subagent', status: 'running', description: 'scout' },
      { id: 'b3', type: 'workflow', status: 'running', description: 'flow' },
    ],
  }
  await $.classic.Stop(stop as never)
  expect(shown(t)).toBe('think')
  await $.turn.complete(done())
  expect(shown(t)).toBe('bg 1')
  // A subagent's own stop counts nothing.
  await $.classic.Stop(asAgent({ ...stop, background_tasks: [] }, 'a') as never)
  expect(shown(t)).toBe('bg 1')
  await $.turn.start(main('t2'))
  expect(shown(t)).toBe('think')
  await $.turn.complete(done(undefined, { turnId: 't2' }))
  expect(shown(t)).toBe('done')
})

test('a compaction of main shows while it runs, however it ends; a precompute or a subagent\'s does not', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  t.compactMs = 5_000
  const compacting = $.session.compact({ trigger: 'manual', messages: MESSAGES } as never)
  await t.clock.settle()
  expect(shown(t)).toBe('compact')
  await t.clock.advance(5_000)
  await compacting
  expect(shown(t)).toBe('done')

  t.compactFails = true
  const failing = $.session.compact({ trigger: 'auto', messages: MESSAGES } as never).then(() => 'compacted', () => 'failed')
  await t.clock.settle()
  expect(shown(t)).toBe('compact')
  await t.clock.advance(5_000)
  expect(await failing).toBe('failed')
  expect(shown(t)).toBe('done')

  t.compactFails = false
  const before = t.statuses.length
  const quiet = [
    $.session.compact({ trigger: 'precompute', messages: MESSAGES } as never),
    $.session.compact({ trigger: 'manual', agentId: 'a', messages: MESSAGES } as never),
  ]
  await t.clock.settle()
  await t.clock.advance(5_000)
  await Promise.all(quiet)
  expect(t.statuses.length).toBe(before)
})

test('the run and the subagent rows read the same while a dialog shows', async ($, on) => {
  const t = rig(on, { agents: [agent('a', 'scout-a')] })

  await $.turn.start(main())
  await request($)
  await $.turn.start(sub('a'))
  await request($, 'a')
  await t.clock.advance(2_000)
  await request($)
  const before = figures(t.statuses.at(-1))
  await $.classic.PermissionRequest(asAgent(call, 'a') as never)
  expect(shown(t)).toBe('permit Bash')
  expect(figures(t.statuses.at(-1))).toBe(before)
  expect(before).toBe('tok/s: 0.0 [opus-5.5] · run: 2s · in: 3.0K · cache r: 0 · cache w: 0 · out: 900 │ scout-a [opus-5.5] 0.0 · 2s')
})

// The classic hooks sit beside every tool call: with nothing open they make no host call at all.
test('a tool\'s end, a form\'s result or a stop with nothing open reads no clock and calls no ui', async ($, on) => {
  let reads = 0
  on('clock.now', () => {
    reads++
    return { value: 1_000_000 } as never
  })
  const t = beneath(on, async () => {}, {})

  await $.turn.start(main())
  await request($)
  await $.turn.complete(done())
  const was = { reads, statuses: t.statuses.length, draws: t.draws, lists: t.lists }
  await $.classic.PostToolUse(post as never)
  await $.classic.PostToolUseFailure(asAgent(failure, 'a') as never)
  await $.classic.PermissionDenied(denial as never)
  await $.classic.ElicitationResult(formResult as never)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as never)
  expect({ reads, statuses: t.statuses.length, draws: t.draws, lists: t.lists }).toEqual(was)
})

test('every classic hook passes on what the hooks beneath answer, and what they throw', async ($, on) => {
  const t = rig(on)
  await $.turn.start(main())
  await request($)

  const answer = { additionalContext: ['from beneath'] }
  t.classic = {
    PermissionRequest: { decision: { behavior: 'deny', message: 'no' } },
    PostToolUse: answer,
    PostToolUseFailure: answer,
    PermissionDenied: { retry: true },
    Stop: answer,
    Elicitation: { stopReason: 'from beneath' },
    ElicitationResult: { stopReason: 'from beneath' },
  }
  expect(await $.classic.PermissionRequest(call as never)).toEqual(t.classic.PermissionRequest)
  expect(await $.classic.PostToolUse(post as never)).toEqual(answer)
  expect(await $.classic.PostToolUseFailure(failure as never)).toEqual(answer)
  expect(await $.classic.PermissionDenied(denial as never)).toEqual({ retry: true })
  expect(await $.classic.Stop({ stop_hook_active: false } as never)).toEqual(answer)
  expect(await $.classic.Elicitation(form as never)).toEqual({ stopReason: 'from beneath' })
  expect(await $.classic.ElicitationResult(formResult as never)).toEqual({ stopReason: 'from beneath' })

  // What fails beneath reaches the caller as the engine reports it, never swallowed or replaced.
  t.classicFails = true
  const thrown = (p: Promise<unknown>) => p.then(() => 'answered', (err: Error) => err.message.split('\n')[0])
  const failed = (name: string) => `no implementation for classic.${name}`
  expect(await thrown($.classic.PermissionRequest(call as never))).toBe(failed('PermissionRequest'))
  expect(await thrown($.classic.PostToolUse(post as never))).toBe(failed('PostToolUse'))
  expect(await thrown($.classic.PostToolUseFailure(failure as never))).toBe(failed('PostToolUseFailure'))
  expect(await thrown($.classic.PermissionDenied(denial as never))).toBe(failed('PermissionDenied'))
  expect(await thrown($.classic.Stop({ stop_hook_active: false } as never))).toBe(failed('Stop'))
  expect(await thrown($.classic.Elicitation(form as never))).toBe(failed('Elicitation'))
  expect(await thrown($.classic.ElicitationResult(formResult as never))).toBe(failed('ElicitationResult'))
  // Nothing opened: a call that failed beneath showed no dialog and no form.
  expect(shown(t)).toBe('think')
})

test('the status line has the status first, unpadded; the band pads it to its slot in the prefix\'s place', async ($, on) => {
  const t = rig(on)

  await $.turn.start(main())
  t.steps.push({ tools: ['Bash'] })
  await request($)
  expect(t.statuses.at(-1)).toBe('Bash · tok/s: 0.0 [opus-5.5] · run: 0s · in: 1.0K · cache r: 0 · cache w: 0 · out: 300')

  t.surfaces = ['terminal']
  const ui = await mountBand($)
  await $.session.attach({ surface: 'terminal', clientId: 'terminal:default' })
  await t.clock.settle()
  expect(await bandRows(ui)).toEqual([`${slot('Bash')}tok/s: 0.0 [opus-5.5] · run: 0s`, `${slot('total')}in: 1.0K · cache r: 0 · cache w: 0 · out: 300`])
})
