// The hooks that only feed the status: a permission dialog, an MCP form, a tool's end, main's
// stop with work left in the background, a compaction, whose tokens also count. Each looks and
// passes on: what `next(e)` returns or throws goes on untouched, and nothing of tok-speed's own
// ever reaches the call.
import type { ClassicEventOf, ClassicResultOf, EngineInterface, SessionCompactInput, SessionCompactResult } from 'claude-code'
import { backgroundSeen, closeForm, MAIN, openForm, openPermit, startDeciding, stopDeciding, toolEnded } from './agent-status.ts'
import { render } from './readout-upkeep.ts'
import { contextEmptied } from './session-limits.ts'
import { addTokens, type State } from './state.ts'

type Event<K extends keyof ClassicEventOf & keyof ClassicResultOf> = (e: ClassicEventOf[K]) => Promise<ClassicResultOf[K]>

// A classic event's loop: a subagent's id, or main.
const loopOf = (e: { agent_id?: string }) => e.agent_id ?? MAIN

// A status that cannot be written or drawn waits for the next change; the call it watches goes on.
function quietly(work: () => void) {
  try {
    work()
  } catch {
    // Nothing to undo: the status is redrawn whole at the next change.
  }
}

// Runs the hooks beneath while they decide for the loop, and answers what they answered, with
// whether the loop is still there: one that ended, or a /clear, in the meantime has nothing left
// that would close what they let through.
async function decide<R>(s: State, loop: string, run: () => Promise<R>): Promise<[R, boolean]> {
  const key = startDeciding(s.status, loop)
  let r: R
  try {
    r = await run()
  } catch (err) {
    stopDeciding(s.status, key)
    throw err
  }
  return [r, stopDeciding(s.status, key)]
}

// The dialog shows once the hooks beneath leave the request undecided; one that decided it, or
// blocked it, shows none.
export async function permissionAsked(
  $: EngineInterface,
  s: State,
  e: ClassicEventOf['classic.PermissionRequest'],
  next: Event<'classic.PermissionRequest'>,
) {
  const loop = loopOf(e)
  const [r, live] = await decide(s, loop, () => next(e))
  if (live && r?.decision === undefined && r?.block === undefined) {
    quietly(() => {
      openPermit(s.status, e.tool_name, loop)
      render($, s)
    })
  }
  return r
}

// A tool of the loop ended, failed or was refused: its dialog and its form are over. Sits beside
// every tool call of every loop, so with nothing open it costs no host call at all.
export async function toolDone<E extends { agent_id?: string }, R>($: EngineInterface, s: State, e: E, next: (e: E) => Promise<R>) {
  quietly(() => {
    if (toolEnded(s.status, loopOf(e))) render($, s)
  })
  return next(e)
}

// Main's turn is stopping with work left running in the background. A subagent's stop counts nothing.
export async function stopSeen($: EngineInterface, s: State, e: ClassicEventOf['classic.Stop'], next: Event<'classic.Stop'>) {
  if (e.agent_id === undefined) {
    quietly(() => {
      if (backgroundSeen(s.status, e.background_tasks)) render($, s)
    })
  }
  return next(e)
}

// The form shows once the hooks beneath let the elicitation through.
export async function formOpened(
  $: EngineInterface,
  s: State,
  e: ClassicEventOf['classic.Elicitation'],
  next: Event<'classic.Elicitation'>,
) {
  const loop = loopOf(e)
  const [r, live] = await decide(s, loop, () => next(e))
  if (live && r?.block === undefined) {
    quietly(() => {
      openForm(s.status, loop)
      render($, s)
    })
  }
  return r
}

// The person answered the form, or turned it down.
export async function formAnswered(
  $: EngineInterface,
  s: State,
  e: ClassicEventOf['classic.ElicitationResult'],
  next: Event<'classic.ElicitationResult'>,
) {
  quietly(() => {
    if (closeForm(s.status, loopOf(e))) render($, s)
  })
  return next(e)
}

// Main's conversation compacting, from the call to its end however it ends. A precompute installs
// nothing and a subagent's own compaction is not main's: neither shows. What any compaction's own
// model request spent counts in the session's tokens; it reports none where core made no request
// (a hook answered, a summary computed earlier was reused).
export async function compaction(
  $: EngineInterface,
  s: State,
  e: SessionCompactInput,
  next: (e: SessionCompactInput) => Promise<SessionCompactResult>,
) {
  const shows = e.agentId === undefined && e.trigger !== 'precompute'
  if (shows) {
    quietly(() => {
      s.status.compacting = true
      render($, s)
    })
  }
  let r: SessionCompactResult
  try {
    r = await next(e)
  } finally {
    if (shows) {
      quietly(() => {
        s.status.compacting = false
        render($, s)
      })
    }
  }
  quietly(() => {
    if (r?.skip !== undefined) return
    // What the context held is gone; how full it is now comes with the next response.
    if (shows) contextEmptied(s.limits)
    const u = r?.usage
    if (!u) return shows ? render($, s) : undefined
    addTokens(s, { input: u.input_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens, output: u.output_tokens })
    render($, s)
  })
  return r
}
