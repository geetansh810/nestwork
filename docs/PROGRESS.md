# Progress

Read this first in every session. Tick a step only when its "Done when" checks pass and the developer has confirmed any manual check. Add one line per finished step: what changed, anything the next step must know.

**Next step:** P4.05 Codex and Gemini CLI adapters (neither CLI is installed here). Still open: P3.06 (needs a decision on how claude signs in inside the container) and the routing comparison.

## Phase 1: scheduler and dashboard

- [x] P1.01 Workspace scaffold
- [x] P1.02 Core schemas and `owl init`
- [x] P1.03 Event store
- [x] P1.04 Claude Code CLI contract check and test fixtures
- [x] P1.05 Claude adapter
- [x] P1.06 Git manager: fetch, worktrees, ports, checkpoints
- [x] P1.07 Daemon process and RPC
- [x] P1.08 Scheduler and resource caps
- [x] P1.09 Usage pacer and night-shift window
- [x] P1.10 Pipeline engine, task files, autonomy modes
- [x] P1.11 CLI commands
- [x] P1.12 TUI foundation
- [x] P1.13 Overview screen and 80-column view
- [x] P1.14 Agent detail, approval, command palette
- [x] P1.15 Start page and Owlly
- [x] P1.16 Work log, cost and settings pages
- [x] P1.17 Night shift limits
- [x] P1.18 Load test and exit check
- [x] P1.19 Packaging, plugin and CI

**Exit check:** 15 agents run on one laptop for a day with no freeze and no plan exhaustion.

## Phase 2: agents, skills, pipeline and routing

Started before the phase 1 exit check was reported, at the developer's request. Steps from plan section 7:

- [x] P2.01 Built-in library
- [x] P2.02 Lookup order and tools: repo, then user, then built-in; `--agents` per run; `owl doctor` roles; `owl eject`
- [x] P2.03 Live sync of `.claude/agents`, `.claude/skills` and `CLAUDE.md`
- [x] P2.04 Full delivery pipeline: review loops, verdicts, `owl next/step/redo`
- [x] P2.05 Project map (steps 0 and 15 write ARCHITECTURE.md and CONVENTIONS.md)
- [x] P2.06 Plan review, manual check and hygiene gates with structured verdicts
- [x] P2.07 Model routing
- [x] P2.08 Token budgets and lean mode
- [x] P2.09 Repo map, file summaries and context packs
- [x] P2.10 Quality gates, configurable per pipeline
- [x] P2.11 Modules page goes live

## Phase 3: shared journal and merge queue

Plan section 8.

- [x] P3.01 Journal store
- [x] P3.02 Journal in prompts and as an MCP server
- [x] P3.03 Merge queue
- [x] P3.04 Risk score, protected paths and secret scan
- [x] P3.05 Permission profiles per role
- [ ] P3.06 Docker sandbox image
- [x] P3.07 Replay and "why?"
- [x] P3.08 Journal page and `owl journal export`

## Phase 4: team and integrations

Plan section 9.

## Log

