# Nestwork: implementation plan

This plan turns the ideation doc (`01-IDEATION.md`) into code. The terminal UI has its own plan, `03-DESIGN-IMPLEMENTATION.md`. Progress is tracked in `PROGRESS.md`.

## 0. How to work through this plan

- **One step per session.** Each step below (P1.01, P1.02, …) is sized to finish in one Claude Code session. Read only the sections the step names, not the whole bundle.
- **The file is the memory.** When a step is done, tick it in `PROGRESS.md` and write one line saying what changed and what's next. A new session starts by reading `PROGRESS.md`.
- **Model per step.** Each step names a model. As a rule: Opus plans and reviews, Sonnet writes code, Haiku runs commands and writes summaries.
- **Done means proven.** A step is done only when its "Done when" checks pass, and the developer has confirmed any manual check.
- **With DEV-FLOW.** If you use the DEV-FLOW skill (`reference/DEV-FLOW.md`), each step here is one DEV-FLOW task on the feature track. This plan's step is that task's requirement. Nestwork's own built-in pipeline is a generalised version of DEV-FLOW, so building it this way also tests the idea.
- **When the plan is wrong.** If a step shows the plan is wrong, stop and update this file first, then continue. Note the change in `PROGRESS.md`.

## 1. Decisions taken to start building

The ideation doc leaves some questions open. These defaults unblock the build; each can change later without rework.

| Question | Decision for now | Why |
| --- | --- | --- |
| Language | TypeScript on Node 22 LTS, ESM, `strict` on | Ink is TypeScript-native; Claude Code users already have Node |
| Repo shape | pnpm workspace monorepo | One version and one CI for CLI, daemon, TUI and library |
| UI | Ink (latest major) with the React version it requires | Decided in the ideation doc |
| Storage | SQLite through `better-sqlite3`, WAL mode, in `.nestwork/state.db` | One file, no server, survives crashes |
| CLI ↔ daemon | JSON-RPC 2.0 over a Unix socket at `.nestwork/daemon.sock` | Local only, no ports; Windows named pipe later |
| Agent runtimes | Claude Code only until phase 4 | Get one adapter right first |
| Platforms | macOS and Linux first; Windows after phase 2 | Worktrees, signals and sockets differ on Windows |
| Default autonomy mode | Gated | As in the ideation doc; revisit after dogfooding |
| Uncommitted `CLAUDE.md` and `.claude/` edits | Copy into worktrees, restore before commit | As in the ideation doc; can be switched off in config |
| Project map | Committed | As in the ideation doc |
| Licence | MIT | Decided |
| Team transport | None until phase 4; git repos only | Zero-money budget |

## 2. What the Claude Code CLI gives us

