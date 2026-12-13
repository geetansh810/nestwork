<p align="center">
  <img src="https://raw.githubusercontent.com/geetansh810/nestwork/main/brand/logo.png" alt="Nestwork" width="660">
</p>

# Nestwork

[![npm](https://img.shields.io/npm/v/nestwork)](https://www.npmjs.com/package/nestwork)

Run many Claude Code agents in parallel on one machine. Nestwork keeps them inside your CPU, RAM and plan-usage limits, picks a model for each step, and shows everything in a terminal dashboard. It drives your own signed-in `claude`; it never reads or stores credentials.

**Status:** early release. Scheduling, pipelines, the dashboard, the journal and the merge queue are built; the Docker sandbox is not. Expect rough edges.

## Install

You need Node 22.12 or newer, git and a signed-in [Claude Code](https://claude.com/claude-code) CLI.

```bash
npm install -g nestwork         # puts `owl` on your PATH
```

To look around without a repo or any usage: `owl --demo`.

To run it from source instead, you also need pnpm:

```bash
git clone https://github.com/geetansh810/nestwork.git
cd nestwork
pnpm install && pnpm build
cd packages/cli && npm link
```

## Start

```bash
cd your-repo
owl init                        # writes .nestwork/config.yaml
owl doctor                      # checks claude, git, Node, this machine and your agents
owl up
owl run "add dark mode"
owl                             # start page; `owl dash` for the dashboard
```

Read the `gates` commands that `owl init` wrote before the first run. `owl status` gives a short text answer, and `owl approve <task>` or `owl reject <task> --feedback "…"` answers what waits on you.

## How a task runs

Each task gets its own git worktree and branch, taken from the latest base. It goes through a pipeline of steps, and some steps wait for you.

| Track | Steps | You approve |
| --- | --- | --- |
| `quick` (default) | plan, build, checks, summary, push | plan, push |
| `feature` | requirements, design, plan, plan review, build, code review, manual check, tests, e2e, hygiene, push | design, plan, manual check, push |
| `bugfix` | the feature track without design and e2e | plan, manual check, push |
| `hotfix` | plan, build, checks, hygiene, push | push |

Choose with `owl run "…" --track feature`, or `owl bugfix "…"` and `owl hotfix "…"`. The autonomy mode sets how often it stops: `step` after every step, `gated` at the approvals above, `night` with no one watching.

## Agents and skills

Nestwork uses what your repo already has. For each role it takes the agent or skill in the repo's `.claude/`, then yours in `~/.claude/`, then the built-in one. `owl doctor` shows which. `owl eject <name>` copies a built-in into the repo so you can change it.

## Limits and cost

- **Machine:** CPU, RAM, port and agent caps stop new runs from starting. They never stop a running one.
- **Plan usage:** runs pause at 80% of your usage window (`pacing.pauseAt`), from what `claude` itself reports, and resume after it resets.
- **Models:** each step has a default model; after repeated failures a step moves up a tier. Set `routing.mode: fixed` to turn that off, or `--model` for one task.
- **Tokens:** each task has a budget. A short repo map and file summaries go into prompts so agents re-read less.

## Journal and safety

Agents leave short notes about the repo and read each other's. Notes are hints (`?`) until you verify one (`v` on the journal page, or `owl journal verify <id>`). Only two kinds start out verified (`✓`): a failed check that a later build fixed, and the feedback you give when rejecting work. It goes stale when the code it describes changes. `owl journal` lists notes and `owl journal export` writes the verified ones to `LEARNINGS.md`.

- Changes are scanned for known secret patterns and scored for risk before a push or merge. The scan will not catch every secret.
- `safety.protected` paths (CI files, migrations, keys, `.env*` and more) are locked in night runs and never merged unless you name the task.
- Planning and review roles cannot edit files. QA edits test paths only (`permissions.testPaths`).
- Night runs get no web tools and no open-ended shell. See [`docs/NIGHT-SHIFT.md`](https://github.com/geetansh810/nestwork/blob/main/docs/NIGHT-SHIFT.md).

Agents run on your machine, not in a container. The limits above are permission rules, not a sandbox: your gate commands run code the agents wrote.

## Merging

`owl merge` lists finished, pushed branches. `owl merge --queue` lands them in order: each is rebased onto the latest base, your checks run again, and the base is fast-forwarded on the remote. `owl merge <task>` lands one. Nothing is merged unless you run it, and nothing is force-pushed.

## Golden tasks and skill health

A golden task is a saved task you rerun to see whether a changed agent or skill still does its job.

```bash
owl golden add slugify --task "Add a slugify(text) function" --expect "npm test"
owl golden run slugify      # or `owl golden run` for all of them
owl golden                  # pass or fail and tokens, against the run before
```

It is stored in `.nestwork/golden/<name>.yaml` with the commit it starts from, so commit it with the repo. Files in `.nestwork/golden/<name>/` are copied in just before the checks: tests the agent never saw.

A golden run asks nobody, never pushes, neither reads nor writes the journal, runs with the night-run tool limits, and throws its worktree away. A run that would have asked you counts as failed. Each run uses your plan like any other task, and one run of each is weak evidence: models vary from run to run.

`owl health` shows, for each skill, how many of the tasks that used it had work sent back by a review or a check. It tells you where to look, not what is to blame.

## Approvals on your phone

`owl notify setup` creates a private [ntfy](https://ntfy.sh) topic. Subscribe to it in the ntfy app, then run `owl notify test`. A running daemon picks it up without a restart. When a task needs you, you get a notification with **Approve** and **Reject** buttons. Reject runs the step again; to say what to change, use `owl reject --feedback` at the terminal.

- Only the repo name, task title and kind of approval are sent. `--detail` also sends the plan or summary text, which then sits on the ntfy server.
- The topic works like a password: anyone who knows it can read the notifications and press the buttons. It is stored in `~/.nestwork/notify.yaml`, never in a repo.
- Each button is signed and answers only its own question.
- `--no-buttons` notifies only. `--server` and `--token` use a protected or self-hosted ntfy. `owl notify off` removes it all.
- Night-mode approvals are not sent; they wait for the morning. The public server allows about 250 messages a day.

Your computer has to be on and `owl up` running: it asks the ntfy server for answers, and nothing connects in to your machine.

## GitHub issues

`owl intake` queues the open issues labelled `owl`, each one once, using your own signed-in [`gh`](https://cli.github.com) (install it and run `gh auth login`). `owl intake --dry-run` only lists them. The label, track and limit are under `intake` in the config.

Anyone can write an issue, so treat the label as the decision to hand it to an agent. Read the issue before you label it, and read the plan before you approve it. A task from an issue always:

- runs with the night-run tool limits: no web tools, no open-ended shell, protected paths locked
- stops for your approval of the plan before any code is written
- gets the issue text quoted and marked as someone else's

The author can still edit an issue after you label it, and your gate commands run whatever code the agent wrote. These limits lower the risk; they are not a sandbox.

## Organisations

Put a `policy.yaml` in a git repo your developers can read, and name it in each project's config:

```yaml
organisation:
  policy: git@example.com:acme/nestwork-policy.git
```

```yaml
# policy.yaml: every key is optional
maxMode: gated                     # step, gated or night
allowedModels: [haiku, sonnet]
tokenBudgetPerTask: 1000000
pauseAt: 70
requiredSteps: [code review, hygiene]
personSteps: [plan review]         # these always wait for a person
protected: ["deploy/**"]
secretScan: true
highRiskAt: 40
roles: { developer: tests }        # full, tests or read-only
registry: git@example.com:acme/agents.git   # agents/*.md and skills/*/SKILL.md
audit: git@example.com:acme/audit.git       # one file per approval and merge
```

A policy only makes rules stricter. A pipeline without a required step is refused, so `requiredSteps` can rule out the `quick` track. Shared agents rank below the repo's and the developer's own. The daemon refreshes the policy every 15 minutes, keeps the last copy when offline, and will not start if it never got one.

The policy is applied on each developer's machine, by their own copy of Nestwork. It guards against mistakes, not against someone who edits their config to remove it.

## Codex and Gemini

A pipeline step can be done by Codex or Gemini CLI instead, for example to have a second model review the work. Install the CLI, sign in to it yourself, then add `cli:` to a step in `.nestwork/pipelines/<name>.yaml`:

```yaml
  - n: 8
    name: code review
    role: reviewer
    model: opus
    cli: codex # the only new line
    promptFile: step-code-review.md
```

A Claude model name on such a step is ignored: the CLI uses its own default, or `codex.model` / `gemini.model` from the config, or a `model:` of its own on the step. Set `codex.binary` or `gemini.binary` in the config if it is not on your path.

These CLIs have a sandbox rather than a list of allowed tools. Steps that edit nothing run read-only, and web search is off. Claude does the step instead, and the run says why, when it needs limits they cannot apply: night, issue and golden runs, roles that may only read or only edit tests, steps that only run the checks, and repos that restrict models. Gemini cannot run commands, so its reviews get the diff in the prompt.

Tested with codex-cli 0.177.4 and gemini 0.73.0 against a stand-in model, not yet with a real account.

## VS Code panel

Shows the tasks of the running daemon, with approve, reject, pause and resume. After `pnpm build`:

```bash
code --extensionDevelopmentPath="$PWD/packages/vscode" /path/to/your/repo
```

Run `owl up` in that repo, then click the owl in the activity bar.

## Upgrading

`owl init` never overwrites your pipeline files. When a newer version adds something to the built-in ones, `owl doctor` says so, and `owl init --upgrade` adds just that to your copies.

## Commands

| Command | What it does |
| --- | --- |
| `init`, `doctor` | set up a repo, check the machine |
| `up`, `down` | start and stop the daemon |
| `run`, `bugfix`, `hotfix` | queue work; `run --from tasks.md` queues a list |
| `status`, `attach` | see what is running, follow one task |
| `approve` / `next`, `reject` | answer what waits on you |
| `mode`, `step` | set autonomy for the daemon or one task |
| `pause`, `resume`, `redo`, `undo` | control a task |
| `replay`, `why` | see what an agent did, what it was given and why that model |
| `journal`, `merge` | shared notes, landing branches |
| `intake` | queue labelled GitHub issues |
| `notify` | approvals on your phone |
| `golden`, `health` | measure agents and skills |
| `eject`, `dash` | customise a built-in, open the dashboard |

Every command has `--json`. Exit codes: 0 ok, 1 error, 2 waiting on a person.

## Checks

`owl init` reads the test, lint and type commands from `CLAUDE.md`, else from the repo's build files. They live under `gates` in `.nestwork/config.yaml`, where you can add your own. A `gates` step in a pipeline runs all of them, or only those it lists:

```yaml
- n: 11
  name: run tests
  kind: gates
  checks: [lint, e2e]
```

## Claude Code plugin

`packages/plugin` adds `/owl:status`, `/owl:run` and `/owl:approve`. Load it with `claude --plugin-dir packages/plugin`.

## Develop

```bash
pnpm install && pnpm build && pnpm test
pnpm lint && pnpm typecheck
```

TypeScript, ESM, Node 22, pnpm workspace. Tests use a fake `claude` and never call the real API.

| Document | What is in it |
| --- | --- |
| [`docs/PROGRESS.md`](https://github.com/geetansh810/nestwork/blob/main/docs/PROGRESS.md) | what is done and what is next; read first |
| [`docs/01-IDEATION.md`](https://github.com/geetansh810/nestwork/blob/main/docs/01-IDEATION.md) | the product and its terms |
| [`docs/02-IMPLEMENTATION-PLAN.md`](https://github.com/geetansh810/nestwork/blob/main/docs/02-IMPLEMENTATION-PLAN.md) | the build plan |
| [`docs/03-DESIGN-IMPLEMENTATION.md`](https://github.com/geetansh810/nestwork/blob/main/docs/03-DESIGN-IMPLEMENTATION.md) | how the terminal UI follows the designs |
| [`docs/CLAUDE-CLI-CONTRACT.md`](https://github.com/geetansh810/nestwork/blob/main/docs/CLAUDE-CLI-CONTRACT.md) | what Nestwork relies on in the `claude` CLI |
| [`docs/EXIT-CHECK.md`](https://github.com/geetansh810/nestwork/blob/main/docs/EXIT-CHECK.md) | the checks that close each phase |

MIT licensed.
