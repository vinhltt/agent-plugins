import type { EngineInterface, Register } from 'claude-code'
import { closeWait, loopGone, openWait, requestSent, requestStopped, toolEnded, toolSeen, turnEnded, turnStarted } from './agent-status.ts'
import { bandTree } from './band.tsx'
import { compact, modelTag, secs, stamp } from './format.ts'
import { meter, type RequestFigure, type RequestUsage } from './meter.ts'
import type { Tag } from './readout.ts'
import { costMeasured, now, pace, place, pollCost, readCost, readWindow, reconcile, render, stopCostPoll } from './readout-upkeep.ts'
import { isRunning, pause, resume, start, stop } from './run-clock.ts'
import { load, pending } from './session-totals.ts'
import { type AgentRecord, addTokens, ensure, type Listing, MAIN, newState, readout, type State, startOver, uniqueLabel } from './state.ts'
import { compaction, formAnswered, formOpened, permissionAsked, stopSeen, toolDone } from './status-hooks.ts'

// A subagent's turns count toward the run once it is known to be one the readout shows.
const counts = (rec: AgentRecord) => rec.label !== undefined && !rec.ignored

// A request's tokens by kind, for the session's totals.
const tokens = (u: RequestUsage) => ({ input: u.input, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite, output: u.outTok })

// The person's answer is not agent work: a question or a plan approval holds its loop's turn
// until the call returns, however it returns, and shows on the main row meanwhile, whichever loop
// asked. What the call returns or throws goes on untouched.
async function waitForPerson<E extends { agentId?: string; tool: string }, R>(
  $: EngineInterface,
  s: State,
  e: E,
  next: (e: E) => Promise<R>,
): Promise<R> {
  const loop = e.agentId ?? MAIN
  const wait = openWait(s.status, e.tool === 'ExitPlanMode' ? 'plan' : 'ask', loop)
  const from = (await now($, s)) ?? s.now
  // The turn held, not the loop: an answer that comes after this turn ended changes no later turn.
  const held = from === undefined ? undefined : pause(s.clock, loop, from)
  pace($, s)
  render($, s)
  try {
    return await next(e)
  } finally {
    closeWait(s.status, wait)
    // An answer with no time read leaves the turn held until its loop's next request.
    const to = await now($, s)
    if (to !== undefined) resume(s.clock, held, to)
    pace($, s)
    render($, s)
  }
}

// Names the agent from $.agent.list(). Never awaited before a request is sent, so it delays nothing.
function lookup($: EngineInterface, s: State, id: string): Promise<Listing> {
  const rec = ensure(s, id)
  const listing = $.agent.list().then(
    (list): Listing => {
      rec.listing = undefined
      const a = list.find(x => x.id === id)
      // Not listed yet: the next request asks again.
      if (!a) return 'absent'
      if (a.type === 'teammate' || a.teammateId !== undefined) rec.ignored = true
      else rec.label = uniqueLabel(s, a.description.replace(/\s+/g, ' ').trim() || a.type, id)
      // Named while its turn is open: it counts from now on. `open`, not `running`: a turn that
      // ended stays in `running` while the hooks beneath turn.complete run, and must not reopen.
      if (counts(rec) && rec.open && !s.clock.turns.has(id) && s.now !== undefined) start(s.clock, id, s.now)
      pace($, s)
      render($, s)
      return 'listed'
    },
    (): Listing => {
      rec.listing = undefined
      return 'error'
    },
  )
  rec.listing = listing
  return listing
}

// A run ended: last chance to name the agent, then its one summary line.
async function finish($: EngineInterface, s: State, id: string, durationMs: number) {
  s.running.delete(id)
  // Whatever the agent had open waiting on the person ends with its run.
  loopGone(s.status, id)
  const rec = s.agents.get(id)
  if (rec && rec.reqs > 0) {
    // Awaited after next(e), so only this hook's own return waits on it, and only when no step named the agent.
    if (rec.label === undefined && !rec.ignored) {
      if (rec.listing) await rec.listing
      if (rec.label === undefined && !rec.ignored && (await lookup($, s, id)) === 'absent') rec.ignored = true
    }
    if (rec.label !== undefined && !rec.ignored) {
      const tps = rec.reqMs > 0 ? rec.outTok / (rec.reqMs / 1000) : 0
      $.ui.log(
        `agent ${rec.label}  reqs: ${rec.reqs}  in: ${compact(rec.inTok)}  out: ${compact(rec.outTok)}  t: ${secs(durationMs)}  tok/s: ${tps.toFixed(1)}/s`,
      )
    }
  }
  render($, s)
}

