# Nestwork

Run many Claude Code agents in parallel on one machine. Nestwork keeps them inside your CPU, RAM and plan-usage limits, sends each run to the cheapest model that can do it, and shows everything in a terminal dashboard. It drives your own signed-in `claude`; it never touches credentials.

```bash
npm i -g nestwork        # needs Node 22 and a signed-in claude
owl init                 # in a git repo
owl up && owl run "add dark mode"
```

Then `owl` opens the start page, `owl dash` the dashboard, `owl status` a short text answer. Every command has `--json`.

## What you get in phase 1

- A daemon that runs up to N agents in separate git worktrees, with CPU, RAM and port caps. Caps stop new runs from starting; they never kill running ones.
- Usage pacing from the usage Claude itself reports, and a night-shift window.
- A quick pipeline: plan (you approve) → fresh base → build → tests, lint, types → summary → push (you approve). Modes: `step`, `gated`, `night`.
- Crash-safe: every state change is an event; `kill -9` the daemon and `owl up` resumes.
- A terminal dashboard, start page, agent screen with diffs, approval prompts, command palette, work log, cost and settings pages. Try it without a daemon: `owl --demo`.

## Commands

`init`, `up`, `down`, `run "<task>"` (or `--from tasks.md`), `status`, `approve`/`next`, `reject --feedback`, `attach`, `mode step|gated|night`, `pause`, `resume`, `undo`, `merge`, `journal`, `replay`, `why`, `doctor`, `dash`. Exit codes: 0 ok, 1 error, 2 waiting on a person.

## Journal and safety

Agents leave short notes about the repo and read each other's. A note counts as verified only when your checks pass or you approve the work; it goes stale when the code it describes changes. `owl journal` lists them and `owl journal export` writes the verified ones to `LEARNINGS.md`.

Before a push or merge, changes are scanned for secrets and scored for risk. Changes to `safety.protected` paths are never merged unless you name the task. Reviewers and planners cannot edit files, and QA edits test paths only.

## Merging

`owl merge` lists finished, pushed branches. `owl merge --queue` lands them in order: each is rebased onto the latest base, your checks run again, and the base is fast-forwarded on the remote. `owl merge <task>` lands one. Nothing is merged unless you run it.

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
```

TypeScript, ESM, Node 22, pnpm workspace. Start with `CLAUDE.md` and `docs/PROGRESS.md`. The plan is `docs/02-IMPLEMENTATION-PLAN.md`; the phase 1 exit check is `docs/EXIT-CHECK.md`; night limits are in `docs/NIGHT-SHIFT.md`.

MIT licensed.
