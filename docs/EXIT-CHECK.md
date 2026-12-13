# Exit checks

## Phase 1

**Goal:** 15 agents on one laptop for a day with no freeze and no plan exhaustion.

### 1. Accelerated test (automatic)

`pnpm test` runs `packages/daemon/src/load.test.ts` for a few seconds: 15 fake agents with CPU load, rate-limit bursts, crashes and denied tools. It checks that nothing deadlocks, no event is lost (sequence numbers are contiguous and the projections rebuild to the same state), and the agent cap is never passed. The key-to-screen time with 15 agents streaming is checked in `packages/tui/src/responsiveness.test.tsx` (median under 100 ms).

For the real two-hour run:

```bash
LOAD_SECONDS=7200 pnpm exec vitest run packages/daemon/src/load.test.ts
```

### 2. Real day (you run it)

In a real repo you are happy to let agents work on (a copy of it is safest):

1. `owl init`, read `.nestwork/config.yaml`, confirm the three gate commands.
2. `owl doctor`: everything ✓.
3. `owl up --max-agents 15 --max-cpu 75% --max-ram 12G --pace claude`.
4. Queue a day of work: put 20 to 30 small tasks in `tasks.md` as a list and run `owl run --from tasks.md`.
5. Open `owl` (start page) and `owl dash`. Approve plans and pushes as they come.
6. At the end of the day check, and write down:
   - Did the laptop stay responsive (typing, scrolling, other apps)? Did the dashboard keys feel instant?
   - Did any run die from lack of memory? (`owl status`, `.nestwork/logs/`)
   - Did Claude's usage stay under the pause point? `owl status` shows `usage` and `paused · usage pacing`.
   - Did `owl down` then `owl up` bring every task back? Try `kill -9 <daemon pid>` once and `owl up`.
7. Tell me what you saw: anything that froze, anything that surprised you.

### Visual checks (you compare with `design/png/`)

`owl dash --demo` and `owl --demo` draw the sample story. Compare at 120×36 and 80×26 (and 200×36 for the wide layout) with: 01 overview, 02 agent detail (enter, then `2`), 03 approval (`a`), 04 palette (`:`), 05 narrow, 07 Owlly, 08 start page, 09 work log (`2`), 12 cost (`5`), 13 settings (`6`).

## Phase 2

**Goal:** a repo with no agent files runs a full pipeline, and routing cuts tokens with no drop in pass rate.

1. In a scratch repo with a remote and no `.claude/` folder: `owl init`, `owl doctor`, `owl up`.
2. `owl run "<small task>" --track feature` and approve each gate. Expected: it reaches `done`, and `owl doctor` shows every role as built-in.
3. Routing: run the same set of tasks with `routing.mode: auto` and again with `--model opus`. Expected: fewer tokens (cost page, `5`) with the same number of tasks passing. Use several tasks; one pair proves little.

## Phase 3

**Goal:** fewer repeated failures across runs, and five parallel branches land without manual rebasing.

1. In a scratch repo with a remote, queue five small tasks and approve each through to push.
2. `owl merge --queue`. Expected: all five show `landed` with no rebasing by you. Real conflicts show as `blocked`.
3. `owl journal`. Expected: notes from the runs as `?` hints; `✓` only on fixed check failures and your rejection feedback. `owl journal verify <id>` turns a hint into `✓`.
4. Fewer repeated failures needs real use over many tasks: watch for the same failure recurring after it is in the journal.
