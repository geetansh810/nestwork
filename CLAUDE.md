# Nestwork

Nestwork is a free, MIT-licensed CLI and local daemon (command `owl`) that runs many Claude Code agents in parallel on one machine. It keeps them within CPU, RAM and plan-usage limits, routes each run to the cheapest capable model, and shows everything in a terminal dashboard. Owlly, an ASCII owl, is the architect agent and the start page.

## Where things are

- `docs/PROGRESS.md`: **read first in every session.** Which step is done, which is next.
- `docs/02-IMPLEMENTATION-PLAN.md`: the build plan, step by step (P1.01, P1.02, …).
- `docs/03-DESIGN-IMPLEMENTATION.md`: how to build the terminal UI from the designs.
- `docs/01-IDEATION.md`: the product: what, why, features, terms. Read the sections a step names, not all of it.
- `design/png/`: what each screen should look like. `design/tokens.json`: colours and symbols. `design/sample-state.json`: demo data.
- `reference/DEV-FLOW.md`: the workflow the built-in pipeline is based on.

## How to work

- **One step at a time.** Do the next step in `PROGRESS.md`, and only that step. Start a task only when the developer says go.
- **When a step is done,** tick it in `PROGRESS.md` with one line on what changed and what's next. This keeps sessions resumable and short.
- **Match the model to the work:** Opus to plan and review, Sonnet to write code, Haiku to run commands and summarise. The plan names a model per step.
- **Slow commands:** for long installs, builds, load tests or real `claude` runs, print the command for the developer to run and wait for the pasted output. Don't run it and block the session.
- **No browser or UI automation for checks.** For anything visual, give numbered test steps with the exact expected result, and wait for the developer to confirm.
- **No git commits or branches.** At the end of a step, hand over the commands to stage and commit, with a commit message. Write it the way a person would.
- **Read only what the step needs.** Use the plan's section references.
- **If the plan is wrong,** stop. Update the plan, note it in `PROGRESS.md`, then continue.

## Code rules

- TypeScript strict, ESM, Node 22+, pnpm workspace. Tests with vitest next to the code.
- **Events are the truth:** every state change is an event in the store; projections are rebuilt from events.
- **Adapters** are the only code that knows a CLI's flags or output format.
- **TUI colours and symbols** come from the generated tokens, never hard-coded.
- **Comments explain why, never what.** No narration comments, debug output, dead code or `.only` left behind.
- **No magic numbers:** limits, timings and defaults live in config or named constants.
- **Unknown events:** an unknown field or event type from the `claude` CLI is logged and skipped, never fatal.

## Never

- Read, store or forward Claude credentials or session tokens, or offer a Claude sign-in. Drive only the developer's own signed-in `claude` binary.
- Pass `--bare` to `claude` for a developer signed in with a plan. Bare mode skips the subscription login. See plan section 2.
- Kill a running agent to free CPU or RAM. Caps stop new runs from starting; they never stop existing ones.
- Put "Claude Code" or "Anthropic" in a product or package name.
- Call the real Claude API from the test suite. Use `fake-claude` and the recorded fixtures.

## Commands

Fill these in during P1.01:

- Install: `pnpm install`
- Build: `pnpm build`
- Test: `pnpm test`
- Lint and types: `pnpm lint && pnpm typecheck`
