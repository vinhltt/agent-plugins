# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.14.1] - 2026-12-27

### Changed

- README: the marketplace version badge reads `metadata.version` from `marketplace.json` on `main`, so it no longer goes stale between releases.
- Marketplace: `homepage` links of the first-party plugins point to the `main` branch.

### Fixed

- README: the plugin tables and the category list name every plugin in the marketplace; `document-converter`, `efcore`, `plugins-toolkit` and `research-toolkit` were missing.

## [1.14.0] - 2026-12-25

### Added

- tok-speed: a row under the main row says how much is used of what runs out: `Opus 5.5(high) 125.3k/500k tokens (25%)  ⌛ 5h 13% (46m)  wk 10% (5d)`. It names the model and effort, the context used against the window Claude Code compacts at (the model's own, or a smaller `autoCompactWindow`), then what is used of the 5-hour and weekly limits and how long until each resets. The context and each limit have a color of their own: green up to 50%, yellow past 50%, red past 80%.
- tok-speed: the figures come from `$.session.usage()`, with no request of its own. What is not known is left out, never shown as zero: the limits off a subscription, the context after a compaction or `/clear`, a limit past its reset. The time until a reset moves once a minute on the band while nothing runs.

### Changed

- tok-speed v0.8.0: the band is one row taller once the engine reports a context or a limit; on the plain status line the context and limits join the main readout by ` · `, ahead of the totals. The other rows and the transcript log lines are unchanged.
- Marketplace + README: tok-speed description names the context and the limits.

## [1.13.1] - 2026-12-24

### Changed

- plugins-toolkit 1.4.1: plugin-bump no longer counts files under a plugin's `scripts/chunks/` (bundler chunks with hashed names) toward the bump level, so a bundle rebuild bumps patch instead of a false major.

## [1.13.0] - 2026-11-28

### Added

- tok-speed: a `total` row under the main row adds up the session: `in` (uncached input), `cache r`, `cache w` and `out`, over every request of the main loop and of every subagent and over each compaction's request, then `~$` with what the session cost as `/cost` estimates it, and each model's part in parentheses, largest first, with `other` for what the engine spent outside the requests the hooks see (`~$4.21 (opus-5.5 ~$3.90 · haiku-5.5 ~$0.2500 · other ~$0.0600)`). Money reads as `/cost` prints it.
- tok-speed: the cost is read at each request's send and stop, at main's turn end, from `session.measure`, and every 5s for 30s after main's turn, since what the engine spends after a turn raises no event.

### Changed

- tok-speed v0.7.0: the main row ends at `run`; `in`/`out` move to the `total` row, where `in` is now the uncached input alone. On the plain status line the totals join the main readout by ` · `. The stored record per session adds the cache counts and the cost; a record of 0.6.0 or earlier still reads. On a resume only the part of the stored cost the engine does not already hold is added, and `/clear` starts the cost from zero, as `/cost` does. Transcript log lines are unchanged.
- Marketplace + README: tok-speed description names the session totals and cost.

## [1.12.0] - 2026-11-27

### Added

- tok-speed: the main row leads with a status, one word for what the main agent is doing or waiting for: `ask`, `plan`, `mcp` or `permit <Tool>` when something waits on you, else `think`, the tool its response called, `agents n`, `bg n` or `compact`, then `done`, `error` or `stopped` once its turn ends. It is colored by group, with what needs you drawn inverse. In the terminal an open dialog hides the band, so `permit` shows only after you approve, until the tool ends.
- tok-speed: hooks on `PermissionRequest`, `PostToolUse`, `PostToolUseFailure`, `PermissionDenied`, `Stop`, `Elicitation`, `ElicitationResult` and `session.compact` feed the status. None has a matcher and all only look, so a Bash still goes to the background with ctrl+b and streams its output.

### Changed

- tok-speed v0.6.0: on the band the status takes the place of the `tok-speed: ` prefix in a 12-cell slot, so `tok/s` stands still as the word changes; the plain status line leads with it, unpadded. The main row shows from main's first request on. Transcript log lines are unchanged.
- Marketplace + README: tok-speed description says what the main agent is doing.

## [1.11.0] - 2026-11-26

### Added

- tok-speed: the main readout shows `run`, how long agents have run this session: the time any loop had a turn going, counted once across agents running at once and without the time a question or a plan approval waits on you. On the band it moves each second while an agent works and stands still while all are idle.
- tok-speed: each subagent row ends with how long its current run has gone, from zero at each new run.
- tok-speed: run time and token totals are kept per session in the plugin store and carry across `--resume`, `/resume` and a plugin reload; `/clear` starts them from zero.

### Changed

- tok-speed v0.5.0: on the plain status line the main readout and each subagent are now apart by `│`, since `·` parts the fields inside each; `in`/`out` carry across a resume and start from zero at `/clear`. Transcript log lines are unchanged.
- tok-speed now requires Claude Code 2.1.332 or later (was 2.1.322), for the plugin store and the timers the run time uses.
- Marketplace + README: tok-speed description mentions the run time and that it carries across resume.

## [1.10.0] - 2026-11-13

### Added

- tok-speed: the readout moves to the band above the prompt on the terminal and the desktop app, with the model name in blue and the effort in gray; each running subagent gets a row of its own under the main one, cut at the band's edge instead of wrapped.
- tok-speed: the model tag shows the effort the request asked for, `[<model>(<effort>)]` (a level as named, a token budget shortened like `32K`, the model alone when the request has none).

### Changed

- tok-speed v0.4.0: the status line is now the fallback for hosts that draw no band (`claude -p`, the SDK), one plain line as before plus the effort tag; the exact figure keeps the request's effort only while the model that answered is the model the request named. Transcript log lines are unchanged.
- Marketplace + README: tok-speed description mentions the band above the prompt and the model and effort tag.

## [1.9.0] - 2026-10-27

### Added

- tok-speed: the status line tags each figure with the model that produced it, `[<family>-<version>]` (e.g. `[opus-5.5]`), on the main readout and on every running subagent segment; ids from the direct API, Vertex and Bedrock are shortened by one generic rule.

### Changed

- tok-speed v0.3.0: the exact figure is tagged with the model the API reports (`usage.model`), a live estimate with the model the request names; a request that fails mid-stream restores the previous figure together with its tag. Transcript log lines are unchanged.
- Marketplace + README: tok-speed description mentions the model tag.

## [1.8.0] - 2026-10-26

### Added

- tok-speed: status line shows one `<label> <tok/s>` segment per running subagent after the main readout (live while streaming, exact after each request), and each subagent run ends with one dim summary line in the main transcript (requests, tokens, wall-clock time, tok/s).

### Changed

- tok-speed v0.2.0: per-request measuring is shared between the main loop and subagents; the main log line and status text are unchanged, and a request that fails or is abandoned mid-stream no longer leaves a live estimate on the status line.
- Marketplace + README: tok-speed description mentions subagent speed.

## [1.7.0] - 2026-10-22

### Added

- document-converter: xlsx-to-csv regression tests for auto-detect path mapping and CLI wiring (POSIX + Windows path math), runnable with stdlib Python.

### Changed

- document-converter v0.2.0: xlsx-to-csv auto-detect writes output beside the input folder (file input -> sibling `{parent}_CSV_AI`, directory input -> sibling `{dir}_CSV_AI`) instead of scanning from the filesystem root; inputs at a drive/filesystem root are rejected with a clear error.
- document-converter: xlsx-to-csv `--target-dir` is honored without `--source-dir` and must be a single folder name; input paths are no longer resolved through symlinks; read/write failures are counted and the script exits 1 when any conversion failed.
- document-converter: earlier xlsx-to-csv versions could write converted CSV copies under `<drive>:\_CSV_AI` (Windows) or `/_CSV_AI` (POSIX when run as root); delete those folders, they contain copies of your spreadsheet data.

## [1.6.0] - 2026-10-18

### Added

- tok-speed: new plugin v0.1.0 that logs one transcript line per main-loop model request (delta, input/output tokens, duration, TTFT, tok/s) and pins the latest tok/s with session token totals under the prompt.
- Marketplace: register `tok-speed` plugin under `productivity` category.

### Changed

- Skills/agent-plugins-changelog: track the skill changelog as `CHANGELOG.md` in git so its filename casing matches the file on disk.

## [1.5.0] - 2026-06-03

### Added

- diagram-toolkit: new plugin v0.1.0 shipping excalidraw skill v1.2.3 for Excalidraw diagrams, MCP canvas workflow, one-command file renderer setup, local SVG layout guidance, and file-based PNG rendering.
- Marketplace: register `diagram-toolkit` plugin under `development` category.

## [1.4.1] - 2026-05-31

### Changed

- cc-toolkit: cc-ask skill now declares `context: fork` + `agent: claude-code-guide` frontmatter for direct agent routing;

## [1.4.0] - 2026-05-30

### Added

- backlog-tools: new plugin — converts Markdown to Backlog wiki format with a regex-based pipeline
- plugins-toolkit v1.4.0: add `lib/agent-frontmatter.ts` with pure `reconcileAgentVersion` + `readAgentVersion`, extracted from the cascade writer so frontmatter version logic is unit-testable without a filesystem

### Changed

- plugins-toolkit v1.4.0: consolidate agent/command frontmatter to a single metadata-first version field, removing the stale top-level line plugin-bump previously injected; verify now reads agent/command version through the shared reconcile precedence so the verifier can never drift from the writer; malformed/unterminated-frontmatter errors are annotated with the offending file path during multi-component bumps

## [1.3.3] - 2026-05-22

### Added

- plugins-toolkit v1.3.0: plugin-bump skill v1.3.0 — multi-format manifest support, auto-create `.codex-plugin/` and `.cursor-plugin/` manifests from `.claude-plugin/` anchor when missing, cascade same semver across all 3 formats; verify check (a) now validates version across every discovered manifest with per-format failure reasons; cascade exposes `manifestsUpdated`; dry-run output and run logs surface per-manifest existence/willCreate/bumped formats

## [1.3.2] - 2026-05-22

### Changed

- gh-community v0.8.0: create-issue skill v0.2.0 — add file-based input mode (parse .md brainstorm/phase/plan docs into structured issues), GitHub MCP detection with gh CLI fallback, repo auto-detect from input file's git context (handles nested repos), adaptive section mapping, priority/status frontmatter → labels, `--auto` and `--dry-run` flags; `--repo` flag now optional

## [1.3.1] - 2026-05-21

### Changed

- plugins-toolkit/plugin-bump 1.2.8: drop per-skill version numbers from changelog bullet format rules (versions now tracked solely in component frontmatter, not duplicated in bullet text)

## [1.3.0] - 2026-05-21

### Added

- efcore: new plugin v0.1.0 shipping linq-ef skill v0.1.0 — Entity Framework Core LINQ best practices with progressive-disclosure references (query-patterns, performance, anti-patterns, change-tracking, bulk-operations, query-translation, advanced-patterns, testing) for EF Core 8/9/10
- Marketplace: register `efcore` plugin under `development` category

## [1.2.6] - 2026-05-19

### Added

- Marketplace: register `csharp-lsp` plugin (git-subdir → claude-plugins-official) — C# language server (OmniSharp/Roslyn) for .NET code intelligence; listed under `development` category in README

## [1.2.5] - 2026-05-19

### Added

- document-converter: new plugin shipping xlsx-to-csv skill v0.1.0 — converts XLSX files to CSV with auto-detect source/target directory naming, multi-sheet support, and UTF-8 BOM encoding

## [1.2.4] - 2026-05-19

### Changed

- plugins-toolkit/plugin-bump v1.2.7: expand Post-run section to numbered checklist with explicit placeholder-check step before staging files

## [1.2.3] - 2026-05-19

### Changed

- plugins-toolkit/plugin-bump 1.2.6: require changelog bullets to include bumped component version; add bad/good format examples

## [1.2.2] - 2026-05-13

### Changed

- plugins-toolkit/plugin-bump: added `expandSkillSubdirPaths()` — any file changed under `skills/<n>/` (scripts/, tests/, references/, etc.) now auto-cascades to `skills/<n>/SKILL.md`; updated `run.ts` to use expansion with cascade logging in dry-run output; added unit tests; updated SKILL.md docs

## [1.2.1] - 2026-05-12

### Changed

- Skills/skill-bump: add `gitDiffStagedNameStatus` to `git-helpers.ts`; merge committed + staged entries in `collectDiff` with severity-based conflict resolution (D > A/R/C > M)

## [1.2.0] - 2026-05-12

### Changed

- Skills/skill-bump: merge committed + staged diff entries (`gitDiffStagedNameStatus` added to `git-helpers.ts`); most-severe-status wins on path collision
- plugins-toolkit/plugin-bump: parity with Skills/skill-bump — staged diff support in `collect-diff-data.ts` and `git-helpers.ts`
- research-toolkit/researcher: added `research`, `context7-cli`, `find-docs` to skills list; migrated version field from `metadata.version` to top-level `version` frontmatter

### Removed

- research-toolkit: removed `manifest.json` snapshot file

## [1.1.0] - 2026-05-11

### Changed

- plugins-toolkit/plugin-bump: consolidated manifest logic into run workflow (parity with v1.0.0 `Skills/skill-bump` refactor); simplified `verify.ts` and `run.ts`; minor updates to `collect-diff-data.ts`, `default-excludes.ts`, and test suite
- plugins-toolkit: bumped plugin version and added plugin-internal CHANGELOG

### Removed

- plugins-toolkit/plugin-bump: removed standalone `scripts/manifest.ts`, `tests/manifest.test.ts`, and stale `manifest.json` snapshot (internal refactor; no marketplace-consumer API affected — bump kept at minor per explicit override of deterministic D=major rule)

## [1.0.0] - 2026-05-11

### Changed

- Skills/skill-bump: consolidated manifest logic into run workflow; simplified `verify.ts` and `run.ts`; minor updates to `collect-diff-data.ts`, `default-excludes.ts`, and test suite

### Removed

- Skills/agent-plugins-changelog: removed stale `manifest.json` snapshot file
- Skills/skill-bump: removed standalone `scripts/manifest.ts` module and `tests/manifest.test.ts` (manifest logic consolidated)

## [0.10.1] - 2026-05-10

### Changed

- research-toolkit/docs-seeker: route library docs via `ctx7` CLI (delegates to `context7-cli` skill) instead of context7 MCP tools; trim verbose example workflows
- research-toolkit: README documents context7-cli dependency and GitHub MCP optional fallback

### Added

- research-toolkit: per-plugin `CHANGELOG.md` and `manifest.json` tracking files

## [0.10.0] - 2026-05-10

### Added

- plugins-toolkit: new plugin - tooling for Claude Code plugin authors; ships `plugin-bump` skill (per-plugin semver bumper; auto-derives bump level from git diff; cascades version to changed skills/agents/commands/hooks; generates CHANGELOG.md + manifest.json; verifies via 5-check DoD)
- General: added `.gitignore`

### Changed

- Marketplace: added `plugins-toolkit` entry

## [0.9.1] - 2026-05-07

### Changed

- Skills/agent-plugins-changelog: updated SKILL.md, changelog.md, manifest.json, and check-skill-versions.ts

## [0.9.0] - 2026-05-07

### Added

- research-toolkit: new plugin - deep research toolkit bundling `docs-seeker` skill (routes doc queries across context7 MCP → GitHub MCP → WebFetch/WebSearch), `research` skill (technical investigation, architecture analysis, solution design), and `researcher` agent (multi-source research reports; Haiku model)

### Changed

- Marketplace: added `research-toolkit` entry

## [0.8.1] - 2026-05-05

### Changed

- Skills/agent-plugins-changelog: updated SKILL.md, changelog.md, and manifest.json
- Marketplace: updated marketplace.json

## [0.8.0] - 2026-05-04

### Added

- cc-toolkit: new plugin - Claude Code utility toolkit; initial skill `cc-ask` routes Claude Code / Agent SDK / Anthropic API questions to the built-in `claude-code-guide` agent; thin router (no pre-processing, verbatim relay); designed to grow with more CC-related skills (settings, hooks, MCP, etc.)

### Changed

- Marketplace: added `cc-toolkit` entry

## [0.7.0] - 2026-05-03

### Added

- gh-community/create-issue: new skill - capture brainstormed ideas as GitHub issues via `gh` CLI on configurable `--repo`; pre-flight `gh auth status` (no token handling); fixed 4-section body template (Summary / Use Case / Proposed Behavior / Open Questions); fail-fast on missing CLI, failed auth, unknown label, or 404 repo

## [0.6.0] - 2026-05-03

### Added

- gh-community: new plugin - topic-organized refactor of gh-cli from `github/awesome-copilot`; slim SKILL.md with decision tree + `references/` split by feature area (auth, repos, issues, PRs, releases, workflows, secrets, api-search, extras)
- gh-official: new internal plugin - upstream mirror of `github/awesome-copilot/skills/gh-cli`; auto-synced staging area (not published to marketplace); reference source for gh-community refactor

### Changed

- Marketplace: added `gh-community` entry
- scripts/ts: updated `sync.config.json` to include gh-official upstream sync

## [0.5.0] - 2026-05-03

### Added

- scripts/ts: new shared plugin sync runner - generic Bun-native sync script (`sync.ts`) with config (`sync.config.json`) that pulls plugin source files from upstream GitHub repos; replaces the plugin-specific sync.ts previously bundled inside context7-cli

### Changed

- context7-cli: extracted `sync.ts` to `scripts/ts/`; updated `.sync-manifest.json`

## [0.4.2] - 2026-05-02

### Added

- Marketplace: added `vercel-labs` plugin - curated skills from Vercel Labs, bundles `find-skills` for discovering and installing agent skills from the open agent-skills ecosystem

## [0.4.1] - 2026-05-02

### Added

- Marketplace: added `langfuse` plugin - LLM observability platform integration for querying traces, scores, sessions, and prompts via CLI; official skill from Langfuse

## [0.4.0] - 2026-05-02

### Added

- Skills/skill-bump: new skill - deterministic per-skill CHANGELOG.md + manifest.json generator; bumps SKILL.md version; includes scripts (bump-rules, changelog-writer, collect-diff-data, manifest, verify, run), lib helpers (changelog-helpers, default-excludes, frontmatter, git-helpers, known-abort), and full test suite (9 test files)
- Marketplace: added `document-skills` plugin - document processing suite for Excel (xlsx), Word (docx), PowerPoint (pptx), and PDF via official Anthropic skills repo

## [0.3.0] - 2026-05-01

### Added

- context7-cli: new plugin - Context7 CLI tooling bundling `ctx7-cli` and `find-docs` skills from upstash/context7
  - `skills/context7-cli`: ctx7 CLI integration for library docs lookup and skill management via the ctx7 CLI
  - `skills/find-docs`: up-to-date documentation retrieval for libraries, frameworks, and SDKs

### Changed

- Marketplace: added `context7-cli` plugin entry

## [0.2.2] - 2026-04-30

### Added

- Marketplace
  - `code-simplifier`, `claude-code-setup`, `skill-creator`, `plugin-dev`, `hookify`, `pyright-lsp`, `typescript-lsp`, `pr-review-toolkit`, `claude-md-management`, `code-review`, `commit-commands`, `security-guidance`, `session-report`: individual `git-subdir` entries from `anthropics/claude-plugins-official`
  - `context7-plugin`: Upstash Context7 MCP via `git-subdir`
  - `chrome-devtools-mcp`: Chrome DevTools MCP via `url` source pinned to SHA `a1612be8`

### Removed

- Marketplace: `claude-plugins-official` aggregate reference (superseded by individual subdir entries)

## [0.2.1] - 2026-04-30

### Changed

- Marketplace: added `$schema`, moved `description` to top level in `.claude-plugin/marketplace.json`

## [0.2.0] - 2026-04-30

### Added

- General: initial repo config (`.agent-plugins.json`, `.claude/settings.json`)
- Marketplace: initial marketplace definition (`.claude-plugin/marketplace.json`)
- Skills/agent-plugins-changelog
  - `SKILL.md`: skill definition for deterministic Keep-a-Changelog generation
  - `scripts/collect-diff-data.ts`: staged diff collection and group classification
  - `scripts/manifest.ts`: checksum-based manifest compute and compare
  - `scripts/verify.ts`: 5-check verification gate for release consistency
  - `scripts/checks/*`: modular check implementations (changelog header, cross-consistency, marketplace version, plugin versions, skill versions)
  - `scripts/tests/*`: test suite covering collect-diff-data, manifest, and verify
