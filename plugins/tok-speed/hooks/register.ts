import type { EngineInterface, Register } from 'claude-code'
import { bandTree } from './band.tsx'
import { compact, modelTag, secs, stamp } from './format.ts'
import { meter, type RequestFigure } from './meter.ts'
import { plainText, type Tag } from './readout.ts'
import { ensure, type Listing, newState, readout, type State, uniqueLabel } from './state.ts'

function render($: EngineInterface, s: State) {
  if (s.asks === 0) place($, s)
  const text = plainText(readout(s))
  if (text === s.shown) return
  s.shown = text
  // The band's hook reads the state when it draws; the status line takes the text.
  if (s.inBand) $.ui.invalidate('ui.render')
  else $.ui.status(text)
}

// Moves the readout to the band where a surface draws one (the terminal, the desktop app), else
// to the status line (a -p run, the SDK). Asked once at the start, then at each attach or detach.
function place($: EngineInterface, s: State) {
  const ask = ++s.asks
  void $.session
    .surfaces()
    .then(
      list => list.some(x => x === 'terminal' || x === 'desktop'),
      () => false,
    )
    .then(inBand => {
      // An attach or detach since asked again: its answer decides.
      if (ask !== s.asks || inBand === s.inBand) return
      s.inBand = inBand
      // Off the place that had it, then drawn anew where it goes now.
      if (inBand) $.ui.status(undefined)
      else $.ui.invalidate('ui.render')
      s.shown = undefined
      render($, s)
    })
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

  on('session.detach', async ($, e, next) => {
    const r = await next(e)
    place($, s)
    return r
  })

  on('turn.start', async ($, e, next) => {
    // Asked before the first figure, so the readout starts where it stays.
    if (s.asks === 0) place($, s)
    if (e.agentId === undefined) s.lastMark = await $.clock.now()
    else {
      // Hidden until its first figure; the label found in an earlier run is kept.
      const rec = ensure(s, e.agentId)
      Object.assign(rec, { reqs: 0, inTok: 0, outTok: 0, reqMs: 0, tps: undefined, live: undefined, tpsTag: undefined, liveTag: undefined })
      s.running.add(e.agentId)
    }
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
        live: n => {
          want()
          rec.live = n
          rec.liveTag = liveTag
          render($, s)
        },
        // Subagents log one summary line per run, at turn.complete, not one per request.
        stop: f => {
          want()
          if (f.usage) {
            rec.reqs++
            rec.inTok += f.usage.inTok
            rec.outTok += f.usage.outTok
            rec.reqMs += f.endAt - f.sentAt
            rec.tps = f.usage.tps
            rec.tpsTag = stopTag(f)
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
      live: n => {
        s.mainTps = `~${n.toFixed(0)} (live)`
        s.mainTag = liveTag
        render($, s)
      },
      stop: f => {
        if (f.usage) {
          const { inTok, outTok, tps } = f.usage
          s.totalIn += inTok
          s.totalOut += outTok
          s.lastTps = tps
          s.lastTag = stopTag(f)
          const delta = s.lastMark === undefined ? '' : `  Δ ${secs(f.endAt - s.lastMark)}`
          const ttft = f.firstAt === undefined ? '' : `  ttft: ${secs(f.firstAt - f.sentAt)}`
          $.ui.log(
            `${stamp(f.endAt)}${delta}  in: ${compact(inTok)}  out: ${compact(outTok)}  t: ${secs(f.endAt - f.sentAt)}${ttft}  tok/s: ${tps.toFixed(1)}/s`,
          )
          s.mainTps = tps.toFixed(1)
          s.mainTag = s.lastTag
          render($, s)
        }
        s.lastMark = f.endAt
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

  on('turn.complete', async ($, e, next) => {
    const id = e.agentId
    if (id === undefined) return next(e)
    // `finally`: the segment leaves even when a hook beneath throws.
    try {
      return await next(e)
    } finally {
      await finish($, s, id, e.durationMs)
    }
  })
}