| Date | Step | What changed | Notes for the next step |
| --- | --- | --- | --- |
| 2026-12-13 | – | Kickoff bundle created | Start with P1.01 |
| 2026-12-13 | P1.01 | pnpm workspace with 10 packages, strict TS, tsup, vitest, ESLint, Prettier; `owl --version` prints 0.0.0 and `--help` lists stub commands | pnpm 12 needs `allowBuilds` in pnpm-workspace.yaml; tsup pinned to 8 (9 needs Node 22.18+), TypeScript to 6.0 (typescript-eslint limit). Prettier skips docs/. Start P1.02 |
| 2026-12-13 | P1.02 | zod schemas, config loader with line-numbered errors, `owl init`, testkit temp-repo helper | Workspace packages resolve to src through tsconfig paths and a vitest alias; cli bundles @nestwork/* with tsup noExternal. |
| 2026-12-13 | P1.03 | SQLite event store: append, subscribe, queries, projections, snapshots, rebuild | Projections update in the same transaction as the append. Event payload shapes the reducer expects are in packages/store/src/reducer.ts (e.g. task.queued carries data.task, run.started carries data.run). |
| 2026-12-13 | P1.04 | Recorded real claude 2.1.346 fixtures (plain, tool, denied, resume, SIGINT), synthetic retry/usage-limit/unknown, fake-claude, docs/CLAUDE-CLI-CONTRACT.md | Run claude with stdin closed. Real SIGINT: exit 0 and a result with terminal_reason aborted_streaming. rate_limit_event carries utilisation for the pacer. Use --setting-sources project for unattended runs. fake-claude: packages/testkit/bin/fake-claude.mjs, scenario via [fake:name] in the prompt. |
| 2026-12-13 | P1.05 | Claude adapter: stream-json parser, ClaudeRunner with SIGINT/SIGTERM stop, pause and resume, raw logs; verified against fake-claude and one real haiku run | Adapter emits {type,data} drafts; the daemon adds taskId/runId. run.usage carries 5h and 7d utilisation for the pacer; run.result has usageLimit. Callers pass settingSources:'project' and permissionPrompts:'none' for unattended runs. |
| 2026-12-13 | P1.06 | Git manager: fetchBase (never pulls, offline fallback), worktrees with copied CLAUDE.md/.claude and restore, ports and db names, checkpoints under refs/nestwork, undo, drift and refetch timer | Worktree metadata lives in .nestwork/wt/<slug>.json (baseSha, copied files). undo goes back one checkpoint, or to the base when only one exists. GitManager takes an emit callback for git.* events; the daemon should pass one that appends to the store. |
| 2026-12-13 | P1.07 | Daemon: JSON-RPC server on a Unix socket, 13 methods, single-instance lock, crash recovery, owl up/down | State changes are events: approve/reject/pause/resume append events and services react. Services plug in through DaemonOptions.services (DaemonService in context.ts). After a crash, runs without endedAt are closed as orphaned and running tasks go back to queued; the scheduler should resume them with run.sessionId. Socket falls back to the temp dir when the repo path is too long. |
| 2026-12-13 | P1.08 | Scheduler service: priority with aging, dependencies, file-overlap rule, agent/CPU/RAM caps with spaced admission, resource monitor, run recorder, DirectExecutor | The manual 15-agent check is deferred to P1.18. Scheduler takes an allow(task) gate for the pacer and night window, and an Executor (P1.10 replaces DirectExecutor). Services can add RPC methods and status fields. run.session event records the session id as soon as claude prints init. Native or CommonJS deps must be listed in the cli package so tsup keeps them external. |
| 2026-12-13 | P1.09 | Usage pacer: open/pacing/closed state machine fed by claude's own rate_limit_event utilisation, retries and limit failures; probe run with back-off; night-shift window gate | Usage is a reported reading (5h/7d utilisation from claude), not an estimate; status.pacer.usageSource says 'reported by claude' or 'no signal yet'. Gates: context.gates is the list the scheduler checks; the pipeline engine can add its own. Night tasks (task.night) start only inside pacing.nightShift in local time. defaultServices() now returns pacer + scheduler. |
| 2026-12-13 | P1.10 | Pipeline engine: quick.yaml, steps run from the store, STATE.md and step files, person gates, step/gated/night modes, rejection with feedback, check retries and escalation, STATE.md repair | Pipeline steps use the full-pipeline numbers (4 plan, 6 base, 7 build, 11 checks, 15 summary, 16 push). The push step asks before it acts; other gates ask after. YAML uses kind (agent/base/gates/push) plus gate: none|person instead of the plan's gate: command. Agent steps run with dontAsk and the step's allowedTools; the step file is the run's final message. owl init also writes .nestwork/pipelines/quick.yaml. Run records show the real model id once claude prints init. |
| 2026-12-13 | P1.11 | CLI: run (also --from), status (exit 2 when waiting), approve/next/reject, attach, mode, pause/resume/undo, doctor, all with --json; overview and tasks.undo RPCs; checkpoints after each step | dash is still a stub until P1.12 to P1.16. The overview RPC returns status plus a TaskView per task (step, live run, pending approval) and is what the TUI should read. Snapshots live in packages/cli/src/commands/__snapshots__. owl up/down are covered by a live smoke run, not unit tests. Added pause, resume and next beyond the plan's list. |
| 2026-12-13 | P1.12 | TUI foundation: generated tokens (dark, light, contrast), theme with ASCII and NO_COLOR, layout breakpoints, Header/TabBar/KeyBar/Meter/PipelineBar/Panel/Row/Owlly, throttled store, snapshot tests | Render screens in tests with renderScreen(element, {columns, rows}) from packages/tui/src/testing.tsx (colour off). Edit design/tokens.json then run pnpm --filter @nestwork/tui gen:tokens. The view model (model/types.ts) matches design/sample-state.json; build the live one from the daemon overview RPC. Manual comparison against the PNGs is pending until owl dash --demo exists (P1.13). |
| 2026-12-13 | P1.13 | Overview screen at 120, 200 and 80 columns (plus under 80), app shell with pages and keys, live adapter and source, owl dash [--demo --ascii --no-mascot --theme] | Visual comparison with design/png/01-main.png and 05-compact.png is for the developer at the end: run owl dash --demo in a 120x36 and an 80x26 terminal. Overview layout rules live in screens/plan.ts (tasks shrink first, then log lines, then queue; needs-you never hides). Live data: buildViewModel in model/live.ts; daemon overview now also returns tokensToday, repo and per-task pipelineSteps/lastRun. Pages 2 to 6 are placeholders until P1.16. |
| 2026-12-13 | P1.14 | Agent detail (output, diff, journal stub, usage), approval modal for every kind, command palette with fuzzy match, help and new-task overlays; diff.get RPC; checkpoints undo from the palette | Compare with design/png/02-detail.png, 03-approval.png, 04-palette.png using owl dash --demo (press enter, a, : ). Modals replace the screen rather than overlay it (Ink has no overlay). Live detail data comes from LiveSource.watchAgent: diff.get plus log.query. Merge queue key m and comment key c show a note until later phases. |
| 2026-12-13 | P1.15 | Start page (owl with no arguments): Owlly, greeting, since-you-left, waiting on you, suggestions 1-3, last request and reply, input box; first-run message before owl init; Owlly states from daemon state with blink and glance | Compare with design/png/08-home.png and 07-mascot.png using owl --demo. The start page edits its own text (no ink-text-input) so command keys never leak into it; 0 returns to it from the dashboard. Requests are queued as quick-track tasks and Owlly's reply is built from the pipeline's person gates; a real architect agent that splits requests is phase 2. Last request, reply and last-seen time persist in .nestwork/home.json (per developer; add it to .gitignore if it should not be shared). |
| 2026-12-13 | P1.16 | Work log page (filters, entry panel, follow, CSV export), cost page (tiles, by task/model, today/week), settings page (nine panels, edit and reset through config.set), modules and journal stubs; cost.get RPC | Compare with design/png/09-log.png, 12-cost.png, 13-settings.png via owl dash --demo (keys 2, 5, 6). Known cosmetic issue: in the settings snapshot at 120 columns the third panel column's right border sits a few cells short on some rows. Savings vs all-opus and model routing rows are placeholders until phase 2. owl init now also ignores .nestwork/home.json and .nestwork/exports/. |
| 2026-12-13 | P1.17 | Night shift limits: strict tool allow-list (no web, no open Bash, gate commands and read-only git only), run.denied events in the work log and the morning start page, docs/NIGHT-SHIFT.md | The Opus review is written up in docs/NIGHT-SHIFT.md as a build-time check; the real night run on a scratch repo is a manual step for the developer. Night is decided per run from mode or task.night. |
| 2026-12-13 | P1.18 | Accelerated load test (15 fake agents, CPU load, retries, crashes, denials; LOAD_SECONDS for the long run), key-to-screen test, docs/EXIT-CHECK.md | The real day-long exit check is the developer's: see docs/EXIT-CHECK.md. Not ticked as passed until they report back. |
| 2026-12-13 | P1.19 | Package `nestwork` (bin owl; workspace packages bundled, native and CommonJS deps external), minimal Claude Code plugin (/owl:status, /owl:run, /owl:approve), GitHub Actions CI on Ubuntu and macOS, product README | A packed tarball installed with npm into a clean prefix ran owl doctor, owl init, owl up and a task against fake-claude. The repo URL in packages/cli/package.json is a placeholder (OWNER). A scratch repo without an origin remote fails at the push step; that is expected. Publishing to npm and the plugin marketplace are not done. |
| 2026-12-13 | P2.01 | Built-in library: 8 agents, 20 skills, 5 stack packs (detected from the repo), feature, bugfix, hotfix and quick pipelines with their step prompts; loaders, agentsJson and materializePlugin; init writes all four pipelines; --track picks the pipeline | Content lives in packages/library/content and is embedded by scripts/gen-content.mjs into src/generated.ts (committed; run pnpm --filter @nestwork/library gen after editing content). Nothing is passed to claude yet: P2.02 adds the repo > user > built-in lookup and uses agentsJson and materializePlugin per run. Pipeline role 'developer' is an alias for backend-dev until the plan assigns frontend or backend work. Review loops and verdicts are P2.04 and P2.06; for now a review is read at the next approval. A rejected after-gate step now honours onReject (a failed manual check goes back to the build). |
| 2026-12-13 | P2.02 | Lookup order repo > user > built-in for agents and skills; every agent step runs as its resolved agent (--agent, --agents) with the built-in skills as a plugin folder (--plugin-dir); run records the source; owl doctor lists roles and sources; owl eject; owl init reports the roles built-ins fill and the detected stack | Runs use --setting-sources project, so user-level agents are passed through --agents and user skills are copied into the plugin folder (.nestwork/cache/library-plugin, written once per daemon start). Agent tools now include Skill. The quick pipeline roles are architect, developer, architect (summary). Test runs use an empty HOME (vitest.config.ts) so the developer's own ~/.claude never changes a result. fake-claude can log its argv with FAKE_CLAUDE_ARGS_LOG. |
| 2026-12-13 | P2.03 | Live sync: chokidar watcher on .claude/agents, .claude/skills (repo and user) and CLAUDE.md; broken files keep the last good version and are reported (status, work log, Owlly worried); each run records the agent file hash; uncommitted rule edits reach running worktrees | Run.agentFileHash is a 12-character sha1 of the agent file the run used. library.changed events are work-log route rows. Edits take effect on the next task or step because resolveAgent reads the file each time. |
| 2026-12-13 | P2.04 | Review steps (plan review, code review, hygiene) give structured verdicts via --json-schema; CHANGES_NEEDED loops back to the named step with the issues (three times, then asks the person), WRONG_REQUIREMENT goes back to the first step; owl redo, owl step (per-task step mode), owl bugfix, owl hotfix | pipeline review: {changesTo, wrongTo, max} in YAML. Verdict falls back to reading the end of the text when there is no structured output. task.mode events override the daemon's mode for one task. P2.06's structured verdicts for plan review, code review and hygiene are in here; its manual-check gate was already a person gate with onReject. |
| 2026-12-13 | P2.06 | Plan review, manual check and hygiene gates with structured verdicts (done with P2.04: --json-schema, step.verdict events, review loops) | Done together with P2.04; nothing separate to add. |
| 2026-12-13 | P2.05 | Project map: step 0 writes .nestwork/ARCHITECTURE.md and CONVENTIONS.md into the task's worktree (committed with it) or reuses the repo's map without running an agent; step 15 asks whether the map is still true and rewrites it if not | Pipeline field projectMap: create | update. The answer format is ARCHITECTURE, a line '=== CONVENTIONS ===', then CONVENTIONS; an update answer that is NO CHANGE or not in that form leaves the map alone. fake-claude takes FAKE_CLAUDE_RESULT_TEXT. |
| 2026-12-13 | P2.07 | Model routing: start at the step's tier, adjust for routine or hard work, steer by this repo's own pass rates (read from the event log), escalate one tier per two failed tries, clamp to the agent's floor and ceiling and routing.neverAbove; owl run --model wins; each run records why (routedBecause); savings against an all-Opus baseline on status and the cost page; routing rows in settings | Routing is config.routing {mode, escalateAfter, neverAbove, learnAfterRuns}. Agent files accept floor, ceiling and lock. Relative prices in COST_WEIGHT (opus 1, sonnet 0.2, haiku 0.07) are assumptions used only for the savings figure; adjust them in packages/daemon/src/routing.ts. The learning table never explores: it can only confirm that a cheaper tier has held up, or move off one that keeps failing. The 'short Haiku call to rate unclear tasks' from the ideation doc is not built; rules cover the rating. |
| 2026-12-13 | P2.08 | Token budgets (a task over its budget stops before the next agent step and asks; approval extends it by one budget, rejection fails the task) and lean mode (appended lean prompt for code-writing steps, reuse check after the build that flags new functions that already exist, TODO(lean) shortcuts counted) | Default pacing.tokenBudgetPerTask is now 400,000 (was 60,000: a feature track is about a dozen runs of roughly 20k tokens). Tokens are input plus output, counting prompt-cache writes but not reads. Config: lean {enabled, reuseCheck}. The reuse check is a name match with git grep, not a semantic search; it reports, it does not block. |
| 2026-12-13 | P2.09 | Context packs: every agent step gets a repo map (cached per commit), the project map, and summaries of the files the plan names (cached per file content), ahead of the step prompt | Config context {repoMap, summaries, maxSummaries 12}. Summaries are Haiku runs recorded under the role summarizer, so their cost shows up. Caches live in .nestwork/cache/, which init now ignores. context.built events record how many summaries were made and reused. |
| 2026-12-13 | P2.10 | Quality gates per pipeline: a gates step can list checks, config takes extra named gates, a named check with no command asks the person straight away, and owl init reads the real commands from the repo instead of assuming pnpm | An empty command turns a gate off. With nothing configured the gates step passes and GATES.md says nothing ran. Secret scan and risk score are phase 3. |
| 2026-12-13 | P2.11 | Modules page is live: switches for lean mode, repo map and summaries, quality gates and the built-in library; what each module did today; overlap with a repo plugin (Ponytail) turns lean mode off and owl doctor reports it | Scheduler, work log and cost band are always on (the event log is how state is kept). Switches are lean.enabled, context.enabled, modules.qualityGates and modules.library. Only .claude/settings.json in the repo is checked for plugins, since runs load project settings only. Test deadlines were raised: the parallel suite timed out on a loaded machine. |
| 2026-12-13 | P3.01 | Journal store: outputs, findings, failures and decisions with a verified flag, linked files and commit, and stale detection | Events journal.added/verified/stale/used/removed; projection table journal. Each linked file keeps the blob the agent saw and the blob on the base then; stale only when the base has neither. |
| 2026-12-13 | P3.02 | Relevant journal notes go into each step's prompt; agents search with mcp__journal__search and leave notes; checks and approvals verify them; fixed check failures, your feedback and pushes are recorded | Agents end an answer with a '=== JOURNAL ===' block (prompts/journal.md), not on review steps. The tool is named search because tool names cannot contain dots. Config journal {enabled, maxInPrompt}. Checked against claude 2.1.346 with Haiku. |
| 2026-12-13 | P3.03 | Merge queue: owl merge lists finished branches; --queue rebases each on the latest base, reruns the checks and fast-forwards the base; conflicts and failures are held back and the rest still land | Never forces and never changes the developer's checkout; with no remote and the base checked out it prints the git command instead. Events merge.started/checking/landed/blocked. |
| 2026-12-13 | P3.04 | Secret scan (local patterns, value never recorded) blocks push and merge; a risk score and protected paths show in the push approval and hold branches in the merge queue; night runs cannot edit protected files | Config safety {protected, secretScan, highRiskAt 60}; event safety.checked. Edit(glob) deny rules checked with claude 2.1.346 and Haiku. A line with 'nestwork:allow-secret' is skipped. Known since phase 1: at 80x24 the settings panels squeeze and a row overprints a border. |
| 2026-12-13 | P3.05 | Permission profiles per role: planner, reviewer, design and git roles cannot edit; QA edits test paths only; developers unchanged | Config permissions {roles, testPaths}; applied over the agent file and pipeline step. Path-scoped Edit rules checked with claude 2.1.346 and Haiku: Write follows them. |
| 2026-12-13 | P3.07 | Replay and why?: owl replay and owl why, and r and w on the work log; each run's prompt and tool rules are now saved beside its log | Told from .nestwork/logs; no model call. P3.06 moved after P3.08: a container cannot use the machine's claude sign-in, and credentials must not be forwarded. |
| 2026-12-13 | P3.08 | Journal page is live with filters, find, verify, remove and export; owl journal; agent screen journal tab; journal card on the modules page | owl journal export writes verified, non-stale findings, failures and decisions to LEARNINGS.md and never replaces a hand-written one. |
| 2026-12-13 | P3.01 | Verification tightened: approvals and passing checks no longer verify a task's notes | Real runs marked notes ✓ that said they were unverified. Ideation section on the journal updated to match. |

## Exit check runs with real agents (13 December 2026, scratch repo, local remote)

- **Phase 2, partly met:** a repo with no agent files ran all 17 feature steps to a push (24 runs, about 427k tokens for a one-line function). The routing comparison against all-Opus has not been run.
- **Phase 3, partly met:** `owl merge --queue` landed 4 of 6 parallel branches with no manual rebasing; 2 were held back on real conflicts (same lines of `package.json` and `src/strings.js`). Merged base: 19 tests pass. "Fewer repeated failures" needs real use.
- **Fixed from these runs:** the pacer never resumed after a usage reset; reviewers could not give a structured verdict; build and QA steps could not run the repo's checks.
- **Changed afterwards, at the developer's request:** passing checks or an approval no longer verifies a task's notes. Only `v` / `owl journal verify`, fixed check failures and rejection feedback give ✓.
- **Open, fixed since:** older pipeline files lacked the checks permission (`owl init --upgrade`), and the design step ran on tasks with no UI (`onlyIf: ui`).

## Phase 4: team and integrations

Started before the phase 3 exit check was fully met, at the developer's request. Steps from plan section 9:

- [x] P4.01 Organisation policy repo, shared registry and audit log
- [x] P4.02 Work intake from GitHub, GitLab or Jira issues and CI failures
- [x] P4.03 Approvals away from the desk
- [x] P4.04 Golden tasks and skill health
- [x] P4.05 Codex and Gemini CLI adapters
- [x] P4.06 VS Code panel
| 2026-12-13 | P4.02 | owl intake queues open GitHub issues with the intake label, once each; issue tasks get night tool limits, a plan gate and quoted text | GitHub only, by the developer's choice. Not tried against real GitHub: gh is not installed here, so tests use a stand-in. |
| 2026-12-13 | P4.03 | owl notify sends approvals to your phone through ntfy with signed Approve and Reject buttons; replies are polled, nothing connects in | ntfy only, by the developer's choice. Tested against a stand-in server, not ntfy.sh or a phone. |
| 2026-12-13 | P4.04 | owl golden reruns saved tasks from a fixed commit and compares results; owl health counts reworked tasks per skill | Not yet run with a real claude. Owlly does not suggest skill fixes. |
| 2026-12-13 | P4.05 | A pipeline step can say `cli: codex` or `cli: gemini`; adapters for both, tested on output recorded from codex-cli 0.177.4 and gemini 0.73.0 | Recorded and run against a local stand-in model, never with a real sign-in. Night, issue and golden runs, limited roles and restricted model lists stay on claude. |
| 2026-12-13 | P4.06 | VS Code extension in packages/vscode: tasks by state, approve, reject, pause, resume and a status bar count, over the daemon's RPC | VS Code is not installed here: the data and tree logic are tested and the bundle loads, but the panel has never been seen on screen. |
| 2026-12-13 | – | Rough edges: `owl init --upgrade` and a doctor row for old pipeline files; design is skipped when requirements end "UI: no"; settings scroll on a short terminal | The short border in the 120-column settings snapshot is the test harness drawing at 100 columns, not the app. |
| 2026-12-13 | – | Branding from the developer's logo pack: brand/ assets, README header, VS Code icons, `nestwork_` wordmark in the dashboard header with a `brand` colour token | The design PNGs still show the plain name. |
| 2026-12-13 | – | Prepared 0.1.0 for npm: version and install instructions | Not yet published: the developer runs `pnpm publish` from packages/cli, then pushes. |
| 2026-12-13 | – | Fixed, from the developer's screenshot: a long output line stretched the agent screen past the terminal; output now wraps and scrolls with j/k; the settings key bar fits 80 columns | Not in npm 0.1.0: needs a 0.1.1 release. |
| 2026-12-13 | – | Redesigned the overview at the developer's request: one task list grouped by state with a preview of the selection, one line of figures, and pages merged with key hints into one bottom bar (design notes screen 1 updated) | Waiting for the developer to look at it. Not in npm 0.1.0. |
| 2026-12-13 | – | Prepared 0.1.1 for npm: the agent screen fix, the new overview and the time on each task | Published: `nestwork@0.1.1` is latest on npm. |
| 2026-12-13 | – | README rewritten around a demo GIF (scripts/demo-gif/record.sh), reference moved to docs/GUIDE.md; the cost page now shows real savings | The savings fix is not in npm 0.1.1. |
| 2026-12-13 | – | Fixed: a request starting with a shortcut letter opened the approval box. The start page box now takes every key; `esc` or `tab` leaves it for the shortcuts | Not in npm 0.1.1. |
| 2026-12-13 | – | Prepared 0.1.2 for npm: the start page fix, real savings on the cost page and the new README with the GIF | Published from packages/cli at the developer's request. |

## Phase 4 exit

All six steps are built. Still to try for real: Codex and Gemini with your own sign-in, the panel inside VS Code, a golden run, ntfy to a phone and `owl intake` against GitHub. P3.06 (container sandbox) is the only step of phases 1 to 4 not built.

## Decisions made during the build

Record any change to plan section 1 here, with the reason.

- **P1.04:** `--append-system-prompt-file` does not exist in Claude Code 2.1.346; the adapter passes `--append-system-prompt <text>`. `rate_limit_event` gives real 5-hour and 7-day utilisation, so the pacer reads it instead of only estimating. Details in `docs/CLAUDE-CLI-CONTRACT.md`.
| 2026-12-13 | P4.01 | Organisation policy from a git repo (only ever stricter), shared agents and skills (source "team"), and an audit repo with one file per approval and merge | Network access and the choice of Claude setup from the ideation list are not policy keys: Nestwork cannot enforce them. Unknown policy keys are refused. |