These facts come from the Claude Code docs page "Run Claude Code programmatically" (https://code.claude.com/docs/en/headless.md), read on 13 December 2026. Step P1.04 checks them against the installed version, because flags change.

- **Run:** `claude -p "<prompt>"` runs one non-interactive session. Exit code 0 on success. A failure inside the run, such as missing login, is printed as the result on stdout.
- **Stream:** `--output-format stream-json --verbose` prints one JSON event per line. `--include-partial-messages` adds token-level `stream_event` lines; Nestwork doesn't need those, since it shows tool calls and results, not every token.
- **Events Nestwork uses:**
  - `system` / `init`: model, tools, MCP servers, plugins, and `capabilities` for feature detection.
  - `assistant` and `user` messages: tool calls and tool results. A subagent's messages carry `parent_tool_use_id`.
  - `system` / `api_retry`: `attempt`, `max_retries`, `retry_delay_ms`, `error_status` and `error`. `error` is one of `rate_limit`, `overloaded`, `authentication_failed`, `billing_error`, … **This is the usage pacer's main signal.**
  - `rate_limit_event` (found in P1.04): `unifiedWindows.five_hour.utilization` and `seven_day.utilization`, 0 to 1, on every run. **A real usage signal for the pacer.**
  - `result`: the final text, `session_id`, usage, `total_cost_usd`, and `permission_denials`. Another turn can follow a result, so match results by `type`, not by position.
- **Resume:** `--resume <session_id>` continues a session; `--continue` takes the latest one. Pausing a task means stopping the run and resuming it later.
- **Stop:** SIGINT ends the current turn cleanly. SIGTERM exits with code 143 and leaves the turn unfinished. Nestwork sends SIGINT, waits, then SIGTERM.
- **Permissions:** `--allowedTools "Read,Edit,Bash(pnpm test *)"` uses permission-rule syntax. `--permission-mode` takes `acceptEdits`, `dontAsk` or `auto`. From v2.1.302, a `-p` run starts in Manual mode, which denies anything not allowed. `--permission-prompts none` (v2.1.259+) denies prompts in unattended runs instead of waiting.
- **Prompting:**
  - `--append-system-prompt <text>` adds step and lean-mode instructions and keeps Claude Code's defaults. There is no `--append-system-prompt-file` in 2.1.346 (checked in P1.04), so the adapter reads the prompt file and passes its text.
  - `--json-schema` returns `structured_output`, which suits review verdicts and plans.
- **Agents and plugins:**
  - `--agents <file-or-json>` passes agent definitions for one run, so built-in agents never have to be written into the user's repo.
  - `--plugin-dir <path>` loads a plugin.
  - `--mcp-config <file-or-json>` adds MCP servers; the journal's server arrives this way in phase 3.
- **Budget:** `--max-budget-usd` caps spend on API-key billing. Nestwork also enforces its own token budget from the usage numbers it reads.
- **Subscription login and `--bare`:**
  - `--bare` skips the hooks, skills, agents, MCP servers and `CLAUDE.md` that a normal run loads.
  - It also does **not** use the claude.ai login, so it needs `ANTHROPIC_API_KEY`.
  - So Nestwork must **not** pass `--bare` for developers signed in with a plan.
  - The docs say `--bare` will become the default for `-p` in a future release. The adapter must detect that change (P1.04 records the behaviour) and pass whatever flag then keeps normal loading. `owl doctor` warns when the version needs it.
- **Repo config runs:** without `--bare`, `claude -p` runs the project's hooks and `.mcp.json` servers with no trust prompt. That's fine in the developer's own repo. For repos pulled in by work intake (phase 4) it is a security question.

`--model <alias>` is used for routing. It is not on the page above, so P1.04 confirms it with `claude --help`.

## 3. Architecture in code

```
owl (CLI, Ink TUI) ──JSON-RPC over .nestwork/daemon.sock──▶ daemon
daemon
  ├─ store          SQLite: events (append-only) + projections (tasks, runs, agents)
  ├─ scheduler      queue, dependencies, admission control
  │    ├─ resources CPU/RAM sampling, caps
  │    └─ pacer     plan-usage signals, pause/resume, night-shift window
  ├─ pipeline       runs a task's steps, writes task files, applies autonomy mode
  ├─ router         picks the model per run (phase 2)
  ├─ gates          tests, lint, types; later risk score and secret scan
  ├─ git            fetch base, worktrees, checkpoints, merge queue (phase 3)
  ├─ watcher        .claude/agents, .claude/skills, CLAUDE.md (phase 2)
  ├─ journal        entries, verification, MCP server (phase 3)
  └─ adapters
       └─ claude    spawns `claude -p`, parses stream-json, maps to events
```

**Rules every component follows**

- **Events are the truth.** Every state change is an event appended to the store. Projections are rebuilt from events, which is what makes crash-safe resume work. A daemon restart replays from the last snapshot.
- **Only the daemon spawns agents.** The CLI and TUI only send commands and read events.
- **Adapters are the only place that knows a CLI's flags or output format.** Their output is Nestwork events.
- **No credentials anywhere.** Nothing reads `~/.claude`, stores tokens or proxies requests. Auth is whatever the developer's `claude` already has.
- **Nothing is killed for resources.** Caps stop new runs from starting. Running agents finish or are paused by the person.

## 4. Repo layout

```
nestwork/
  package.json              # pnpm workspace root, scripts: build, test, lint, typecheck
  pnpm-workspace.yaml
  tsconfig.base.json
  CLAUDE.md                 # rules for building Nestwork (from this bundle)
  docs/                     # this bundle's docs, kept current
  design/                   # this bundle's design files
  packages/
    core/                   # shared types, zod schemas, event definitions, config loader
    store/                  # SQLite event store + projections
    adapter-claude/         # claude -p runner and stream-json parser
    git/                    # fetch, worktrees, checkpoints, merge queue
    daemon/                 # scheduler, pacer, pipeline engine, router, gates, watcher, RPC server
    tui/                    # Ink components and screens
    cli/                    # the `owl` binary (commander), RPC client, plain-text output, --json
    library/                # built-in agents, skills, pipelines, stack packs (Markdown + YAML)
    plugin/                 # Claude Code plugin: /owl commands + the library (phase 1 minimal)
    testkit/                # fake `claude` binary, recorded streams, temp-repo helpers
  .github/workflows/ci.yml  # lint, typecheck, test on macOS and Linux
```

The npm package `nestwork` bundles `cli`, `daemon`, `tui`, `store`, `git`, `adapter-claude` and `library` with tsup, and exposes the `owl` bin. The other packages stay private to the workspace.

**Libraries** (all free and MIT or similar):

| Need | Library |
| --- | --- |
| UI | `ink`, `react`, `ink-text-input`; `ink-testing-library` for tests |
| CLI | `commander` |
| Schemas | `zod` |
| SQLite | `better-sqlite3` |
| YAML | `yaml` |
| Processes | `execa` |
| Resources | `pidusage` (per-process CPU/RAM) + `node:os` (machine totals) |
| File watching | `chokidar` |
| Fuzzy find | `fuzzysort` (command palette) |
| Tests | `vitest` |
| Build | `tsup` |

Check each library's licence and current version when adding it.

## 5. Data model

**`.nestwork/` on disk**

```
.nestwork/
  config.yaml          # committed
  ARCHITECTURE.md      # committed, from pipeline step 0 (phase 2)
  CONVENTIONS.md       # committed, from pipeline step 0 (phase 2)
  pipelines/           # committed: quick.yaml (phase 1); feature/bugfix/hotfix.yaml (phase 2)
  state.db             # git-ignored: events, projections, journal
  daemon.sock          # git-ignored
  daemon.pid           # git-ignored
  wt/<task-slug>/      # git-ignored: worktrees
  tasks/<NNN-slug>/    # git-ignored: STATE.md and step files
  logs/                # git-ignored: raw adapter output per run, kept 30 days
```

**Core records** (zod schemas in `packages/core`)

| Record | Key fields |
| --- | --- |
| Task | `id` (410), `slug` (settings-tabs), `title`, `track` (feature, bugfix, hotfix, quick), `pipeline`, `state` (queued, running, needs_you, paused, done, failed), `currentStep`, `base` (origin/main @ sha), `branch`, `worktree`, `dependsOn[]`, `files[]` (planned) |
| Step | `taskId`, `n` (0–16), `name`, `status` (not_started, in_progress, done, blocked, skipped), `role`, `model`, `artifact` (file path), `attempts` |
| Run | `id`, `taskId`, `step`, `agent` (fe-dev-1), `role`, `source` (repo, user, built-in), `model`, `sessionId`, `pid`, `port`, `startedAt`, `endedAt`, `exit`, `tokensIn`, `tokensOut`, `costUsd`, `agentFileHash` |
| Event | `seq`, `at`, `type`, `taskId?`, `runId?`, `data`. Types include `task.queued`, `run.started`, `run.tool`, `run.result`, `run.retry`, `gate.passed`, `gate.failed`, `approval.requested`, `approval.given`, `pacer.paused`, `pacer.resumed`, `git.fetched`, `mode.changed` |
| Approval | `id`, `taskId`, `step`, `kind` (approach, plan, manual_check, push, merge, escalation), `summary`, `requestedAt`, `decidedAt`, `decision`, `by`, `feedback` |

The work log page is a filtered view of events. The kind column maps from the event type: test, gate, route, git.

**`config.yaml`** (phase 1 fields; later phases add theirs)

```yaml
version: 1
base: origin/main            # detected by owl init
limits: { maxCpu: 75, maxRamGb: 12, maxAgents: 8, ports: "3001-3020" }
pacing: { enabled: true, pauseAt: 80, nightShift: "23:00-07:00", tokenBudgetPerTask: 60000 }
mode: gated                  # step | gated | night
git: { agentCommits: true, fetchBeforeTask: true, refetchMinutes: 5 }
longCommands: run            # run | hand-over
claude: { binary: claude, extraArgs: [] }
look: { theme: dark, mascot: true, reducedMotion: false }
gates: { test: "pnpm test", lint: "pnpm lint", types: "pnpm tsc --noEmit" }   # from CLAUDE.md, confirmed
```

**`STATE.md`** (under 40 lines; written by the daemon, read by people and by any new session)

```
# STATE · 412 dark-mode
track: feature   pipeline: feature   mode: gated
base: origin/main @ 3f2a1c9   branch: feat/dark-mode   worktree: .nestwork/wt/dark-mode
goal: Theme toggle with light, dark and system modes, remembered per user

## Steps
✓ 0 map  ✓ 1 requirements  ✓ 2 design  ✓ 3 context  ✓ 4 plan  ✓ 5 plan review  ✓ 6 fresh base
⟳ 7 build  · 8 code review  · 9 manual check  · 10 tests  · 11 run tests  · 12 e2e
· 13 hygiene  · 14 sync  · 15 summary  · 16 push

## Files touched
src/settings/ThemeToggle.tsx, src/theme/index.ts, src/styles/tokens.css

## Blockers
none

## Next
7 build (continue) · fe-dev-1 · sonnet
```

## 6. Phase 1: scheduler and dashboard

**Goal:** run 15 Claude Code agents on one laptop for a day with no freeze and no plan exhaustion, and watch them in the dashboard.

Phase 1 runs a small **quick** pipeline. The full 17-step pipeline with tracks arrives in phase 2. Quick pipeline:

1. Plan, on Opus. The plan is approved by a person in gated mode.
2. Fresh base.
3. Build, on Sonnet.
4. Gates: the test, lint and type commands.
5. Summary, on Haiku.
6. Push, approved by a person.

Each step is one entry in `pipelines/quick.yaml`, so the phase 2 pipeline engine is the same code with more steps.

| Step | What | Model | Done when |
| --- | --- | --- | --- |
| P1.01 | Workspace scaffold | Sonnet | see below |
| P1.02 | Core schemas and `owl init` | Sonnet | |
| P1.03 | Event store | Sonnet | |
| P1.04 | Claude Code CLI contract check and test fixtures | Opus to plan, Haiku to run | |
| P1.05 | Claude adapter | Sonnet | |
| P1.06 | Git manager: fetch, worktrees, ports, checkpoints | Sonnet | |
| P1.07 | Daemon process and RPC | Sonnet | |
| P1.08 | Scheduler and resource caps | Opus to plan, Sonnet to build | |
| P1.09 | Usage pacer and night-shift window | Opus to plan, Sonnet to build | |
| P1.10 | Pipeline engine, task files, autonomy modes | Opus to plan, Sonnet to build | |
| P1.11 | CLI commands | Sonnet | |
| P1.12 | TUI foundation | Sonnet | |
| P1.13 | Overview screen and 80-column view | Sonnet | |
| P1.14 | Agent detail, approval, command palette | Sonnet | |
| P1.15 | Start page and Owlly | Sonnet | |
| P1.16 | Work log, cost and settings pages | Sonnet | |
| P1.17 | Night shift limits | Opus to review | |
| P1.18 | Load test and exit check | Haiku to run, Opus to review | |
| P1.19 | Packaging, plugin and CI | Sonnet | |

### P1.01 Workspace scaffold

- pnpm workspace with the packages in section 4, TypeScript strict, ESM, tsup, vitest, ESLint and Prettier.
- `owl --version` prints the version; `owl --help` lists the phase 1 commands as stubs.
- Root scripts: `build`, `test`, `lint`, `typecheck`.
- **Done when:** `pnpm install && pnpm build && pnpm test && pnpm typecheck` pass, and `node packages/cli/dist/index.js --version` prints `0.0.0`.

### P1.02 Core schemas and `owl init`

- zod schemas for config, Task, Step, Run, Event and Approval; one place for event type names.
- Config loader: defaults merged with `.nestwork/config.yaml`; clear errors with line numbers.
- `owl init`:
  1. Checks the folder is a git repo.
  2. Creates `.nestwork/` and adds the git-ignore lines.
  3. Detects the base branch from `git symbolic-ref refs/remotes/origin/HEAD`, falling back to `main`.
  4. Reads `CLAUDE.md` for test, lint and type commands, which become proposals for the person to confirm.
  5. Lists `.claude/agents` and `.claude/skills`.
  6. Writes `config.yaml` and prints a short report.
- **Done when:** unit tests cover the schema defaults. `owl init` on a temp repo (testkit helper) creates the expected files. Running it twice changes nothing.

### P1.03 Event store

- SQLite in WAL mode.
  - Tables: `events` (append-only), plus projections `tasks`, `steps`, `runs` and `approvals`.
  - `snapshots`, so a restart doesn't replay everything.
- An API for append, subscribe (for the TUI) and query projections.
- **Done when:**
  - A property test shows that replaying events gives the same projections.
  - A kill-and-restart test loses no events.

### P1.04 Claude Code CLI contract check and test fixtures

The adapter rests on facts in section 2. This step checks them on the developer's machine and records real output for tests.

1. Claude prints these commands, and the developer runs them and pastes the output:
   - `claude --version`
   - `claude --help`
   - three tiny `claude -p … --output-format stream-json --verbose` runs: a plain answer, one tool call, and one denied tool.
2. Save the outputs under `packages/testkit/fixtures/claude-<version>/`.
3. Write `packages/testkit/bin/fake-claude`, a script that replays a fixture with realistic timing. It also supports `--resume`, SIGINT, rate-limit retries and a slow mode.
4. Record in `docs/CLAUDE-CLI-CONTRACT.md`:
   - the flags confirmed: `--model`, `--resume`, `--allowedTools`, `--permission-mode`, `--permission-prompts`, `--append-system-prompt-file`, `--agents`, `--plugin-dir`, `--mcp-config`, `--json-schema`;
   - the event shapes seen;
   - whether `-p` already defaults to bare mode.
- **Done when:**
  - Fixtures from the real CLI are committed.
  - `fake-claude` passes a test that compares its output to the real fixtures.
  - The contract file lists every flag the adapter will use, with the version checked.

### P1.05 Claude adapter

- `ClaudeRunner.start({ cwd, prompt, model, agentsJson?, appendPromptFile?, allowedTools, permissionMode, resumeSessionId?, env })` returns a handle that streams Nestwork events.
- Parser: line-by-line JSON, tolerant of unknown event types and fields (log and skip), keyed on `type` and `subtype`.
- Maps events to Nestwork events:
  - `system/init` → `run.started` (model, tools);
  - tool calls and results → `run.tool`;
  - `system/api_retry` → `run.retry` (with the `error` value);
  - `result` → `run.result` (session id, usage, cost, denials).
- Stop: SIGINT, wait 10 seconds, then SIGTERM. Pause: stop and keep `sessionId`. Resume: `--resume`.
- Never passes `--bare` unless config says the run uses an API key; see section 2.
- Raw stdout and stderr saved per run in `.nestwork/logs/` for replay.
- **Done when:** tests against `fake-claude` cover a normal run, a tool denial, rate-limit retries, SIGINT pause and resume, a crash mid-stream, and unknown events. A manual check runs one real `owl`-driven task on a scratch repo; the developer confirms it worked.

### P1.06 Git manager

- `fetchBase()` runs `git fetch origin <base>` and never pulls. Offline, it falls back to the local base and emits `git.fetched` with `stale: true`.
- `createWorktree(task)`:
  - creates `.nestwork/wt/<slug>` on branch `<type>/<slug>` from `origin/<base>`;
  - copies uncommitted `CLAUDE.md` and `.claude/` files when config allows, and records which files it copied.
- `restoreCopiedFiles(task)` before any commit.
- Port and database allocation from the configured range. Each run gets `PORT`, `NESTWORK_DB` and `NESTWORK_TASK` env vars.
- Checkpoints: `refs/nestwork/<task>/<n>` after each step. `owl undo <task>` resets the worktree to the previous checkpoint.
- Re-fetch on a timer. Report drift when the base changes a file a task touches.
- **Done when:** integration tests on temp repos with a fake remote cover each function, including offline, a dirty main folder (untouched), and drift detection.

### P1.07 Daemon process and RPC

- `owl up [--max-cpu 75% --max-ram 12G --pace claude]` starts one daemon per repo, detached. It writes `daemon.pid`, listens on `daemon.sock`, and refuses a second copy.
- `owl down` stops new runs, pauses running ones with SIGINT, and exits. Queued work stays queued.
- JSON-RPC methods: `status`, `tasks.list`, `tasks.get`, `run.enqueue`, `approve`, `reject`, `pause`, `resume`, `mode.set`, `config.get`, `config.set`, `events.subscribe` (a streaming notification), `log.query`.
- **Done when:** RPC contract tests pass. Killing the daemon with `kill -9` and running `owl up` again resumes every task from the store, which is the crash-safe resume test.

### P1.08 Scheduler and resource caps

- Queue order: needs-you items never block others. Order is priority, then dependencies, then age.
- Admission: start a run only if running agents < `maxAgents`, the machine is under the CPU cap (5-second average) and RAM cap, and no running task plans to touch the same files.
- Sampling every 2 seconds: machine CPU and RAM from `node:os`, and each run's process tree from `pidusage`.
- Nothing is killed for resources. A run over its share is shown on the dashboard.
- **Done when:** simulated tests with fake load and `fake-claude` show admission, the overlap rule and starvation-free ordering. A manual test with 15 fake agents on the developer's machine keeps it responsive; the developer confirms.

### P1.09 Usage pacer and night-shift window

- **Inputs:**
  - `run.retry` events with `error: rate_limit`;
  - results that report a usage-limit failure;
  - the tokens counted per run;
  - configured `pauseAt`.
- **States:**
  - **open:** runs start.
  - **pacing:** new runs wait, running ones continue. Entered after repeated rate-limit retries across runs, or when estimated usage passes `pauseAt`.
  - **closed:** limit reached. New runs wait. Probe with one small run on a back-off schedule, and reopen when it succeeds.
- Show the estimate honestly. The dashboard says "usage 58% (estimate)" until a better signal exists; this is an open question in the ideation doc.
- Night-shift window: queued tasks marked for the night start only inside the window, and use the night-shift limits from P1.17.
- **Done when:** state-machine tests using recorded rate-limit fixtures. The dashboard's usage meter and "paused · usage pacing" rows show the pacer state.

### P1.10 Pipeline engine, task files, autonomy modes

- Pipeline YAML: steps with `n`, `name`, `role`, `model`, `reads`, `writes`, `gate` (none, person, command), `allowedTools` and `promptFile`. Ship `quick.yaml`.
- The engine runs a task's steps in order. It writes each step's file and `STATE.md`. A step counts as done only when its file is written and `STATE.md` is updated.
- Autonomy modes:
  - **step:** every step waits for `owl next` or approval.
  - **gated:** only person gates wait.
  - **night:** person gates become "wait for morning", except escalations.
- Approvals create `approval.requested` events and appear in "Needs you". The approval text comes from the step's file. Rejection with feedback re-runs the step with the feedback appended.
- **Done when:** with `fake-claude`, a quick-pipeline task goes from queued to push-waiting in each mode. Deleting the daemon's state and rebuilding from `STATE.md` plus the event log gives the same status.

### P1.11 CLI commands

- `init`, `up`, `down`, `run "<task>"`, `run --from tasks.md`, `status`, `approve <agent|task>`, `reject <…> --feedback`, `attach <task>`, `mode step|gated|night`, `undo <task>`, `doctor` (claude installed, signed in or API key, git, Node, CPU/RAM, version warnings), `dash`.
- Every command prints a short human answer, and `--json` for scripts. Exit codes: 0 ok, 1 error, 2 waiting on a person.
- **Done when:** snapshot tests of each command's text and JSON output against a daemon fed by `fake-claude`.

### P1.12 to P1.16 Terminal UI

The UI steps are specified screen by screen in `03-DESIGN-IMPLEMENTATION.md`:

| Step | Plan sections |
| --- | --- |
| P1.12 | 3 (tokens), 4 (components), 7 (performance) |
| P1.13 | Screens 1 and 5 |
| P1.14 | Screens 2, 3 and 4 |
| P1.15 | Screens 7 and 8 |
| P1.16 | Screens 9, 12 and 13, plus stubs for 10 and 11 |

Each UI step is done when:

- snapshot tests at 80 and 120 columns pass against `design/sample-state.json`;
- the developer has compared the running screen with the matching PNG in `design/png/` and confirmed it matches.

### P1.17 Night shift limits (phase 1, no container)

- Night runs use:
  - `--permission-mode dontAsk` with a role allow-list (no `Bash(*)`, only the commands from `config.gates` and read-only git);
  - `--permission-prompts none`;
  - no web fetch or search tools;
  - no push: push approvals wait for the morning.
- The work log marks every denied call. The morning start page lists them.
- **Done when:** a review on Opus of the allow-lists against the ideation doc's safety rules, and a night run on a scratch repo produces a morning summary with no network calls or pushes.

### P1.18 Load test and exit check

- Accelerated test: 15 `fake-claude` agents with realistic CPU load, rate-limit bursts and crashes, run for 2 hours. Check no deadlock, no lost events, caps respected, and the TUI stays responsive (key-to-screen under 100 ms).
- Real exit check: the developer runs the real daemon on a real repo for a day with as many agents as the plan allows. Claude gives the commands and a short checklist; the developer reports back.
- **Exit check (from the ideation doc):** 15 agents on one laptop for a day with no freeze and no plan exhaustion.

### P1.19 Packaging, plugin and CI

- npm package `nestwork` with the `owl` bin; `npx nestwork init` works.
- Claude Code plugin (minimal): `/owl status`, `/owl run`, `/owl approve`, calling the CLI.
- GitHub Actions: lint, typecheck and test on Ubuntu and macOS (free for public repos).
- README with the three-command start: install, `owl init`, `owl run`.
- **Done when:** a packed tarball installed globally in a clean folder runs `owl doctor`, `owl init` and a quick task with `fake-claude`.

## 7. Phase 2: agents, skills, pipeline and routing

Plan each milestone in detail (Opus) when phase 1's exit check passes; the outline below sets the order.

| Step | What |
| --- | --- |
| P2.01 | **Built-in library** in `packages/library`: the 8 agents and 20 skills from the ideation doc as Markdown, stack packs, and the feature, bugfix and hotfix pipeline YAMLs. Built-in agents are passed per run with `--agents`, and skills through the plugin's `--plugin-dir`, so nothing is written into the user's repo. |
| P2.02 | **Lookup order and tools.** Repo, then user, then built-in. `owl doctor` shows each role's source; `owl eject <role>`. Source tags (repo, user, built-in) on the dashboard. |
| P2.03 | **Live sync.** chokidar on `.claude/agents`, `.claude/skills` and `CLAUDE.md`. A broken file keeps the last good version and shows Owlly's worried face. The work log records the agent file hash per run. |
| P2.04 | **Full delivery pipeline.** Steps 0–16 with tracks. Per-step `reads` and `writes` contracts. No code before step 7 and no tests before step 10, enforced through each step's `allowedTools`. Review loops capped at 3. A wrong requirement sends the task back to step 1. `owl status`, `owl next`, `owl step`, `owl redo`, `owl bugfix`, `owl hotfix`. |
| P2.05 | **Project map.** Step 0 writes `ARCHITECTURE.md` and `CONVENTIONS.md`; step 15 updates them. |
| P2.06 | **Plan review, manual check and hygiene gates.** Structured verdicts through `--json-schema`. |
| P2.07 | **Model routing.** Rule table, agent floors and ceilings, escalation after 2 failures, per-repo learning table, and savings against an all-Opus baseline. |
| P2.08 | **Token budgets and lean mode.** Lean mode is an appended prompt file plus a reuse check. |
| P2.09 | **Repo map, file summaries and context packs.** Keyed by commit. Prompts use stable prefixes so prompt caching works. |
| P2.10 | **Quality gates**, configurable per pipeline. |
| P2.11 | **Modules page** (screen 10) goes live. |

**Exit check:** a repo with no agent files runs a full pipeline, and routing cuts tokens with no drop in pass rate.

## 8. Phase 3: shared journal and merge queue

| Step | What |
| --- | --- |
| P3.01 | **Journal store.** Entries (output, finding, failure, decision), verified flag, links to files and commit, stale detection on change. |
| P3.02 | **Journal in prompts and as an MCP server.** Top entries go into each prompt. `journal.search` is a small stdio MCP server passed with `--mcp-config`. Agents write entries at finish; the scheduler checks them against results. |
| P3.03 | **Merge queue.** Ordered landing, rebase, QA rerun, `owl merge --queue`. |
| P3.04 | **Risk score, protected paths and secret scan.** The secret scan uses local regex rules with no service. |
| P3.05 | **Permission profiles per role.** QA can't edit source; the Git agent can't edit files. |
| P3.06 | **Docker sandbox image** for night shift and CI, published to GHCR (free for public). Night shift moves inside it; the phase 1 limits relax only where the open question is settled. |
| P3.07 | **Replay and "why?"** from the raw logs. |
| P3.08 | **Journal page** (screen 11) goes live; `owl journal export`. |

**Exit check:** fewer repeated failures across runs, and five parallel branches land without manual rebasing.

## 9. Phase 4: team and integrations

| Step | What |
| --- | --- |
| P4.01 | **Organisation policy repo** (stricter-only merge), shared registry repo, and an audit log in git. |
| P4.02 | **Work intake.** GitHub issues through `gh`, GitLab through `glab`, and Jira through its REST API with the developer's token in their keychain, never in config. CI failures trigger fix attempts. Untrusted repos run with `--bare` and an API key; see section 2. |
| P4.03 | **Approvals away from the desk.** Slack and Teams incoming webhooks, and phone through ntfy (free, self-hostable). |
| P4.04 | **Golden tasks and skill health.** |
| P4.05 | **Codex and Gemini CLI adapters**, each with recorded-output tests like P1.04. |
| P4.06 | **VS Code panel**, reading the same RPC. |

**P4.02 as built:** GitHub issues only, by the developer's choice (13 December 2026). GitLab, Jira and fix attempts for CI failures are not built. Running untrusted repos with `--bare` and an API key is not needed for issues in the developer's own repo and is not built.

**P4.03 as built:** ntfy only, by the developer's choice. Slack and Teams webhooks are not built.

**P4.04 as built:** golden tasks and a per-skill rework count. Owlly does not yet suggest or write fixes for a weak skill.

**P4.05 as built:** chosen per pipeline step with `cli:`. Neither CLI can apply a per-tool allow list, so claude does night, issue and golden runs, limited roles and runs under a model restriction. Their sessions are not resumed, they get no journal search, and their usage limits are not paced.

**P4.06 as built:** a VS Code tree view and status bar over the daemon's socket. Not packaged for the marketplace.

## 10. Testing strategy

| Layer | How |
| --- | --- |
| Units | vitest, next to the code |
| Adapter | Recorded real fixtures plus `fake-claude`; a new Claude Code version means recording new fixtures and diffing them |
| Daemon | Integration tests on temp git repos with a fake remote; crash and restart tests |
| CLI | Snapshot tests of text and `--json` output |
| TUI | `ink-testing-library` snapshots at 80, 120 and 200 columns from `design/sample-state.json`; the developer compares with `design/png/` |
| Load | P1.18 accelerated run with 15 fake agents |
| Real runs | Manual checks on a scratch repo: Claude gives the commands and the expected results, and the developer reports back |

Nothing in the test suite calls the real Claude API. Real runs are always manual checks.

## 11. Release and distribution

- **Launch:** npm (`nestwork`), `npx nestwork init`, the Claude Code plugin through a GitHub marketplace repo, and per-project pinned installs.
- **Phase 2:** Homebrew tap; single binary through Node SEA or `bun build --compile`, decided then.
- **Phase 3:** GHCR image. **Phase 4:** GitHub Action.
- **Versioning:** semver; `owl doctor` checks for updates on npm, at most once a day, and can be switched off.

## 12. Rules from the terms (never break these)

- Never read, store or forward Claude credentials or session tokens. Never offer a Claude sign-in.
- Drive only the official, unmodified `claude` binary that the developer signed into.
- Team mode and remote runners use API keys only.
- The product name and package names must not contain "Claude Code" or "Anthropic".
- Pacing is on by default.
- Re-read https://code.claude.com/docs/en/legal-and-compliance before each release.
