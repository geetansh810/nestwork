# Nestwork: ideation

Dec 12, 2026 · @Geetansh Agrawal

## Summary

A local command-line tool that sits on top of Claude Code and lets any developer, team or organisation run 10, 15 or more coding agents at once, without freezing the laptop, running out of Claude usage, or losing track of what each agent is doing. Each developer keeps their own Claude login, and the tool only drives the official `claude` CLI (plus Codex or Gemini CLI from phase 4).

It adds eight things Claude Code doesn't do on its own:

- a scheduler that respects CPU, RAM and usage limits
- one terminal dashboard for every agent
- model routing, so each task runs on the cheapest model that can do it well
- agents and skills taken from the repo first, with a built-in library filling the gaps
- a shared journal, so each agent builds on the outputs, findings and failures of the ones before it
- a built-in delivery pipeline (requirements, plan, review, code, checks, summary), so every developer and team ships features and fixes the same tested way
- night shift: queue work before logging off and find it done, within plan limits, in the morning, as long as the machine stays on
- quality gates and checkpoints, so nothing counts as done until checks pass and any task can be undone

Name: **Nestwork**. Mascot: **Owlly**, the owl architect. Command: `owl` (the full `nestwork` also works).

Every feature is free and the code is open source under the MIT licence. It is built to cost nothing to run: no servers, no paid services. Nestwork also builds in what people add through separate plugins today (lean coding rules, cost tracking, memory, quality checks), so one install is enough.

## Why use Nestwork

Claude Code is excellent at one task in one session. Nestwork is for when the developer wants many tasks moving at once, or work continuing while they are away: it turns the developer from the operator of each session into the reviewer of finished, checked work.

**Where the time goes today.** With several Claude Code sessions, most of a developer's time is not spent on decisions. It goes on starting and watching sessions, waiting out usage limits, re-explaining the codebase to each new session, untangling port and database clashes, re-running tests, and rebasing branches by hand. Nestwork automates exactly those parts.

| Situation | Claude Code alone | With Nestwork |
| --- | --- | --- |
| Running 10 or more agents | Open terminals and worktrees by hand; watch each one | One command; a scheduler queues work within CPU and RAM caps |
| Usage limits | Work stops mid-task when the plan runs out | Pacing pauses before the limit and resumes after it resets; night shift runs queued work while the machine is on |
| Ports and local databases | Clashes sorted out by hand | Each agent gets its own automatically |
| Knowing what is happening | Switch between sessions | One dashboard, a searchable work log, and Owlly's summary |
| Model choice | One model per session unless switched by hand | The cheapest capable model per task, moving up only on failure |
| Repeated context | Every session re-reads the repo | A shared repo map, file summaries and a verified journal |
| Quality | Run tests and review yourself | Nothing counts as done until checks pass; risky diffs come to you |
| Merging | Rebase and resolve conflicts by hand | Fresh base before each task, overlap checks, an ordered merge queue |
| Mistakes | Undo with git by hand | A checkpoint per task: `owl undo <task>` |
| Team setup | Each developer assembles their own agents and plugins | Shared agents, skills and config in the repo; built-ins fill gaps; one install replaces several plugins |
| A shared way of working | Each developer prompts and checks differently | One pipeline for everyone: requirements, plan, review, code, checks, summary |

**When not to use it.** For one quick task, or for thinking out loud with Claude in a single session, plain Claude Code is the right tool. Nestwork does not replace Claude Code or change the model; it runs the official CLI and adds the layer around it. The gains are claims to prove: the success metrics measure them against a baseline from the first week of use.

**The idea in ten points**

1. A free layer over the official Claude Code CLI, not a replacement and not a different model.
2. Runs many agents safely on one laptop: scheduler, usage pacing, isolation per agent.
3. Owlly, the owl architect, is the one place to talk: it plans, routes, asks for approval and reports.
4. Each task runs on the cheapest model that can do it well, and the savings are shown.
5. Agents share what they learn through a verified journal and a shared repo map, instead of re-reading everything.
6. Nothing is done until it is verified; every task can be undone; work starts from the latest code and merges in order.
7. The team's own agents, skills and CLAUDE.md always win, and changes take effect on the next task.
8. One install replaces several plugins; every module can be switched off.
9. MIT-licensed and local-only: no servers, no paid services, each developer's own Claude login, within Anthropic's terms.
10. For any developer, team or organisation, on any language or stack: the built-in pipeline gives everyone one proven way of shipping, and organisation policies set the limits. Launch is the scheduler, the dashboard and Owlly's start page.

## Problem

Claude Code is very good with one agent, and it already ships ways to run several: git worktrees, subagents, cross-session messaging and experimental agent teams. Past three or four agents, though, the developer becomes the bottleneck, and the machine and the usage plan start to give out.

| Gap | What happens today |
| --- | --- |
| Machine load | Every agent starts its own processes, test runs and dev servers, and nothing caps how many run at once |
| Usage limits | Plan limits run out mid-task; nothing spreads work to fit the window |
| Collisions | Two agents want the same port or the same local database |
| Visibility | No single view of who is doing what, what is waiting on you, and what is done |
| Merging | Several branches finish and you rebase and land them by hand |
| Cost per task | Every task runs on whatever model the session uses, routine or hard |
| Shared knowledge | Each agent starts cold; what one found or broke isn't handed to the next |
| Reuse | Teams rewrite the same roles (architect, QA, git) in every repo |

Agent teams cover part of the coordination problem, but they are experimental, need an interactive session, and Anthropic's own guidance is to start with 3 to 5 teammates ([agent teams docs](https://code.claude.com/docs/en/agent-teams)). They don't schedule against CPU, RAM or plan limits.

## Who it's for

Anyone who ships code with Claude Code (or Codex or Gemini CLI), from one developer to a whole engineering organisation, on any language, framework or stack.

- **Individual developers** on Pro, Max, an API key or a company account: more agents running without babysitting, and a resumable process for every feature or fix.
- **Teams:** shared agents, skills, pipeline and config in the repo, so everyone works the same way and new joiners are productive on day one.
- **Organisations:** platform and engineering-enablement teams that want one standard: policy files (allowed models, autonomy limits, required gates), an audit log, a shared registry of agents and skills, and whichever Claude setup the company already uses (Team or Enterprise plan, API keys, Amazon Bedrock, Google Cloud or Microsoft Foundry).
- **Open-source maintainers:** issues become tasks, and contributions arrive as checked PRs with a summary.

