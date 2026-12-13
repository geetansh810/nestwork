<p align="center">
  <img src="https://raw.githubusercontent.com/geetansh810/nestwork/main/brand/logo.png" alt="Nestwork" width="660">
</p>

# Nestwork

[![npm](https://img.shields.io/npm/v/nestwork)](https://www.npmjs.com/package/nestwork)
![license](https://img.shields.io/badge/license-MIT-blue)

**Give Claude Code a list of tasks, then review the results instead of babysitting terminals.**

Nestwork runs several Claude Code agents at once on your machine. Each task gets its own branch, goes through plan, build and checks, and stops when it needs your OK. One terminal screen shows all of it.

<p align="center">
  <img src="https://raw.githubusercontent.com/geetansh810/nestwork/main/brand/demo.gif" alt="Nestwork in a terminal: typing a request, the task list, approving a plan, reading an agent's diff and the token page" width="900">
</p>

<p align="center"><sub>Recorded from the built-in demo, with sample data.</sub></p>

## Try it in one minute

No repo, no setup and no Claude usage needed. You need Node 22.12 or newer.

```bash
npm install -g nestwork
owl --demo
```

Press `esc` then `d` for the dashboard. There, arrows move, `?` lists the keys and `q` quits.

## Why use it

One Claude Code session is great for one task. With four or five, your time goes on watching them.

| When you run several sessions by hand | With Nestwork |
| --- | --- |
| You open terminals and worktrees yourself | `owl run "…"` queues a task; each gets its own worktree, branch and port |
| You keep checking who is stuck or waiting | One list, with what needs you on top |
| Your laptop slows to a crawl | CPU, RAM and agent limits hold new runs back; running ones are never killed |
| Work dies when your plan limit runs out | Runs pause at 80% of your usage window and resume after it resets |
| Every task uses the same model | Each step has its own model, and moves up only after repeated failures |
| Each session re-reads the repo from scratch | Agents share a repo map and short notes about what they found |
| "Done" means the agent said so | Your own test, lint and type commands must pass |
| You rebase and merge branches one by one | `owl merge --queue` rebases, re-checks and lands them in order |

**Use it if** you often have several independent tasks, or want work to carry on while you are away, and you are happy to review a branch at the end.

**Skip it if** you have one quick change, or want to think a problem through in a conversation. Plain Claude Code is better for that.

## Use it on your repo

You also need git and [Claude Code](https://claude.com/claude-code), installed and signed in.

```bash
cd your-repo
owl init                  # writes .nestwork/config.yaml
owl doctor                # checks claude, git, Node and your machine
owl up                    # starts the background service
owl run "add dark mode"   # queue a task
owl dash                  # watch it
```

Before your first run, open `.nestwork/config.yaml` and check the commands under `gates`: that is how Nestwork decides whether work passes.

When a task waits for you, press `a` in the dashboard, or:

```bash
owl status                          # what is running, what waits on you
owl approve 1                       # carry on
owl reject 1 --feedback "use X"     # do that step again
```

Run `owl down` to stop the service.

## What happens to a task

```
your request → plan → [you approve] → build → your checks → [you approve] → push
                                        └─ failed? retried, then on a stronger model
```

Pick how thorough it should be:

| Track | For | Steps | You approve |
| --- | --- | --- | --- |
| `quick` (default) | small changes | plan, build, checks, summary, push | plan, push |
| `feature` | new features | design, review, tests, end-to-end and more | design, plan, manual check, push |
| `bugfix` | bugs | the feature track without design and end-to-end | plan, manual check, push |
| `hotfix` | urgent fixes | plan, build, checks, hygiene, push | push |

```bash
owl run "add team invites" --track feature
owl bugfix "login loops on Safari"
```

The `feature` track is thorough and costs accordingly: in one test run, a one-line function took 24 agent runs and about 427k tokens. Use `quick` for small work.

## Is it safe?

- **Your login stays yours.** Nestwork drives the `claude` program you signed into. It never reads or stores credentials.
- **Nothing is merged unless you run the merge**, and nothing is force-pushed.
- **Secrets and risk are checked** before a push. The scan will not catch every secret.
- **Protected files** (CI, migrations, keys, `.env*`) are locked in unattended night runs.
- **It is not a sandbox.** Agents run on your machine, and your check commands run code they wrote.
- **It all runs locally.** There is no Nestwork server. Phone alerts and GitHub issues are optional and off until you set them up.

## Cost

Nestwork is free and MIT licensed. The agents use your own Claude plan or API key, and several agents use it several times as fast.

## Status

Early release: expect rough edges. In real runs the full feature pipeline went from request to push, and the merge queue landed 4 of 6 parallel branches, holding back 2 on real conflicts. The container sandbox is not built, and Codex, Gemini and the VS Code panel have not been tried with real accounts or a real editor.

## More

The [guide](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md) covers everything else:

- [agents and skills](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#agents-and-skills): use your repo's own, or the built-in ones
- [shared journal](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#journal-and-safety) and [merge queue](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#merging)
- [night runs](https://github.com/geetansh810/nestwork/blob/main/docs/NIGHT-SHIFT.md), [approvals on your phone](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#approvals-on-your-phone), [GitHub issues](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#github-issues)
- [team policies](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#organisations), [Codex and Gemini](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#codex-and-gemini), [VS Code panel](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#vs-code-panel)
- [all commands](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md#commands)

## Develop

```bash
git clone https://github.com/geetansh810/nestwork.git
cd nestwork
pnpm install && pnpm build && pnpm test
pnpm lint && pnpm typecheck
cd packages/cli && npm link       # use your build as `owl`
```

TypeScript, ESM, Node 22, pnpm workspace. Tests use a fake `claude` and never call the real API. `scripts/demo-gif/record.sh` records the GIF again (needs ffmpeg and Python 3).

| Document | What is in it |
| --- | --- |
| [`docs/PROGRESS.md`](https://github.com/geetansh810/nestwork/blob/main/docs/PROGRESS.md) | what is done and what is next; read first |
| [`docs/01-IDEATION.md`](https://github.com/geetansh810/nestwork/blob/main/docs/01-IDEATION.md) | the product and its terms |
| [`docs/02-IMPLEMENTATION-PLAN.md`](https://github.com/geetansh810/nestwork/blob/main/docs/02-IMPLEMENTATION-PLAN.md) | the build plan |
| [`docs/03-DESIGN-IMPLEMENTATION.md`](https://github.com/geetansh810/nestwork/blob/main/docs/03-DESIGN-IMPLEMENTATION.md) | how the terminal UI follows the designs |
| [`docs/CLAUDE-CLI-CONTRACT.md`](https://github.com/geetansh810/nestwork/blob/main/docs/CLAUDE-CLI-CONTRACT.md) | what Nestwork relies on in the `claude` CLI |
| [`docs/EXIT-CHECK.md`](https://github.com/geetansh810/nestwork/blob/main/docs/EXIT-CHECK.md) | the checks that close each phase |
| [`docs/GUIDE.md`](https://github.com/geetansh810/nestwork/blob/main/docs/GUIDE.md) | every feature in detail |

MIT licensed.
