# tok-speed

Shows how fast the model is answering in Claude Code: one log line per main-loop model request in the transcript, plus a readout above the prompt with what the main agent is doing or waiting for, the latest tok/s, the model and effort that produced it, how long agents have run this session, how full the context is, how much of the 5-hour and weekly limits is used, the session's tokens by kind and what it cost (in total and per model, as `/cost` estimates it), and each running subagent's speed and run time. A host that draws no band above the prompt (`claude -p`, the SDK) gets the same readout as one plain status line.

## Install

```bash
/plugin marketplace add vinhltt/agent-plugins
/plugin install tok-speed@agent-plugins-marketplace
```

Requires a Claude Code build with function hooks (`hooks.json` `modules`), the `AbovePrompt` band and the plugin store, 2.1.332 or later (the build it was checked on).

## What it shows

**Transcript** — a dim line after every model request of the main loop (not sent to the model):

```text
2026-10-18 17:15:52  Δ 31.8s  in: 93K  out: 1.2K  t: 14.6s  ttft: 0.9s  tok/s: 84.9/s
```

| Field | Meaning |
|---|---|
| `Δ` | Time since the previous line, or since the prompt was sent (includes tool time) |
| `in` | Input tokens of the request: uncached + cache write + cache read |
| `out` | `output_tokens` as reported by the API (thinking included) |
| `t` | Whole request duration, send to stop |
| `ttft` | Time to the first streamed chunk |
| `tok/s` | `out / t` |

**Readout** — in the terminal and the desktop app, drawn in the band above the prompt:

```text
think        · tok/s: 84.9 [opus-5.5(high)] · run: 1h12m
Opus 5.5(high) 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d)
total        · in: 210K · cache r: 1.2M · cache w: 90K · out: 13K · ~$4.21 (opus-5.5 ~$3.90 · haiku-5.5 ~$0.2500 · other ~$0.0600)
```