The first real codebase is the maintainer's own project; early adopters come next from open source and small teams.

## Brand

The product is **Nestwork**, its mascot is **Owlly**, and developers type `owl`. A nest of agents, looked after by an owl that works while you sleep.

| Part | Choice | Why |
| --- | --- | --- |
| Product | Nestwork | An owl's nest where a team of agents works; free on npm as of December 2026 (`nestwork`, `nestwork-cli`, `@nestwork`) |
| Mascot | Owlly, the owl architect | Greets each session, takes requests, plans and dispatches; drawn in 4 lines of plain text |
| Command | `owl` (full: `nestwork`) | Short and tied to the mascot. `nest` is avoided: NestJS already installs a `nest` command |
| Tagline ideas | "A nest of agents that works while you sleep." / "Go to sleep. Owlly's got the shift." | To pick |

**Owlly, classic form.** Only the eyes and small extras change, so animations redraw a few characters.

```
 ,___,
 (o,o)
 /)  )
 -"-"-
```

| State | Eyes | Extra | Colour |
| --- | --- | --- | --- |
| Idle | `(o,o)` | blinks `(-,-)` every few seconds | default |
| Thinking | `(o,-)` / `(-,o)` | eyes glance side to side | blue |
| Needs you | `(O,O)` | `!` beside it | amber |
| Done | `(^,^)` | wings lift: `\(   )/` | green |
| Worried | `(;,;)` | none | yellow |
| Sleeping | `(u,u)` | rising `z` | muted |
| Error | `(>,<)` | none | red |

**Name checks so far.** No live "NESTWORK" trademark found in the US; the one earlier registration, for insurance services, was cancelled in 2020. A pending "NESTWORKS" application covers milling machines (Class 7), a different field. `nestwork.io` appears to be in use. Still to check: .com and .dev domains, the GitHub org name, and a proper trademark search in India and the US.

## Free and open source

Nestwork costs nothing to use or to run: MIT licence, every feature included, and nothing hosted by us.