export const register: Register = on => {
  const s = newState()

  // The band above the prompt, raised on the terminal and the desktop app. A survey has it to
  // itself. A collapsed band still takes the tree: the engine hides it until it is expanded.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!s.inBand || e.props.hasSurvey) return next(e)
    const r = readout(s)
    if (!r.main && !r.agents.length) return next(e)
    // What `next(e)` draws (core's own band, the hooks beneath) stays, under the rows.
    return bandTree($.ui.resolve(e), r, await next(e))
  })

  // Asked after next(e), so the roster already has the change whichever end of the chain keeps it.
  on('session.attach', async ($, e, next) => {
    const r = await next(e)
    place($, s)
    return r
  })

  // A detach that comes with the session's end runs inside session.end: asking then could take
  // the band away before the totals are written.
  on('session.detach', async ($, e, next) => {
    const r = await next(e)
    if (e.reason !== 'end') place($, s)
    return r
  })

  // The session's totals are written once, taken as the clock is read. A /clear or a resume
  // goes on in this process under another session, which starts from zero; done before the
  // write, so an agent that ends meanwhile counts in the new one.
  on('session.end', async ($, e, next) => {
    // No reading of the ledger from here to main's next turn: the next session reads its own.
    s.ended = true
    stopCostPoll(s)
    const at = await now($, s)
    const p = pending(s)
    if (e.reason === 'clear' || e.reason === 'resume') {
      s.loads++
      // No turn.complete may follow for the turn the /clear cut short.
      const to = at ?? s.now
      if (to !== undefined) stop(s.clock, MAIN, to)
      startOver(s, at)
      pace($, s)
      render($, s)
    }
    if (p) {
      try {
        await $.store.set(p.key, p.value)
      } catch {
        // The session keeps what it had at the last save.
      }
    }
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    // Asked before the first figure, so the readout starts where it stays.
    const placing = s.asks === 0
    if (placing) place($, s)
    // A start the clock could not time opens at the loop's first request instead.
    const at = await now($, s)
    if (e.agentId === undefined) {
      // This turn's requests read the ledger themselves.
      s.ended = false
      stopCostPoll(s)
      s.lastMark = at
      if (at !== undefined) start(s.clock, MAIN, at)
      // Thinking from the start, so the slot never shows the last turn's outcome before the first
      // request. Not on the very first turn: where the readout goes is still being asked, and the
      // request a moment later draws it there.
      turnStarted(s.status)
      if (!placing) render($, s)
      // Not awaited: the request goes out without waiting on the store. A stored cost is set against
      // the ledger's first reading of the session, whenever the store answers.
      void load($, s, at).then(added => added && render($, s))
      void readWindow($, s)
    } else {
      // Hidden until its first figure; the label found in an earlier run is kept.
      const rec = ensure(s, e.agentId)
      Object.assign(rec, {
        reqs: 0,
        inTok: 0,
        outTok: 0,
        reqMs: 0,
        tps: undefined,
        live: undefined,
        tpsTag: undefined,
        liveTag: undefined,
        startedAt: at,
        open: true,
      })
      s.running.add(e.agentId)
      if (counts(rec) && at !== undefined) start(s.clock, e.agentId, at)
    }
    pace($, s)
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const id = e.agentId
    // A tag is set only beside the figure it labels, so the line never pairs one request's
    // figure with another's model or effort. The live estimate has the model and effort the
    // request named; the exact figure takes the model the API says answered, and keeps the
    // effort only when that is still the model named: a hook beneath may have sent another.
    const liveTag: Tag = { model: modelTag(e.model), effort: e.effort }
    const stopTag = (f: RequestFigure): Tag => {
      if (!f.usage?.model) return liveTag
      const model = modelTag(f.usage.model)
      return model === liveTag.model ? liveTag : { model }
    }
    if (id !== undefined) {
      const rec = ensure(s, id)
      // Its start may be unheard (spawned inside a hook of ours, or a hot reload mid-run).
      s.running.add(id)
      // At most one lookup per request; meter events come only after the request is sent.
      let asked = false
      const want = () => {
        if (asked) return
        asked = true
        if (rec.label === undefined && !rec.ignored && !rec.listing) void lookup($, s, id)
      }
      return yield* meter(next(e), () => $.clock.now(), {
        // Opens the turn whose start went unheard, as `running` above does for the row, and ends
        // a wait whose answer went untimed: a request going out means the person has answered.
        sent: at => {
          s.now = at
          // What the ledger grew before this request is no model's.
          void readCost($, s)
          if (!rec.open || rec.startedAt === undefined) rec.startedAt = at
          rec.open = true
          if (counts(rec) && !isRunning(s.clock, id)) start(s.clock, id, at)
          pace($, s)
          // Its tools are over: a dialog it had open was answered.
          if (toolEnded(s.status, id)) render($, s)
        },
        live: (n, at) => {
          s.now = at
          want()
          rec.live = n
          rec.liveTag = liveTag
          render($, s)
        },
        // Subagents log one summary line per run, at turn.complete, not one per request. Their
        // tokens count in the session's totals whether the agent has a row or not.
        stop: f => {
          s.now = f.endAt
          want()
          if (f.usage) {
            addTokens(s, tokens(f.usage))
            rec.reqs++
            rec.inTok += f.usage.inTok
            rec.outTok += f.usage.outTok
            rec.reqMs += f.endAt - f.sentAt
            rec.tps = f.usage.tps
            rec.tpsTag = stopTag(f)
            // The ledger holds this response by now: what it grew since the request went out is its model's.
            void readCost($, s, rec.tpsTag.model || undefined)
          }
          rec.live = rec.liveTag = undefined
          render($, s)
        },
        end: () => {
          want()
          rec.live = rec.liveTag = undefined
          render($, s)
        },
      })
    }

    return yield* meter(next(e), () => $.clock.now(), {
      // A turn whose start went unheard (a hot reload mid-turn, a start the clock could not time)
      // runs from its first request; a wait whose answer went untimed ends with it.
      sent: at => {
        s.now = at
        void readCost($, s)
        if (!isRunning(s.clock, MAIN)) {
          start(s.clock, MAIN, at)
          void readWindow($, s)
        }
        pace($, s)
        requestSent(s.status)
        render($, s)
      },
      tool: name => toolSeen(s.status, name),
      live: (n, at) => {
        s.now = at
        s.mainTps = `~${n.toFixed(0)} (live)`
        s.mainTag = liveTag
        render($, s)
      },
      stop: f => {
        s.now = f.endAt
        if (f.usage) {
          const { inTok, outTok, tps } = f.usage
          addTokens(s, tokens(f.usage))
          s.lastTps = tps
          s.lastTag = stopTag(f)
          void readCost($, s, s.lastTag.model || undefined)
          const delta = s.lastMark === undefined ? '' : `  Δ ${secs(f.endAt - s.lastMark)}`
          const ttft = f.firstAt === undefined ? '' : `  ttft: ${secs(f.firstAt - f.sentAt)}`
          $.ui.log(
            `${stamp(f.endAt)}${delta}  in: ${compact(inTok)}  out: ${compact(outTok)}  t: ${secs(f.endAt - f.sentAt)}${ttft}  tok/s: ${tps.toFixed(1)}/s`,
          )
          s.mainTps = tps.toFixed(1)
          s.mainTag = s.lastTag
        }
        s.lastMark = f.endAt
        // A response that stopped for tools shows the first of them until the next request.
        requestStopped(s.status, f.stopReason)
        render($, s)
      },
      // A live estimate never outlives its stream: back to the last real figure, as v0.1.0 did
      // at every stream end, also after a stop chunk without usage that followed live samples.
      end: () => {
        if (s.lastTps === undefined) return
        s.mainTps = s.lastTps.toFixed(1)
        s.mainTag = s.lastTag
        render($, s)
      },
    })
  })

  // A question or a plan approval waits on the person. Two registrations, each with its matcher:
  // a hook on every tool call would sit around every call of every agent.
  on('tool.call', { tool: 'AskUserQuestion' }, ($, e, next) => waitForPerson($, s, e, next))
  on('tool.call', { tool: 'ExitPlanMode' }, ($, e, next) => waitForPerson($, s, e, next))

  // The rest of what the status needs. Classic events only look: none holds a tool call, so a
  // Bash still goes to the background and streams its output. No matcher: a dialog or a form of
  // any tool of any loop shows, and with nothing open a tool's end costs no host call.
  on('classic.PermissionRequest', ($, e, next) => permissionAsked($, s, e, next))
  on('classic.PostToolUse', ($, e, next) => toolDone($, s, e, next))
  on('classic.PostToolUseFailure', ($, e, next) => toolDone($, s, e, next))
  on('classic.PermissionDenied', ($, e, next) => toolDone($, s, e, next))
  on('classic.Stop', ($, e, next) => stopSeen($, s, e, next))
  on('classic.Elicitation', ($, e, next) => formOpened($, s, e, next))
  on('classic.ElicitationResult', ($, e, next) => formAnswered($, s, e, next))
  on('session.compact', ($, e, next) => compaction($, s, e, next))

  // The engine pushes the ledger's figure after each main turn: applied in line with the reads,
  // with no model, and passed on untouched.
  on('session.measure', async ($, e, next) => {
    void costMeasured($, s, e.cost)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const id = e.agentId
    // Stopped before the hooks beneath run: their time is not the agent's, and a figure drawn
    // while they run must not climb and then fall back.
    const to = (await now($, s)) ?? s.now
    if (id !== undefined) {
      const rec = s.agents.get(id)
      if (rec) rec.open = false
    }
    if (to !== undefined) stop(s.clock, id ?? MAIN, to)
    pace($, s)
    if (id === undefined) {
      turnEnded(s.status, e.reason)
      render($, s)
    }
    // `finally`: the segment leaves, and the main row shows the turn's run, even when a hook beneath throws.
    try {
      return await next(e)
    } finally {
      if (id === undefined) {
        render($, s)
        // An agent whose end went unheard stops counting once main is done.
        void reconcile($, s)
        // What the turn spent up to its end, then what the engine spends after it.
        void readCost($, s)
        pollCost($, s)
      } else await finish($, s, id, e.durationMs)
    }
  })
}