The main row leads with the [status](#status), in its own color; the row under it says how much of the [context and limits](#context-and-limits) is used, and the `total` row holds the [session totals](#session-totals). The model name is drawn in the theme's `ide` color (blue), the effort in `inactive` (gray), the context and each limit in the color of its level, and the rest in `warning`, the yellow of the status line. All of them are theme keys, so they follow a light or dark theme.

While a response streams it shows a live estimate (`~72 (live) [opus-5.5(high)]`, from streamed characters at ~4 chars/token); the API's exact figure replaces it when the request ends. The `[…]` tag names the model and effort of the request that produced the figure beside it (see [Model tag](#model-tag)).

**Run time** — `run` is how long agents have run this session: the time any loop, the main one or a subagent with a row, had a turn going, tool time included. Loops running at once count once, and the time a question (`AskUserQuestion`) or a plan approval (`ExitPlanMode`) waits on you is left out unless another agent is working meanwhile. On the band it moves each second while an agent works and stands still while all are idle. It reads `45s` and `4m12s` under an hour, then `1h12m`. It carries across a resume, as do the session totals (see [Across resume](#across-resume)).

**Subagents** — each running subagent gets a row of its own under the main one, `<label> [<model>(<effort>)] <tok/s> · <run>`, with its own live estimate and exact figure, and how long its current run has gone (from zero at each new run):

```text
agents 2     · tok/s: 84.9 [opus-5.5(high)] · run: 1h12m
Opus 5.5(high) 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d)
total        · in: 210K · cache r: 1.2M · cache w: 90K · out: 13K · ~$4.21 (opus-5.5 ~$3.90 · haiku-5.5 ~$0.2500 · other ~$0.0600)
  scout-auth [haiku-5.5] 61.2 · 2m05s
  review-pr [sonnet-5.5(medium)] ~72 (live) · 40s
```

The label is the Agent call's `description` (whitespace folded to one line, cut to 20 characters with `…`; the agent type when the description is empty; `-<last 4 of id>` added when two running agents share one). A row appears with the agent's first figure and leaves when its run ends. With no subagent running the band holds the main, limits and `total` rows alone.

**Without a band** — `claude -p`, the SDK, or a session where no attached surface draws the band: the readout goes to the status line as one plain line, the main readout and each subagent apart by `│`, since `·` parts the fields inside each. The status comes first, unpadded, and the context and limits, then the session totals, join the main readout by ` · `, without the word `total` and without colors. The line changes only with the figures, the cost and the status, at least twice per request: `run` and the time until a reset do not tick there.

```text
agents 2 · tok/s: 84.9 [opus-5.5(high)] · run: 1h12m · Opus 5.5(high) 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d) · in: 210K · cache r: 1.2M · cache w: 90K · out: 13K · ~$4.21 (opus-5.5 ~$3.90 · haiku-5.5 ~$0.2500 · other ~$0.0600) │ scout-auth [haiku-5.5] 61.2 · 2m05s │ review-pr [sonnet-5.5(medium)] ~72 (live) · 40s
```

When a subagent run ends, one dim summary line goes to the main transcript (no per-request lines for subagents):

```text
agent scout-auth  reqs: 7  in: 310K  out: 4.2K  t: 58.3s  tok/s: 72.0/s
```

| Field | Meaning |
|---|---|
| `reqs` | Model requests of the run that reported usage |
| `in` / `out` | Totals of those requests, as above |
| `t` | Wall-clock length of the run (tool time included) |
| `tok/s` | Σ`out` / Σ request duration |

### Status

The main row leads with one word for what the main agent is doing or waiting for. On the band it takes the place of `tok-speed: `, in a slot 12 cells wide, so `tok/s` and the fields after it stand still as the word changes. On the status line it comes first, unpadded. When several hold at once, the highest in the table shows.

| # | Word | Means | Group | Theme key |
|---|---|---|---|---|
| 1 | `ask` | A question (`AskUserQuestion`) of any loop waits on you | needs you | `permission`, inverse |
| 2 | `plan` | A plan approval (`ExitPlanMode`) of any loop waits on you | needs you | `permission`, inverse |
| 3 | `mcp` | An MCP server's form (an elicitation) of any loop waits on you | needs you | `permission`, inverse |
| 4 | `permit <Tool>` | A permission dialog of any loop waits on you: main's first, then the one open longest | needs you | `permission`, inverse |
| 5 | `error` | Main's last turn ended in an error or a refusal | done | `error` |
| 6 | `compact` | Main's conversation is compacting | working | `claude` |
| 7 | `think` | Main's request is out and the model is answering | working | `claude` |
| 8 | `<Tool>` or `agents n` | The tools main's last response called are running, named by the first; `agents n` when that response called `Agent` and subagent rows show | working, or waiting on work handed off | `claude` or `merged` |
| 9 | `agents n` | `n` subagent rows show | waiting on work handed off | `merged` |
| 10 | `bg n` | `n` background shells, monitors and the like were still running when main's turn stopped | waiting on work handed off | `merged` |
| 11 | `stopped` | You stopped main's last turn: Esc, or No at its permission dialog | done | `inactive` |
| 12 | `done` | Main's last turn answered | done | `success` |

- What needs you is drawn inverse, the word on a `permission` background, so it stands out of the yellow row.
- A word longer than the slot is cut to 11 characters and `…` (`permit pick…`). An MCP tool reads by its last part: `mcp__lab__pick_color` shows as `pick_color`. Only a tool's name shows, never its input, command or path.
- Before main's first turn, and after `/clear` until the next one, only what waits on you and `compact` show: no old outcome and no subagent count. Until main's first figure, the main row is the status alone.
- In the terminal (checked on 2.1.332), an open permission dialog, MCP form, question or plan approval takes the place of the prompt and of the band above it. So the band never shows what needs you while it is open: `ask` and `plan` show for a moment as the dialog opens or closes, `mcp` does not show, and `permit <Tool>` shows only after you approve, until the tool ends. The desktop app and hosts without the band were not checked with a dialog open.
- The color only helps a glance: every status has a word of its own. Under an ANSI theme `claude` and `error` share a red; under a daltonized one `permission` is close to the model's blue.
- Subagent rows carry no status of their own.

### Model tag

- **Form:** `[<model>(<effort>)]`. The effort is the level the request asks for (`low` … `max`), or a token budget shortened like the token counts (`32K`). A request without effort gives `[<model>]`.
- **Source:** a live estimate is tagged with the model and effort the request names (`turn.step`'s `model` and `effort`); the exact figure with the model the API says answered (the stop chunk's `usage.model`), so the exact figure stays right even when another hook renames the request's model after tok-speed sees it. The exact figure keeps the request's effort only while that model shortens to the same tag as the model the request named; otherwise it shows the model alone, since the effort was asked of another model. A stop chunk that reports no model keeps the live tag. A tag only ever changes together with its figure: a request that fails before its stop puts back the previous figure and its tag.
- **Shortening:** the provider wrapping (`[1m]`, Vertex `@date`, Bedrock ARN path, `us.`/`global.`/`anthropic.` and `-v1:0`), the `claude-` prefix and the snapshot date or `-latest` are dropped; what remains splits into family and dotted version, in either order. No family list, so new families need no update.

| Model id | Tag |
|---|---|
| `claude-opus-5-5`, `claude-opus-5-5[1m]` | `opus-5.5` |
| `claude-sonnet-4-5-20250929` | `sonnet-4.5` |
| `claude-3-5-haiku-20241022` | `haiku-3.5` |
| `us.anthropic.claude-opus-4-1-20250805-v1:0` | `opus-4.1` |
| `opus` (alias) | `opus` |
| `gpt-4o` (not Claude) | `gpt-4o` |

Limits of the effort tag:

- A request that names its model by alias (`haiku`) is answered under a full id that shortens to another tag (`haiku-5.5`), so its exact figure shows no effort.
- The tag shows the effort the request asks for, not proof of what was sent. Per the `TurnStepInput.effort` contract (2.1.332 types), a number goes out on internal builds only; on a model that takes effort per message, a level on a step with tool results alone is not sent while another is in force; and the engine may lower a level the model does not take.

Transcript log lines carry no tag.

### Context and limits

From main's first figure on, the row under the main row says how much is used of what runs out:

```text
Opus 5.5(high) 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d)
```

| Field | Meaning |
|---|---|
| `Opus 5.5(high)` | The model and effort of the main row's figure (see [Model tag](#model-tag)), the model written out |
| `125.3k/500k tokens (25%)` | Input tokens of main's last response (uncached, cache write and cache read) against the window Claude Code compacts at: the model's own, or a smaller one set with `autoCompactWindow` |
| `5h 13% (46m)` | How much of the 5-hour limit is **used**, and how long until it resets |
| `wk 10% (5d)` | The same for the weekly limit |

- **Color:** the context and each limit have a color of their own: green (`success`) up to 50%, yellow (`warning`) past 50%, red (`error`) past 80%, by the whole percentage shown.
- **Source:** `$.session.usage()`, the figures the status line has, read with the cost. tok-speed sends no request and reads no credentials for them. The limits are those the last response reported, so what another session or device used shows with this session's next response. The compaction window is read once per main turn, from the breakdown Claude Code counts on this machine; until it is known, the model's own window stands in.
- **Left out, never shown as zero:** the limits where the engine reports none (an API key, Bedrock, Vertex); the context after a compaction or `/clear`, until the next response; a limit past its reset time, until a response reports the new window. With neither known there is no row.
- **Time until a reset** is cut down to the unit shown (`46m`, `1h30m`, `5d`). On the band it also moves while nothing runs, once a minute.

### Session totals

From main's first figure on, the `total` row adds up the session:

```text
total        · in: 210K · cache r: 1.2M · cache w: 90K · out: 13K · ~$4.21 (opus-5.5 ~$3.90 · haiku-5.5 ~$0.2500 · other ~$0.0600)
```

| Field | Meaning |
|---|---|
| `in` | Uncached input tokens (`input_tokens`) |
| `cache r` | Cache reads (`cache_read_input_tokens`) |
| `cache w` | Cache writes (`cache_creation_input_tokens`) |
| `out` | `output_tokens`, thinking included |
| `~$` | What the session has cost so far: the `Estimated cost` that `/cost` prints |
| `( … )` | Each model's part of it, largest first, then `other` |

- **Tokens** count every request that reports usage, of the main loop and of every subagent (with a row or not), and the request of each compaction. They are the API's own counts, the same the transcript keeps.
- **Cost** is the engine's own estimate, read from `$.session.usage()`; tok-speed keeps no price table. It is priced at API rates: on a subscription (Pro, Max) it is what the same use would cost on the API, not what you pay. `~$4.21?` means the engine priced a model it has no price for at another model's rates. Money reads as `/cost` prints it: two decimals above $0.50, four up to it.
- **Per model:** tok-speed reads the cost as each request goes out and again at its stop, when the cost already holds the response. What it grew in between is the part of the model that answered, by the model's tag without effort. `other` is the rest: what the engine spends outside the requests the hooks see, such as a compaction, the terminal title and prompt suggestions it generates on its own, or work after a turn. The parts add up to the total. A part that rounds to zero is left out.
- After main's turn ends, the cost is read every 5 seconds for 30 seconds, since what the engine spends after a turn raises no event. What it spends later shows at the next request.
- **Against `/cost`:** the total matches `/cost`. Each model's part matches `/cost`'s line for that model once the engine's own side queries are off: `/cost` books a side query under the model that ran it, the row under `other`. `/cost`'s token lines can be higher than the row for the same reason, since no hook sees a side query. With the side queries turned off (`CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` and the `promptSuggestionEnabled: false` setting) and no server tool (an advisor, a web search) or aborted request, the four totals equal the sums of `/cost`'s per-model lines (checked on 2.1.332, a `/compact` included).
- A host whose `$.session.usage()` has no cost gets the token fields alone. Before main's first figure, and after `/clear` until the next one, the row does not show.

### Across resume

`run`, the session totals and the cost are kept per session in the plugin's own store, a JSON file Claude Code keeps under `~/.claude/plugins/store/`, as `{ run, in, out, cr, cw, cost: { usd, byModel }, at }` under the session id. They are written as the agents go idle, each minute while one works, and once as the session ends, and only where the band shows; a `claude -p` run writes nothing. The 200 sessions written last are kept.

- `claude --resume` and `/resume` go on from the session's figures; the time with no Claude Code process running is not counted.
- The engine restores its own cost on a resume as well (seen on 2.1.332 for the folder's last session and for an older one). tok-speed adds only the part of the stored cost that the engine does not already hold, so no cost counts twice.
- A record written by 0.6.0 or earlier, `{ run, in, out, at }`, still reads. Its `in`, main's input with the cache reads and writes merged in, goes on under `in`; `cache r` and `cache w` go on from zero; and with no part per model stored, what the session cost before shows in `other`.
- `/clear` starts the run, the totals and the cost from zero for the session that follows, as `/cost` does. A background agent still running counts on in the new session. From a session's end to main's next turn the cost is not read, since the engine may still hold the session that ended; what a background agent spends meanwhile shows under `other`. That holds where the engine restores the resumed session's cost, as 2.1.332 was seen to do on `--resume` and `/resume`; an engine that started it from zero would leave that spend out.
- A forked session starts from zero.
- A copy loaded with `--plugin-dir` has a store file of its own, apart from the installed plugin's.
- The first prompt of a session adds its stored figures in; until then, and after a plugin reload mid-turn until the next prompt, nothing is written, so a store that cannot be read never has a smaller figure written over it.
- A crash loses at most what ran since the last write, about a minute. The same session open in two terminals keeps the figures of whichever wrote last.

## Notes

- `tok/s` is measured over the whole request, as omp does. Hidden thinking streams no chunks yet counts in `output_tokens`, so timing from the first chunk would inflate the rate.
- Subagents are shown once `$.agent.list()` names them; teammates and ids it does not list (workflow agents, compaction/memory forks) get no row and no summary line. A background agent logs one summary line per run.
- Each row is cut at the band's edge with `…`, never wrapped: with N subagents running the band is up to 3 + N rows tall, and the engine scrolls it once it passes the band's `maxRows`.
- The readout hides on purpose while the band is collapsed (ctrl+x ctrl+a) and while a survey has the band; it comes back with the band. Another plugin's `AbovePrompt` hook that runs above tok-speed and does not call `next(e)` hides it too.
- The status line is used only when no attached surface draws the band. A session with both the terminal and a phone attached shows the readout in the terminal's band only: the phone and the VS Code extension draw no `AbovePrompt` band, so they get no readout while it does.
- Dim lines are transcript-only, never sent to the model. SDK hosts receive them as `ui_log` / `ui_status` messages; a plain `claude -p` run has no status row and keeps the status text in its debug log (`kept here: …`).
- What `run` leaves in: waits on a permission dialog or an MCP elicitation, and time the machine sleeps while an agent has a turn going.
- What `run` leaves out: teammates, ids `$.agent.list()` does not name, and background shells. A new background agent counts from its first figure, when it is first named. A clock read that fails can only leave time out, never add any.
- An agent the engine stops without its end reaching tok-speed stops counting when the main turn ends, and on the band also within a minute while main is idle or waits on you. A dialog or a form it left open goes with it.
- The status listens to classic events with no matcher (`PermissionRequest`, `PostToolUse`, `PostToolUseFailure`, `PermissionDenied`, `Stop`, `Elicitation`, `ElicitationResult`) and to `session.compact`. They only look, so a Bash still goes to the background with ctrl+b and streams its output; with nothing open, a tool's end costs no host call. Every wait on you shown also closes at its loop's next request, at its turn's end, once its agent is found gone, or at `/clear`, so none stays standing. A dialog or a form that the hooks beneath let through only after its loop ended, or after a `/clear`, does not show.
- Status limits:
  - After you approve a dialog, `permit <Tool>` stays until the tool ends: the only signal of the approval itself is a hook on the tool call, which would keep a Bash from going to the background. In the terminal this is the only time it shows (see [Status](#status)).
  - The dialogs of one loop are tracked as one. If two of them were open at once, the first tool's end would close `permit` while the second still waits. Parallel Bash calls were seen to ask one after another.
  - `bg n` is counted when main's turn stops; a turn ended by Esc or No has no stop, so `bg` does not show after it.
  - An `Agent` call runs in the background, so `agents n` usually shows once main has finished its turn, and `done` can show for a moment first, until the subagent's first figure gives it a row.
  - Choosing No at a permission dialog ends the turn as an answer; the row shows `stopped`, since the dialog was still open as the turn ended.
  - A server tool (an advisor, a web search) runs inside the request, while the row shows `think`.

## Layout

```text
plugins/tok-speed/
├── .claude-plugin/
│   └── plugin.json
├── hooks/
│   ├── hooks.json          # { "modules": ["./register.ts"] }
│   ├── register.ts         # turn, band, question and session hooks; picks the band or the status line
│   ├── register.test.ts    # claude plugin test plugins/tok-speed
│   ├── register-run.test.ts      # run time: turns, waits, the ticker, agents that ended unheard
│   ├── register-session.test.ts  # /clear, resume, the store, a reload
│   ├── register-limits.test.ts   # the context and limits row through the real hooks
│   ├── register-status.test.ts   # the status through the real hooks: each word, each close, pass-through
│   ├── status-hooks.ts     # permission, tool end, stop, MCP form and compaction hooks that feed the status
│   ├── agent-status.ts     # the status: what main does or waits for, and which word shows (no host calls)
│   ├── agent-status.test.ts
│   ├── run-test-rig.ts     # the scripted engine the run tests drive
│   ├── readout-upkeep.ts   # clock, cost and limits reads, drawing, the tickers, the cost reads after a turn, ending stuck agent turns
│   ├── session-totals.ts   # loading and writing the session's run, token and cost totals
│   ├── session-cost.ts     # the session's cost from the engine's ledger, and each model's part (no host calls)
│   ├── session-cost.test.ts
│   ├── session-limits.ts   # how full the context and the rate-limit windows are, and what to leave out (no host calls)
│   ├── session-limits.test.ts
│   ├── state.ts            # session figures and subagent records (no host calls)
│   ├── run-clock.ts        # the run clock: busy while any loop has a turn going (no host calls)
│   ├── run-clock.test.ts
│   ├── run-record.ts       # the stored record and which records to trim (no host calls)
│   ├── run-record.test.ts
│   ├── state.test.ts
│   ├── readout.ts          # the readout as status / model / effort / limit / text spans, and its one-line form
│   ├── readout.test.ts
│   ├── band.tsx            # the colored rows drawn above the prompt
│   ├── band.test.tsx
│   ├── meter.ts            # per-request timing over a step stream (no host calls)
│   ├── meter.test.ts
│   ├── format.ts           # timestamp / token / seconds / duration / money / model-tag / effort formatting
│   └── format.test.ts
├── tsconfig.json           # extends the types Claude Code lays in .claude-plugin/types/
├── CHANGELOG.md
└── README.md
```

## Development

```bash
claude plugin validate plugins/tok-speed
claude plugin test plugins/tok-speed
claude --plugin-dir plugins/tok-speed   # load from disk, hot-reloads on save
```
