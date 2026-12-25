# Changelog

All notable changes to this plugin will be documented in this file.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), Semver.

## [0.8.0] - 2026-12-25

### Added
- Context and limits row under the main row: the model and effort, the context used against the window Claude Code compacts at, and what is used of the 5-hour and weekly limits with the time until each resets (Opus 5.5(high) 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d))
- The context and each limit have a color of their own by the percentage shown: green up to 50%, yellow past 50%, red past 80%
- The time until a reset moves once a minute on the band while nothing runs; a limit past its reset is left out until a response reports the new window

### Changed
- Plain status line: the context and limits join the main readout by · ahead of the totals
- The band is one row taller once the engine reports a context or a limit; without either (nothing reported yet) it stays as it was

## [0.7.0] - 2026-11-28

### Added
- Session totals row under the main row: in (uncached input), cache r, cache w and out, summed over every request of the main loop and of every subagent, with a row or not, and over the request of each compaction
- Session cost on the totals row: the ~$ total that /cost estimates, read from $.session.usage() and printed as /cost prints money, with ? when a model had no known price, then each model's part, largest first, and other for what the engine spent outside the requests the hooks see
- The cost is read again every 5s for 30s after main's turn ends, since what the engine spends after a turn raises no event; a session.measure hook applies the cost the engine pushes and passes it on untouched

### Changed
- The main row ends at run; in and out move to the totals row, where in is now the uncached input alone and the cache reads and writes show apart
- Plain status line: the totals join the main readout by · without the word total
- The stored record per session adds cr, cw and cost (usd and each model's part); a record written by 0.6.0 or earlier still reads, its merged in going on under in and its earlier cost showing in other
- On a resume only the part of the stored cost that the engine does not already hold is added, so no cost counts twice; /clear starts the cost from zero, as /cost does

## [0.6.0] - 2026-11-27

### Added
- Status on the main row: one word for what the main agent is doing or waiting for (ask, plan, mcp, permit <Tool>, think, the tool its response called, agents n, bg n, compact, done, error or stopped), colored by group, with what needs you drawn inverse
- Hooks on PermissionRequest, PostToolUse, PostToolUseFailure, PermissionDenied, Stop, Elicitation, ElicitationResult and session.compact; none has a matcher and all only look, so a Bash still goes to the background with ctrl+b and streams its output
- Every wait on you shown also closes at its loop's next request, at its turn's end, once its agent is found gone, or at /clear; a dialog or form let through only after its loop ended never shows

### Changed
- On the band the status takes the place of the tok-speed: prefix, in a 12-cell slot, so tok/s stands still as the word changes; the plain status line leads with it, unpadded
- The main row shows from main's first request on, the status alone until the first figure, and is redrawn at every status change, so the plain status line changes at least twice per request

## [0.5.0] - 2026-11-26

### Added
- Run time on the main readout: · run: <dur> after the model tag, the time any loop (main or a subagent with a row) had a turn going this session, counted once across agents running at once and without the time a question or a plan approval waits on you
- Each subagent row ends with how long its current run has gone, from zero at each new run
- On the band the run time moves each second while an agent works and stands still while all are idle; an agent whose end never reaches the plugin stops counting when the main turn ends, or within a minute while main is idle or waits on you
- Run time and token totals are kept per session in the plugin store and carry across --resume, /resume and a plugin reload; /clear starts them from zero

### Changed
- Plain status line: the main readout and each subagent are now apart by │, since · parts the fields inside each
- in/out now carry across a resume of the session and start from zero at /clear
- Requires Claude Code 2.1.332 or later (was 2.1.322), for the plugin store and the timers the run time uses

## [0.4.0] - 2026-11-13

### Added
- Model tag: show the effort the request asked for, [<model>(<effort>)] (a level as named, a token budget shortened like 32K, the model alone when the request has none), on the main readout and every subagent row
- Readout drawn in the band above the prompt on the terminal and the desktop app: the model name in blue, the effort in gray, the rest in the status line's yellow, then one row per running subagent, each row cut at the band's edge instead of wrapped

### Changed
- The exact figure keeps the request's effort only while the model that answered shortens to the model the request named; otherwise it shows the model alone
- The status line is now the fallback for hosts that draw no band (claude -p, the SDK): one plain line as before, with the effort tag; the readout moves between band and status line when a surface attaches or detaches

## [0.3.0] - 2026-10-27

### Added
- Status line: tag each figure with the model that produced it, [<family>-<version>] (e.g. [opus-5.5]), on the main readout and on every running subagent segment

### Changed
- The exact figure is tagged with the model the API reports in usage.model; a live estimate with the model the request names; a failed request restores the previous figure together with its tag

## [0.2.0] - 2026-10-26

### Added
- Status line shows one `<label> <tok/s>` segment per running subagent after the main readout (live estimate while streaming, exact figure after each request); segments leave when the run ends
- One dim summary line per subagent run in the main transcript: requests, input/output tokens, wall-clock time and tok/s
- Labels come from the Agent call description (folded to one line, cut to 20 characters, agent type when empty, id suffix for duplicates); teammates and agents $.agent.list() does not name are left out

### Changed
- Per-request measuring moved into a shared meter used by both the main loop and subagents; main log line and status text unchanged
- A request that fails or is abandoned mid-stream no longer leaves a live estimate standing on the status line

## 0.1.0 - 2026-10-18

### Added

- Per-request transcript line: timestamp, delta, input/output tokens, duration, TTFT, tok/s.
- Pinned status line with the latest tok/s (live estimate while streaming) and session token totals.
- Tests for the log line, status line and subagent exclusion.