- **Licence: MIT.** The simplest common licence: anyone, companies included, can use, change and share it, as long as the licence notice stays.
- **Zero-cost setup.** Code on GitHub (free for public repos), packages on npm (free), docs on GitHub Pages (`<you>``.github.io/nestwork`, no domain needed), CI on GitHub Actions (free for public repos).
- **No servers.** Everything runs on the developer's machine. Team features live in files and git repos the team already has.
- **Own work only.** Ideas from other plugins (for example Ponytail's restraint rules) are rebuilt in our own words. Copying any code or prompt needs its licence checked and credit given.
- **Plays well with others.** If a user already has a plugin that overlaps (Ponytail, a memory add-on), Nestwork detects it and turns its own module off instead of doubling up.

## Features

Every feature, the build phase it lands in, and the separate plugin it makes unnecessary. Most are switches in `.nestwork/config.yaml`, on by default; the agent and skill library only fills gaps; `owl doctor` lists what is on. Nothing needs a server, team features included: they use files and git repos the team already has.

| Feature | What it adds | Replaces the need for | Phase |
| --- | --- | --- | --- |
| Scheduler and usage pacing | CPU/RAM caps and a queue; pauses before the plan limit, resumes after it resets |  | 1 |
| Isolation | Own git worktree, ports and local database per agent |  | 1 |
| Fresh base | Fetches the base branch (main, dev, …) and starts every task from it; overlap check while planning; early rebase on drift |  | 1 |
| Dashboard and Owlly start page | Control room, morning summary, plain-language requests |  | 1 |
| Work log | Every action by every agent, on the dashboard and its own page | Session and activity trackers | 1 |
| Cost band | Tokens, cost and time per task; reuse rate; tests passed | Cost and usage trackers | 1 |
| Checkpoints and undo | Git snapshot per task; `owl undo <task>` |  | 1 |
| Crash-safe resume | Picks up from the event log after sleep or a closed terminal |  | 1 |
| Night shift | Queue before logging off; runs as usage allows; resumes after the limit resets |  | 1 |
| Task files and resume | `STATE.md` and one file per pipeline step; any session resumes cold |  | 1 |
| Autonomy modes | Step, gated or night shift; git and long-command switches |  | 1 |
| Agent and skill library | 8 agents, 20 skills, stack packs; the repo's own always win | Large agent and skill collections | 2 |
| Live sync of agents, skills and CLAUDE.md | New and edited files take effect on the next task; uncommitted edits reach agents' worktrees |  | 2 |
| Model routing and token budgets | Cheapest capable model; one tier up on failure; hard stop per task |  | 2 |
| Lean mode | Smallest correct change; reuse before writing; shortcuts marked for later | Restraint plugins such as Ponytail | 2 |
| Repo map, file summaries, context packs | One shared index and summaries keyed by commit; each agent starts with only what its task needs | Context and indexing tools | 2 |
| Quality gates | Tests, lint, types and acceptance criteria before "done" | Review and pre-commit add-ons | 2 |
| Delivery pipeline | Feature, bugfix and hotfix tracks; 17 steps; custom pipelines | Hand-written workflow skills | 2 |
| Plan review, manual check and hygiene gates | Adversarial plan review, a test script for the developer, a pre-commit sweep | Review and pre-commit add-ons | 2 |
| Prompt-cache-friendly prompts | Stable shared prefixes so repeated context costs less |  | 2 |
| Merge queue | Lands finished branches one at a time, rebases the rest, reruns QA |  | 3 |
| Shared journal and handoff notes | Outputs, findings, failures and decisions that survive compaction and agent switches | Memory and compaction add-ons | 3 |
| Risk score, protected paths, secret scan | High-risk diffs always go to a human |  | 3 |
| Permission profile per role | QA can't edit source; the Git agent can't edit files |  | 3 |
| Replay and "why?" | See what each agent saw and decided; ask why |  | 3 |
| Team layer in git | Shared agent/skill registry repo, organisation policies, audit log, cross-repo learnings |  | 4 |
| Work intake | Issues from GitHub, GitLab or Jira labelled `owl` become tasks; CI failures trigger a fix attempt |  | 4 |
| Approvals away from the desk | Slack, Teams or phone notifications with approve and reject |  | 4 |
| Golden tasks and skill health | Measured improvements; Owlly suggests fixes for weak skills |  | 4 |
| More runtimes and editors | Codex and Gemini CLI adapters; VS Code panel |  | 4 |

Agents and skills, model routing and the shared journal have their own sections below.

## Built-in delivery pipeline

Every task runs through one proven pipeline, adapted from the DEV-FLOW skill: the same steps for every developer, team and stack, with each step's result saved to a file so work can stop at any point and resume cold.

**Tracks.** Owlly picks one while planning and the developer confirms it.

| Track | When | Steps run |
| --- | --- | --- |
| Feature | New capability, anything user-visible | 0 to 16 |
| Bugfix | A defect in existing behaviour | All except 2 (repro and expected behaviour fold into 1); 12 only when the bug crosses modules |
| Hotfix | Production is broken and minutes matter | 1, 3, 4, 6, 7, 9, 13, 14, 16; only when asked for; skipped steps are logged as debt |

**The steps.**

| Step | What happens | Who | Saved to | Default model |
| --- | --- | --- | --- | --- |
| 0 | Project map, once per repo: purpose, stack, module map, data flow, extension points, landmines, test layout, exact commands | Owlly | `ARCHITECTURE.md`, `CONVENTIONS.md` | Opus |
| 1 | Requirements in one batch of questions: expected result first, scope, acceptance criteria, constraints; restated back for confirmation | Spec writer | `01-requirements.md` | Sonnet |
| 2 | Expected output, 2 or 3 approaches with trade-offs, a recommendation and a decision log; the developer approves one | Owlly | `02-solution-plan.md` | Opus |
| 3 | Code context from the project map, not a re-read of the repo: files to touch, patterns to copy, reusable pieces, blast radius | Owlly, wide scans by a subagent | `03-code-context.md` | Sonnet |
| 4 | Action plan precise enough that coding needs no design: ordered changes, build order with pause points, edge cases, test sketch, rollback | Owlly | `04-action-plan.md` | Opus |
| 5 | Plan review by a hostile senior architect on 11 criteria; up to 3 loops, then a person decides | Reviewer | `05-plan-review.md` | Opus |
| 6 | Fresh base: fetch, start from the latest base branch, re-check the plan if its files changed | Daemon | `STATE.md` | Haiku, only to re-check the plan |
| 7 | Feature code only, following the plan and the named pattern files; split across parallel agents where the plan allows | Developers | the code, `07-implementation.md` | Sonnet |
| 8 | Code review of the real diff as BLOCKER, SHOULD FIX or NIT; blockers loop back to step 7 | Reviewer | `08-code-review.md` | Opus |
| 9 | Manual check: a numbered test script with exact expected results; the developer replies PASS or names the failure | Developer (gate) | `09-manual-test.md` | Haiku |
| 10 | Tests, only now, mirroring the repo's own test style; never asserting buggy behaviour | QA | test files | Sonnet |
| 11 | Run and triage: each failure judged test wrong, code wrong or flaky; assertions never weakened | QA | `11-test-report.md` | Sonnet |
| 12 | Regression and end-to-end: full suite, the user journey, every item on the blast-radius list | QA | `12-e2e-report.md` | Sonnet |
| 13 | Hygiene sweep: no narration comments, debug lines, dead code, secrets or stray `.only` | Reviewer | `13-hygiene.md` | Haiku |
| 14 | Sync with the base branch; overlaps resolved with judgement; verdict READY or BLOCKED | Git agent | `STATE.md` | Haiku; Sonnet on conflicts |
| 15 | Human summary (before and after, how it works, files, testing, review pointers) and a small update to the project map | Owlly | `SUMMARY.md`, `ARCHITECTURE.md` | Sonnet |
| 16 | Commit and PR after approval, or a printed commit runbook, depending on the git setting | Git agent | PR description from `SUMMARY.md` | Haiku |

The restated requirements (1), the approach (2), the plan after review (5), the manual check (9), escalations and the push or merge (16) wait in "Needs you".

**Task files on disk.** The file is the memory: a step counts as done only when its file is saved and `STATE.md` is updated.

```
.nestwork/
  ARCHITECTURE.md      # step 0, kept current by step 15; committed for the whole team
  CONVENTIONS.md       # exact install, build, lint, test commands; committed
  config.yaml          # committed
  pipelines/           # custom pipelines; committed
  tasks/               # git-ignored
    014-bulk-drag/
      STATE.md         # the resume contract, under 40 lines
      01-requirements.md ... 13-hygiene.md
      SUMMARY.md
```

`STATE.md` holds the task, track, base commit, each step's status (done, in progress, not started, blocked), the one-line goal, files touched, open blockers and the next step with its model. The dashboard reads it, and any new session resumes from it without re-deriving anything.

**Rules every step follows**

- Each step declares what it reads and writes, and reads nothing else; wide scans go to a subagent and only its summary comes back.
- No production code before step 7 and no test code before step 10, enforced by per-step permissions.
- Review loops stop after 3 rounds and go to a person with the disagreement written out.
- If a step shows the requirement itself was wrong, the task goes back to step 1 instead of patching around it.
- When context runs low: finish the current atomic change, save, note exactly where it stopped, and continue in a fresh session.
- From the plan on: no hard-coding, no magic numbers, no copy-paste with two values changed; comments explain why, never what.

**Custom pipelines.** Teams edit the built-in pipeline or add their own in `.nestwork/pipelines/`: skip, add or reorder steps, change models and gates. Organisation policies can require some steps, such as code review and hygiene, in every pipeline.

## Autonomy modes and organisation policies

How much runs without asking is a setting, not a product decision: the same tool serves a developer who approves every step and a team running agents overnight.

| Mode | What stops for a person | Good for |
| --- | --- | --- |
| Step | Every step: nothing runs without a go-ahead (the DEV-FLOW style) | Building trust in the tool, sensitive code |
| Gated (default) | The approach, the reviewed plan, manual checks, push and merge, escalations | Day-to-day work |
| Night shift | Only escalations; allow-listed commands only, no network, no pushes; inside the container sandbox from phase 3; results wait for review in the morning | Queued work while away |

**Other switches, per developer or repo**

- **Git:** the Git agent commits and opens the PR after approval, or prints a commit runbook and never touches git itself.
- **Long commands:** agents run builds and tests in their own worktrees, or hand slow commands to the developer and wait for the output.
- **Browser:** agents don't drive a browser for UI checks; UI work gets a manual test script (step 9).

**Organisation policies.** An organisation keeps one policy file in a shared git repo and points every repo at it. Repos and developers can make rules stricter, never looser.

- The highest autonomy mode allowed, per repo or branch
- Allowed models, and token budgets per task or developer
- Steps every pipeline must keep, such as code review, hygiene and regression
- Protected paths, and actions that always need a person: push, merge, migrations
- Where agents may reach on the network
- Which Claude setup to use: Team or Enterprise plan, API keys, Amazon Bedrock, Google Cloud or Microsoft Foundry
- Where the audit log lives: every approval, by whom and when, kept as files in git

No server is involved: policies, the shared registry of agents and skills, and the audit log are all git repos the organisation already runs.

## Agents and skills: bring your own, built-ins fill the gaps

The tool uses whatever agents and skills the codebase already defines, and supplies its own only for roles that are missing. It works like Spring's `@ConditionalOnMissingBean`: the user's definition wins, ours is the default.

Lookup order for every role a pipeline needs:

1. **Repo:** `.claude/agents/` and `.claude/skills/`, the team's own versions
2. **User:** `~/.claude/agents/` and `~/.claude/skills/`, personal versions
3. **Built-in library:** architect, spec writer, UI/UX designer, frontend developer, backend developer, QA engineer, reviewer, Git agent

Claude Code already reads the first two scopes, and its subagent definitions already carry a `model`, a `tools` list and a body. The built-in library can ship as a Claude Code plugin, so it uses Claude Code's own mechanism instead of a parallel one.

- **Source is always visible:** the dashboard tags each agent *repo*, *user* or *built-in*.
- **`owl doctor`** lists the roles a pipeline needs and where each one will come from.
- **`owl eject qa`** copies the built-in QA agent into the repo for the team to edit; from then on, the repo's version wins.
- **Built-ins stay generic:** they describe the role, not a stack. Stack details come from the repo's `CLAUDE.md` and the journal.

**Built-in agents at launch (8).** Agents are roles: who does the work, on which model, with which tools.

| Agent | What it does | Default model | Can |
| --- | --- | --- | --- |
| Owlly (architect) | Turns a request into a plan, splits it into tasks, assigns agents, asks for approval | Opus to plan; Sonnet for context and summaries | Read the code and plan; no code edits |
| Spec writer | Requirements interview, acceptance criteria and edge cases before coding starts | Sonnet | Read, write docs |
| UI/UX designer | Screen states, components, accessibility notes | Sonnet | Read, write specs and UI code |
| Frontend developer | UI and client logic | Sonnet | Read, edit, run tests |
| Backend developer | APIs, services, database migrations | Sonnet | Read, edit, run tests |
| QA engineer | Writes and runs tests, triages failures, sends bugs back as subtasks | Sonnet; Haiku to run suites | Read, edit tests, run tests |
| Reviewer | Reviews plans and diffs for correctness, readability and security; runs the hygiene sweep | Opus | Read only, comment |
| Git agent | Commits, branches, PRs, rebases; asks before any push | Haiku | Git commands only |

Later: debugger (reproduce, then fix), refactorer, DevOps/CI, docs writer, dependency updater, security reviewer.

In the delivery pipeline, Owlly runs steps 0, 2 to 4 and 15; the spec writer step 1; the reviewer steps 5, 8 and 13; developers step 7; QA steps 10 to 12; and the Git agent steps 14 and 16.

**Built-in skills at launch (20).** Skills are procedures written as Markdown that any agent can load.

| Group | Skill | What it covers |
| --- | --- | --- |
| Planning | `plan-and-split` | Request to tasks with owners, dependencies and model tiers |
| Planning | `acceptance-criteria` | Testable "done means" lists |
| Planning | `repo-onboarding` | Scans a new repo and drafts a `CLAUDE.md`: stack, commands, conventions |
| Building | `api-design` | Naming, errors, paging, versioning |
| Building | `safe-db-migration` | Reversible migrations, no table locks, a backfill plan |
| Building | `ui-component` | Loading, empty and error states; accessibility basics |
| Testing | `write-tests` | Unit and integration tests following the repo's own patterns |
| Testing | `run-and-triage` | Runs tests, separates flaky from real failures, reports the cause |
| Quality | `review-checklist` | Correctness, edge cases, naming, dead code |
| Quality | `security-checklist` | Injection, auth, secrets, unsafe input (OWASP basics) |
| Git | `conventional-commits` | Commit message format |
| Git | `open-pr` | PR title, summary, test notes |
| Git | `safe-rebase` | Rebases without losing work; stops on conflicts |
| Nestwork | `journal-entry` | How to record an output, finding or failure so later agents can trust it |
| Pipeline | `project-map` | Writes and updates `ARCHITECTURE.md` and `CONVENTIONS.md` |
| Pipeline | `plan-review` | Hostile architect review on 11 criteria, with a verdict |
| Pipeline | `task-summary` | `SUMMARY.md`: before and after, how it works, files, testing, review pointers |
| Testing | `manual-test-script` | Numbered steps with exact expected results, mapped to acceptance criteria |
| Quality | `pre-commit-hygiene` | Narration comments, debug lines, dead code, secrets, stray `.only` |
| Git | `commit-runbook` | Commands, files to stage and the PR text, for developers who commit by hand |

**Stack packs.** `owl init` detects the stack and adds a small skill pack: React/Next.js, Spring Boot/Java, Node/Express, Python (Django, FastAPI), Go.

A pipeline is roles plus the skills each loads; QA, for example, uses `write-tests`, `run-and-triage` and `journal-entry`. Launch stays small on purpose: the journal shows which built-ins teams override most, and those get improved first.

## Staying in sync with your agents, skills and CLAUDE.md

Nestwork never keeps its own copy of the team's agents, skills or guidelines: every task picks up the latest version, and edits take effect without a restart.

**Agent and skill files**

- **No caching.** Each task starts a fresh `claude` session in its worktree, and Claude Code reads agent and skill files when a session starts, so every new task uses the latest version.
- **File watcher** on `.claude/agents/`, `.claude/skills/` and the user-level folders:
  - **Added:** the agent appears on the dashboard tagged *repo*, and Owlly can assign it work, using the file's description to know what it is for.
  - **Edited:** new tasks use the new version.
  - **Deleted:** the role falls back to the built-in.
- **Running tasks finish on the version they started with.** The work log records which version each run used, so nothing changes mid-task and results stay explainable.
- **A broken file never stops work.** Nestwork keeps the last good version, Owlly shows the worried face, and `owl doctor` shows the error and line.
- **Branch switches** change the files on disk; the watcher picks them up the same way.

**Guidelines in CLAUDE.md**

- **Claude Code loads them.** Every agent runs the official CLI inside a project folder, so each session reads the project, user and nested `CLAUDE.md` files itself. Nestwork doesn't copy or rewrite them.
- **Your rules beat our defaults.** If `CLAUDE.md` says "use pnpm" or "no default exports", built-in agents and skills follow it. Lean mode and other built-in guidance are added on top, never instead.
- **Nestwork reads it too.** Owlly uses it when planning (stack, structure, conventions), and quality gates take the test, lint and type-check commands from it. When it changes, Settings shows the commands detected so they can be confirmed.
- **Missing file.** `owl init` offers a draft from the `repo-onboarding` skill, saved only after review.
- **Learnings never edit it silently.** Verified journal findings can become a suggested `CLAUDE.md` change that the developer approves.

**Uncommitted edits**

Agent worktrees start from a commit, so uncommitted edits to `CLAUDE.md` or `.claude/` would be invisible to agents. At task start, Nestwork copies the current versions from the main folder into the worktree; the Git agent restores the committed versions before committing, so those files never slip into an agent's PR. The dashboard notes "using your uncommitted CLAUDE.md" whenever this happens.

## Starting from the latest code

Before any coding task starts, Nestwork fetches the base branch and builds the agent's worktree from it, so agents never write code on top of stale files and merge conflicts stay rare and small.

1. **Base branch.** The repo's default branch on the remote (`origin/main`, `origin/dev` or whatever the team uses), detected by `owl init` and changeable in Settings.
2. **Fetch, never pull.** The daemon runs `git fetch origin <base>`. The developer's own folder and uncommitted work are never touched.
3. **Fresh worktree.** Each task's worktree and branch start from `origin/<base>` as just fetched.
4. **Overlap check while planning.** Owlly compares the files each planned task will touch with each other and with what just landed on the base branch. Tasks that would edit the same files run one after another, not side by side.
5. **Catch drift during long tasks.** The daemon re-fetches every few minutes. If the base branch changes a file an agent is editing, the agent rebases early and the work log says so, instead of hitting the conflict at merge time.
6. **Rebase before review.** The merge queue rebases onto the latest base and reruns QA before any PR or merge.

- **Offline or no remote:** falls back to the local base branch, and the dashboard shows "base not fetched".
- **Credentials:** uses the developer's existing git login; Nestwork stores none.
- **Network:** only the daemon fetches. Agents get no general network access; the Git agent may reach the git remote only, and every push asks first.

## Model routing

The scheduler picks a model for every run: the cheapest one likely to do the task well, moving up a tier only when it fails. Most token savings come from not paying for Opus on routine work.

Pipeline steps carry their own defaults (see Built-in delivery pipeline): thinking steps on Opus, typing on Sonnet, command steps on Haiku. The rules below then adjust each task.

**How a model is chosen**

1. **Bounds from the agent file.** Each agent can set a floor and a ceiling ("QA: never Opus"). A fixed model in the file, or `--model` on the command, always wins.
2. **Rate the task** with cheap signals: task type, files and modules touched, new design vs routine edit, and how this agent did on similar tasks. Rules cover most cases; a short Haiku call settles the unclear ones.
3. **Start at the default tier** for that rating.
4. **Escalate on failure.** Two failed attempts (tests red, build broken, review rejected) retry one tier up, with the failure attached.
5. **Learn.** Record model, task type, pass or fail, attempts and tokens per run; after enough runs, the defaults come from this repo's results instead of the table below.

| Task type | Starting tier |
| --- | --- |
| Commit messages, running tests, renames, summaries | Haiku |
| Feature work, bug fixes, tests | Sonnet |
| Architecture, hard bugs, code review, failed retries | Opus |

**Two rules that keep it honest**

- "Best result" is measured, not guessed: tests pass, build green, human approval, fewer retries. Without those signals the router can't tell whether a saving cost quality.
- The user can always override it, per run or per agent. A router that guesses wrong with no override gets switched off.

The dashboard shows the model each run used and the tokens saved against an all-Opus baseline.

## Shared journal

Every agent writes short structured entries when it finishes, and every new agent starts with the few entries most relevant to its task. QA knows what the developer changed, and the next agent doesn't repeat a failure someone already solved.

| Entry | What it records | Example |
| --- | --- | --- |
| Output | What was produced and where | plan.md for T-412; PR #57 |
| Finding | A fact about the codebase | Auth tokens are checked in `AuthFilter`, not in controllers |
| Failure | What broke, why, what fixed it | Theme reset after logout: state wasn't persisted; fixed in T-412.5 |
| Decision | A choice made while planning, with its reason; later steps may not quietly re-decide it | Cursor paging, not offsets: stable when rows are inserted |

**How agents use it**

- **At start:** the top few entries matching the task's files and type are added to the agent's prompt.
- **During the run:** an MCP tool, `journal.search`, for anything else.
- **At finish:** the agent writes its entries; the scheduler checks them against the run's results.

**Rules that keep it trustworthy** (a known failure of agent memory: a wrong entry spreads to every agent that reads it)

- **Verified or not.** An entry counts as verified only when a person verifies that entry, or a check shows a recorded failure was fixed; a person's own feedback counts as verified by them. Passing checks or approving a task does not verify its other notes. Unverified entries are shown as hints, never as facts.
- **Tied to code, and it expires.** Each entry links to the files or commit it describes; when that code changes, the entry is flagged as possibly stale.
- **Small and ranked.** Agents get the top few entries, never the whole log, so prompts stay short and old results don't crowd out the task.

Storage is local (SQLite in `.nestwork/`). `owl journal export` writes the verified findings to a `LEARNINGS.md` the team can review and commit. Claude Code already has `CLAUDE.md`, per-subagent memory and cross-session messaging; the journal differs by being shared across every agent and run in the repo, structured, and checked against results.

## Architecture

The CLI talks to one local daemon. The daemon decides what runs, where and on which model, then drives the agent CLIs underneath; nothing reaches Anthropic except through the official CLIs.

```
 developer
    │  owl run · dash · approve · merge · doctor · eject      (or /owl inside Claude Code)
    ▼
┌──────────────┐   local socket   ┌──────────────────────────────────────────────────────┐
│  owl CLI     │ ───────────────▶ │  nestwork daemon (one per repo)                      │
│  + Ink TUI   │ ◀─── events ──── │                                                      │
└──────────────┘                  │  scheduler ◀── resource monitor (CPU/RAM caps)       │
                                  │     │      ◀── usage pacer (plan limits)             │
                                  │     ▼                                                │
                                  │  pipeline engine ── model router ── quality gates    │
                                  │     │                                                │
                                  │  git manager (fetch base, worktrees, merge queue)    │
                                  │  event store + journal (SQLite in .nestwork/)        │
                                  │  file watcher (.claude/, CLAUDE.md)                  │
                                  └───────────────┬──────────────────────────────────────┘
                                                  │ one adapter per agent CLI
                                  ┌───────────────┼───────────────┬──────────────────────┐
                                  ▼               ▼               ▼
                             claude -p       codex (phase 4)  gemini (phase 4)
                             (official, unmodified, signed in by the developer)
```

The scheduler (highlighted) is built first. Each agent CLI sits behind one adapter (start, stream output, stop, report usage), so adding Codex or Gemini CLI is one class. Events and journal entries share one local store, and a team that outgrows git-based sharing can add NATS or Kafka later without changing the components.

## Terminal experience

Everything works from the shell, and one dashboard command opens the control room. Designs of both are on the [design canvas](https://claude.ai/artifact/4Jj7xJtfW3Diiy7qbdwuW5).

| Command | What it does |
| --- | --- |
| `owl init` | Finds the repo's agents, skills and pipeline; reports gaps the built-ins will fill |
| `owl up --max-cpu 75% --max-ram 12G --pace claude` | Starts the local daemon with resource caps and usage pacing |
| `owl run "<task>"` or `--from tasks.md` | Queues one task or a batch |
| `owl dash` | Opens the dashboard |
| `owl approve <agent>` | Approves a plan, a push or a merge waiting on you |
| `owl merge --queue` | Lands finished branches in order |
| `owl doctor` | Checks Claude login, CLIs, agents and skills |
| `owl eject <role>` | Copies a built-in agent into the repo to customise |
| `owl journal export` | Writes verified findings to `LEARNINGS.md` |
| `owl attach <task>` | Reopens a task's live output from another terminal |
| `owl status` | Each task's pipeline progress and next step |
| `owl next` | Runs the next step of a task (step mode) |
| `owl step <n>` · `owl redo <n>` | Jumps to or re-runs a pipeline step |
| `owl bugfix "<one-liner>"` · `owl hotfix "<one-liner>"` | Starts a task on the bugfix or hotfix track |
| `owl mode step\|gated\|night` | Switches the autonomy mode |

## Owlly: the start page and the way in

Owlly is the face of the architect agent and the one place a developer talks to. Typing a request in plain words is enough; commands stay for power users and scripts.

```
 ,___,   you   › add search to the app, and fix the flaky checkout test
 (o,-)   owlly › Two tasks. search-v2 takes the feature track and stops at
 /)  )           step 5 for your OK on the plan (opus). flaky-checkout takes
 -"-"-           the bugfix track and starts now (sonnet; haiku runs suites).
```

Owlly's four jobs:

- **Start page.** Each session opens with a greeting and what changed since you left: done, failed, waiting on you, usage left. Then 2 or 3 suggested next steps, picked with `1` to `3`.
- **Helper.** Press `?` or ask ("why is be-dev-2 paused?") and get a plain answer.
- **Orchestrator.** Turns a request into a plan, shows it, waits for approval, then dispatches through the scheduler, router and journal.
- **Status at a glance.** Its face shows the state of everything (states in Brand).

Where Owlly sits: full size on the start page; face only at the right end of the dashboard key bar; face only or off (`--no-mascot`) at 80 columns.

## Terminal UI design

The UI is what developers judge the tool by every day, so it has to be easy to read at a glance and smooth under load. Screens for review are on the [design canvas](https://claude.ai/artifact/4Jj7xJtfW3Diiy7qbdwuW5): dashboard, agent detail, approval prompt, command palette, 80-column view, visual system, Owlly, the start page, and all six dashboard pages (overview, work log, modules, journal, cost, settings).

**Principles**

- **Keyboard first, mouse optional.** Every action has a key; `?` lists them; `:` opens a command palette that finds any action, recent command or screen.
- **Fits any terminal.** Usable at 80 columns, comfortable at 120, more panels at 200 and up.
- **Two ways in.** Plain commands print short output plus `--json` for scripts and CI; `owl dash` is the full-screen control room.
- **Calm by default.** Amber is the only loud colour and always means "needs you". Every status also has a symbol (● running, ◐ needs you, ‖ paused, ○ queued, ✓ done, ✗ failed), so nothing relies on colour alone.
- **Nothing hidden.** Every agent shows what it's doing, on which model, at what cost, and why it's waiting. Every screen's header shows the folder and git branch Claude is running in (dir \~/code/my-app ⎇ main); an agent's own screen shows its worktree and branch.
- **Familiar patterns.** Panels like lazygit, drill-down like k9s, resource bars like htop.
- **Themes.** Dark, light and high contrast; follows the terminal's palette; honours `NO_COLOR`.

**Smoothness rules**

- Redraw only what changed; never clear the whole screen.
- Cap redraws at about 30 per second.
- Keys respond instantly, even while agents stream output.
- Same layout on every screen, so nothing jumps.

**Owlly's animation rules**

- Loops of 2 to 6 frames at 8 to 12 frames per second; only the eyes and small extras change.
- It moves only when the state changes; idle is a blink every 4 to 6 seconds.
- Respects reduced-motion settings; `--no-mascot` turns it off.
- Falls back to plain ASCII automatically over SSH, in CI or with `NO_COLOR`.

**Tech.** Ink (React for the terminal) in TypeScript: Claude Code itself is built on it, it fits npm distribution, and contributors already know React.

**Dashboard pages.** Switched with `1` to `6`, or from the command palette.

| Page | Shows |
| --- | --- |
| 1 Overview | Agents, resource bars, needs you, queue, merge queue, and the latest work-log lines |
| 2 Work log | Every action by every agent, newest first; filter by agent, task, kind or time; open any line to replay that step |
| 3 Modules | Every built-in module: on/off, what it did today (tokens saved, gates passed, entries written) |
| 4 Journal | Outputs, findings and failures, verified or not, with the files they cover |
| 5 Cost | Tokens and cost per task, agent and model; savings against an all-Opus baseline |
| 6 Settings | Limits, pacing, models, safety, git, commands from CLAUDE.md, look, login and data |

Every task row on the overview also shows its track and pipeline progress, for example `feature ███████▓░░░░░░░░░ 7 build` (█ done, ▓ now, ░ to do, · skipped by the track).

## Install and first run

A new user should go from nothing to agents running in three commands: install, `owl init`, `owl run`. Everything else is optional.

**Before installing**

- Claude Code installed and signed in (`claude` works in the terminal), or an `ANTHROPIC_API_KEY`
- The project is a git repo

**Install, once per machine**

```bash
npm install -g nestwork      # or: brew install <you>/tap/nestwork
owl doctor                  # checks claude, git, login, CPU/RAM
```

**All install methods.** Every channel is free to publish. Launch ships the first four; the rest follow by phase.

| Method | Command | For | When |
| --- | --- | --- | --- |
| npm (main) | `npm install -g nestwork` | Most developers; Node is already there for Claude Code | Launch |
| Try without installing | `npx nestwork init` | Trying it once on a repo | Launch |
| Claude Code plugin | `/plugin marketplace add <you>/nestwork`, then `/plugin install nestwork@nestwork` | People who live inside Claude Code: adds the built-in agents, skills and `/owl` commands | Launch |
| Per project, pinned | `npm i -D nestwork`, then `npx owl …` | Teams keeping everyone on one version | Launch |
| Homebrew tap | `brew install <you>/tap/nestwork` | Mac users who prefer brew | Phase 2 |
| Single binary + install script | `curl -fsSL <you>.github.io/nestwork/install.sh \| sh` | Machines without Node, servers | Phase 2 |
| Docker image (GitHub container registry) | `docker run ghcr.io/<you>/nestwork` | Night-shift sandbox and CI | Phase 3 |
| GitHub Action | `uses: <you>/nestwork-action@v1` | CI failures to fix attempts, issue intake | Phase 4 |
| Windows: Scoop, later winget | `scoop install nestwork` | Windows developers | Later |
| From source | `git clone`, `pnpm install`, `pnpm link` | Contributors | Always |

Homebrew needs its own tap (`<you>/tap`) until the formula is popular enough to be accepted into Homebrew's main collection.

**Set up, once per repo**

```bash
cd my-app
owl init
```

`owl init` reads the repo's own agents (`.claude/agents/`), skills (`.claude/skills/`) and `CLAUDE.md`, lists the missing roles, and fills them from the built-in library, so a repo with no setup works at once. It creates a `.nestwork/` folder holding the config, event log and journal. The config, project map and custom pipelines are committed so the team shares them; task files, the event log and the journal are git-ignored.

**Day to day**

```bash
owl up --max-cpu 75% --max-ram 12G      # start the daemon with limits
owl run "add dark mode toggle"          # one task
owl run --from tasks.md                 # or a batch
owl dash                                # watch everything
owl approve arch-1                      # approve a plan or a push
owl merge --queue                       # land finished branches in order
owl down                                # stop; queued work waits for next time
```

**Customising (optional)**

- **Own agent:** add a Markdown file to `.claude/agents/`, the format Claude Code already reads; Nestwork picks it up.
- **Change a built-in:** `owl eject qa` copies it into the repo to edit.
- **Model per agent:** `model:` in the agent file, or `--model opus` for one run.
- **Caps and pacing:** `.nestwork/config.yaml`; pipeline steps and their order go in .nestwork/pipelines/.

**For a team**

Each developer installs the CLI and signs in with their own Claude account. What the team shares lives in the repo: agents, skills, `.nestwork/config.yaml` and `LEARNINGS.md`. Team mode with remote runners comes later and uses API keys.

**For an organisation.** Point every repo at the organisation's policy repo in `.nestwork/config.yaml`, publish shared agents and skills from a registry repo, and keep whichever Claude setup the company already has. Nothing needs installing beyond the CLI on each machine.

**Ways to use it**

1. **Talk to Owlly:** `owl` alone opens the start page; type requests in plain words.
2. **Dashboard:** `owl dash`, the control room with its six pages.
3. **Plain commands:** `owl run`, `owl approve`, `owl merge` and the rest, with `--json` for scripts.
4. **Inside Claude Code** (plugin): `/owl run …`, `/owl status`, `/owl approve` without leaving the session.
5. **Headless:** in CI or the night-shift container, with no screen.
6. **Later:** a VS Code panel, and approvals from Slack, Teams or a phone.

**Updating and removing**

- Update with `npm update -g nestwork`; `owl doctor` says when a new version is out.
- Remove with `npm rm -g nestwork`, and delete `.nestwork/` from the repo if wanted. Nothing else is left on the machine.

## Subscription, auth and terms

The tool works with a Claude subscription only by driving the official, unmodified `claude` CLI that each developer has logged into themselves. It never touches Claude logins or tokens.

**What the terms allow and forbid** (from Claude Code's [legal and compliance page](https://code.claude.com/docs/en/legal-and-compliance) and the [Agent SDK plan article](https://support.claude.com/en/articles/15036540))

- Third-party developers may not offer Claude.ai login, route requests through Free, Pro, Max or Ultra credentials for their users, or collect, store or intermediate Claude credentials or session tokens.
- An end user signing in to the unmodified Claude Code binary with their own subscription is allowed.
- Advertised plan limits assume ordinary, individual use of Claude Code and the Agent SDK.
- As of the 7 October 2026 update, `claude -p` and the Agent SDK still draw from subscription limits when signed in with a plan. A separate credit for them was announced for June 2026 and then paused.
- Products may say they run Claude Code, but may not use the Claude Code or Anthropic name or logo in their own product name.
- Anthropic enforces this; third-party tools that reused subscription logins were blocked in early 2026.

**Design rules that follow**

- **Bring your own login.** `owl doctor` checks that `claude` is installed and signed in; otherwise it falls back to `ANTHROPIC_API_KEY`.
- **No credential handling.** No sign-in screen, no reading `~/.claude` credentials, no proxying requests.
- **Pacing is a compliance feature.** Fifteen agents at once can look like more than ordinary use; caps and pacing keep a user inside their plan.
- **Team mode and remote runners use API keys**, each billed to the key owner. Nestwork never runs anyone's subscription anywhere but their own machine; doing so is what the terms forbid.
- **Billing is a setting**, because the rules have changed twice in 2026.
- **The name can't contain "Claude Code".**

* **Company accounts and cloud providers:** whatever Claude Code is set up with (Team or Enterprise plan, API key, Amazon Bedrock, Google Cloud, Microsoft Foundry) works unchanged and is billed to that account.

This reads the published terms; it isn't legal advice. Re-check the legal page before launch.

## Landscape and risks

Running agents in parallel is already solved well enough for small numbers; the opening is everything around it at 10 or more agents. The biggest risk is Anthropic building the same thing into Claude Code.

| Already available | Covers | Leaves open |
| --- | --- | --- |
| Claude Code worktrees + manual sessions | File isolation | Machine load, pacing, visibility, merging |
| Subagents | Focused helpers inside one session | Parallel long-running work, cross-run memory |
| Agent teams (experimental) | Lead + teammates, shared task list, messaging | Interactive only, 3 to 5 teammates advised, no resource or plan scheduling |
| Claude Squad and similar | Several sessions side by side | Scheduling, routing, journal, merge queue |

| Risk | Mitigation |
| --- | --- |
| Anthropic ships scheduling or a dashboard natively | Stay model-agnostic (Codex, Gemini CLI); make routing and the journal the core value, not the parallelism |
| Terms or billing for `claude -p` change again | Billing as a setting; API-key path always works |
| Routing saves tokens but lowers quality | Route on measured results; easy override; show savings and pass rates side by side |
| Journal spreads wrong findings | Verified flag, expiry tied to code, small ranked context |
| Developers resist another layer | Zero-config start: `owl init` works on a repo with no setup; everything stays plain files in the repo |
| Claude Code's flags and output format change | One adapter per CLI, with recorded-output tests, so a change breaks one class |

## Build order

Ship the scheduler and dashboard first: "run 15 Claude Code agents without your laptop freezing or hitting your limit" is a pitch developers will try today. Each later phase starts only when the one before meets its exit check.

1. **Scheduler + dashboard.** Queue, CPU/RAM caps, usage pacing, worktree/port/database isolation, terminal dashboard with Owlly's start page, Claude Code adapter, work log, cost band, checkpoints and undo, night shift (no container yet: allow-listed commands only, no network, no pushes), task files with STATE.md resume, autonomy modes.
   - Exit check: 15 agents run on one laptop for a day with no freeze and no plan exhaustion.
2. **Agents, skills, pipeline + model routing.** Repo-first lookup with the built-in library, `doctor` and `eject`, rule-based routing with escalation, token budgets, lean mode, repo map and context packs, quality gates, the delivery pipeline with project map, plan review, manual check and hygiene gates.
   - Exit check: a repo with no agent files runs a full pipeline; routing cuts tokens with no drop in pass rate.
3. **Shared journal + merge queue.** Structured entries, verified flag, expiry, `journal.search`, ordered merging with rebase and QA rerun, risk score and secret scan, permission profiles, the Docker sandbox image for night shift and CI, replay and "why?".
   - Exit check: fewer repeated failures across runs; five parallel branches land without manual rebasing.
4. **Team and integrations.** Team layer in git (shared registry, policies, audit log), work intake from GitHub, GitLab or Jira issues and CI, approvals from Slack, Teams or phone, golden tasks and skill health, Codex and Gemini CLI adapters, VS Code panel.

## Success metrics

The product works if a developer runs more agents at once, spends fewer tokens per finished task, and steps in less often. Targets are open until the first week of dogfooding gives a baseline.

| Metric | How it's measured |
| --- | --- |
| Agents running in parallel per developer | Peak concurrent runs per day |
| Machine freezes | Runs paused or killed for CPU or RAM; developer-reported stalls |
| Plan exhaustion mid-task | Runs stopped by a usage-limit error |
| Tokens per finished task | Total tokens, all attempts, per task that reached merge |
| First-attempt pass rate by model | Tests and review passed on the first try, per tier |
| Repeated failures | Failures matching an existing journal entry |
| Manual interventions | Approvals, rebases and restarts the developer did by hand |
| Retention | An opt-in survey after 4 weeks (no telemetry by default), plus npm downloads and GitHub stars |

## Open questions

- [ ] Name: `Nestwork` chosen, with the command owl. Still to check: .com and .dev domains, the GitHub org name, and a trademark search in India and the US.
- [ ] Early adopters: which open-source projects and small teams to invite first?
- [ ] Pricing: decided. Free and open source (MIT), every feature included.
- [ ] How does the daemon read plan usage reliably: rate-limit errors in `claude -p` stream output, or another signal?
- [ ] Language: TypeScript is the recommendation, since the UI is Ink. Go (single binary) or Java (the maintainer's strongest stack) only if that matters more?
- [ ] Codex and Gemini CLI in phase 1, or Claude Code only until the core works?
- [ ] Gates in custom pipelines: which may a team drop, and which does the organisation policy always keep? (On or off by default is settled by the autonomy modes.)
- [ ] Windows: supported from the start, or macOS and Linux first?
- [ ] Team transport: git-based sharing first. Does anything need NATS or Kafka at all, given the zero-money budget?

* [ ] Owlly as a name: confirm no other developer tool uses it as a brand.
* [ ] Pick the tagline.
* [ ] Safety for unattended runs: which permission mode headless agents use, which commands they may run, whether they get network access, and which of night shift's phase 1 limits can relax once it runs in the container.

- [ ] Uncommitted CLAUDE.md and `.claude/` edits: copy them into agent worktrees by default (and restore before commit), or only ever use committed versions?

* [ ] Is gated the right default for new users, or should they start in step mode?
* [ ] Commit the project map (`ARCHITECTURE.md`, `CONVENTIONS.md`) by default, or keep it local?

## Sources

- [Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance): authentication rules, usage-limit wording, naming rules
- [Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540): how `claude -p` is billed on a plan, updates of 15 June and 7 October 2026
- [Claude Code: Orchestrate teams of Claude Code sessions](https://code.claude.com/docs/en/agent-teams): agent teams status, limits, team size guidance, subagent scopes and `model` field
- [The Register, 20 February 2026](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access): Anthropic blocking third-party tools that reused subscription logins
- [Ideation whiteboard](https://claude.ai/artifact/YFaNix3qhrEgPDJXg5nSd3): early architecture sketch and terminal mock-ups, under the old working name "fleet"

* [NESTWORK trademark record (dead)](https://markinton.com/trademark/nestwork-85513067) and [NESTWORKS application, Class 7](https://markinton.com/trademark/nestworks-99489197): name checks

- [Nestwork terminal UI design canvas](https://claude.ai/artifact/4Jj7xJtfW3Diiy7qbdwuW5): dashboard, detail, approval, palette, 80-column view, visual system, Owlly, start page, and the six dashboard pages
