# Night shift limits

Night runs have nobody watching, so they get less than a daytime run. These limits apply when the autonomy mode is `night`, or the task is marked `--night`. There is no container yet (P3.06 is open); the limits are the allow-list and the pipeline rules below.

| Rule | Where it is enforced |
| --- | --- |
| `--permission-mode dontAsk` and `--permission-prompts none`: anything not allowed is denied, nothing waits for an answer | `pipeline/engine.ts` (every agent run, day or night) |
| No `WebFetch` or `WebSearch`: removed from the model with `--disallowedTools` | `pipeline/night-limits.ts` |
| No open-ended `Bash`. A step that may run commands gets only the repo's gate commands (`gates.test`, `gates.lint`, `gates.types`) and read-only git (`status`, `diff`, `log`, `show`, `branch --list`) | `pipeline/night-limits.ts` |
| Protected paths (`safety.protected`) cannot be edited: each is passed as a denied `Edit(glob)` | `pipeline/night-limits.ts` |
| Each role keeps its own limit on top: planners and reviewers edit nothing, QA edits test paths only (`permissions`) | `daemon/src/permissions.ts` |
| Changes that look like they hold a secret are escalated instead of offered for push (`safety.secretScan`) | `pipeline/engine.ts` |
| No push. A push approval waits for the morning; the push step asks before it acts | `pipeline/engine.ts` (`gate: person`, `before`) |
| `--setting-sources project`, so the developer's own wider allow rules do not apply | `pipeline/engine.ts` |
| Never `--bare` for a plan login | `adapter-claude/src/args.ts` |
| Every denied call is a `run.denied` event, shown in the work log and listed on the morning start page | `scheduler/run-recorder.ts`, `tui/src/model/live.ts` |

**Review against the safety rules (done in the build, not by a separate Opus pass):** credentials are never read or stored; nothing outside the worktree is writable beyond what `Edit` and `Write` already allow inside it; no network tool is available except git, which is read-only here; nothing is killed for resources. The build step can still edit and write files inside its worktree, which is the point of the step. Gate commands run code from that worktree with your user's rights, which only a sandbox would contain.

**Manual check for the developer:** in a scratch repo, set mode to `night`, queue a task, approve its plan, and confirm in `owl dash` that the work log shows no web calls, that any refused call appears as `denied …`, and that the branch is not pushed until you approve the push.
