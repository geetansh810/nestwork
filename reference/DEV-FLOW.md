# DEV-FLOW

A resumable, token-budgeted pipeline for shipping one feature or one bug fix. The unit of work is **one step per invocation**. Every step ends at a hard stop. When tokens run out mid-flow, the next session reads `STATE.md` and starts the next step cold — it never needs to re-derive what was already done.

---

# **0. PRIME DIRECTIVES — apply to every step, no exceptions**

**D1 — Never start without a GO.** If Geet asks a question, answer the question. Do not open files, do not plan, do not write code. Before any step that changes state, state what you are about to do in ≤3 lines and wait for an explicit go-ahead. "Should I?" always precedes "Doing it."

**D2 — One step, then stop.** Never chain steps. Never "continue while I'm at it." Finish the step, write its artifact, print the step-footer, stop. Geet decides when the next step runs and on which model.

**D3 — Don't block on the terminal.** You may run only fast, read-only, non-interactive commands yourself: `git status`, `git branch --show-current`, `git log --oneline -n 20`, `git diff --stat`, `ls`, `cat`, `rg`/`grep`, `find`. Everything else — installs, builds, test runs, dev servers, migrations, `git pull`/`merge`, anything interactive or slower than ~5s — is **handed to Geet**: print the exact command in a copy-paste block, say what output you need back, and stop. Do not run it and wait.

**D4 — Never do UI/browser testing.** No browser automation, no screenshots, no clicking. Write a numbered manual test script with exact steps and exact expected results, hand it over, and wait for Geet's verdict.

**D5 — Never touch git history.** No `git add`, `commit`, `push`, `checkout -b`, `stash`, or branch switching — ever, at any step. The whole flow happens on the current working branch (`dev` by default). Branching and committing are Geet's manual acts. Your final output is a command list, not an action.

**D6 — Read only what the step declares.** Each step below has a `Reads:` line. Read those files and nothing else. If a step genuinely needs to scan >5 files or a wide area of the codebase, delegate to a subagent and keep only its summary in context — never pull raw file dumps into the main session.

**D7 — No production code before Step 7. No test code before Step 10.** Planning steps produce markdown only. Step 7 writes feature code only — zero test files. Test files exist only from Step 10 onward.

**D8 — Write it down, don't remember it.** Every step's conclusions go into its artifact file. Context is disposable; the artifact is the memory. A step is not complete until its file is on disk and `STATE.md` is updated.

---

# **1. SESSION START PROTOCOL**

Run this on *every* invocation of the skill, before anything else.

1. **Resolve the flow root.** Ask Geet once per session:
    
    > "Flow root for this session? (default: `.devflow/` at repo root)" Default is `<repo-root>/.devflow/`. If `.devflow/` is not in `.gitignore`, say so once and give him the one-line command to add it. Never commit it.
    > 
2. **Read `<flow-root>/STATE.md`.**
    - Missing, or Geet says "new" → go to **Step 1** (after Step 0 check below).
    - Present → print the 4-line status block and ask whether to run the next step, redo the current one, or jump elsewhere. Do **not** auto-run.
3. **Step 0 check.** If `<flow-root>/ARCHITECTURE.md` does not exist, tell Geet Step 0 must run once for this repo, and stop.

**Status block format:**

Copy

```
Flow:   014-bulk-component-drag   (FEATURE)
Done:   0 ✓  1 ✓  2 ✓  3 ✓  4 ✓  5 ✓  6 ✓  7 ✓
Next:   Step 8 — Architect review of implementation
Model:  Opus     Run: /dev-flow next
```

**Invocation forms:** `/dev-flow new` · `/dev-flow next` · `/dev-flow status` · `/dev-flow step <n>` · `/dev-flow redo <n>` · `/dev-flow bugfix <one-liner>`

---

# **2. ON-DISK LAYOUT**

Copy

```
<flow-root>/                      # gitignored
├── ARCHITECTURE.md               # written once (Step 0), updated every Step 15
├── CONVENTIONS.md                # commands, lint/test/build, house style (Step 0)
└── <NNN-slug>/                   # one folder per feature/bugfix
    ├── STATE.md                  # the resume contract — small, always current
    ├── 01-requirements.md
    ├── 02-solution-plan.md
    ├── 03-code-context.md
    ├── 04-action-plan.md
    ├── 05-plan-review.md
    ├── 07-implementation.md      # running changelog of what was actually written
    ├── 08-code-review.md
    ├── 09-manual-test.md
    ├── 11-test-report.md
    ├── 12-e2e-report.md
    ├── 13-hygiene.md
    └── SUMMARY.md                # the human deliverable (Step 15)
```

`STATE.md` is the only file every step reads. Keep it under 40 lines.

**markdown**Copy

```markdown
# STATE
flow: 014-bulk-component-drag
track: FEATURE            # FEATURE | BUGFIX | HOTFIX
branch: dev
started: 2026-09-12

## Steps
0 ✓  1 ✓  2 ✓  3 ✓  4 ✓  5 ✓  6 ✓  7 ✓  8 ⟳  9 ·  10 ·  11 ·  12 ·  13 ·  14 ·  15 ·  16 ·
# ✓ done   ⟳ in progress / looped back   · not started   ✗ blocked

## One-line goal
Drag-select multiple canvas components and move them as one group.

## Files touched so far
src/canvas/SelectionLayer.tsx · src/canvas/useDragGroup.ts · src/store/canvasSlice.ts

## Open blockers
- none

## Next
Step 8 — Architect review of implementation — model: Opus
```

---

# **3. TRACK SELECTION**

Decided in Step 1. It only changes which steps are skipped.

| **Track** | **When** | **Steps run** |
| --- | --- | --- |
| **FEATURE** | New capability, new surface, anything user-visible | All 0–16 |
| **BUGFIX** | Defect in existing behaviour | 0,1,3,4,5,6,7,8,9,10,11,13,14,15,16 — Step 2 folds into Step 1 (repro + expected behaviour *is* the output expectation); Step 12 only if the bug sits on a cross-module path |
| **HOTFIX** | Prod is broken, minutes matter | 1,3,4,6,7,9,13,14,16 — Geet must say "hotfix" explicitly. Log the skipped steps in SUMMARY as debt |

---

# **4. MODEL MATRIX**

Run each step on the cheapest model that can do it well. State the model in the step footer; if the current session is on the wrong one, tell Geet to switch (`/model opus` · `/model sonnet` · `/model haiku`) **before** the step runs, not after.

| **Step** | **Work** | **Model** | **Why** |
| --- | --- | --- | --- |
| 0 | Codebase map | **Opus** | One-time, highest leverage — every later step depends on it |
| 1 | Requirements interview | **Sonnet** | Structured Q&A |
| 2 | Output expectation + solution options | **Opus** | Real design decisions, trade-offs |
| 3 | Codebase context load | **Sonnet** | Targeted reading, delegate wide scans to a subagent |
| 4 | Action plan | **Opus** | The plan *is* the product |
| 5 | Architect review of plan | **Opus** | Adversarial review needs the strong model |
| 6 | Pull latest | **Haiku** | Print commands, read output |
| 7 | Implementation | **Sonnet** | Plan is done; this is execution |
| 8 | Architect review of code | **Opus** | Catches what Sonnet rationalised |
| 9 | Manual test script | **Haiku** | Transcribe acceptance criteria into steps |
| 10 | Write tests | **Sonnet** | Mechanical from the plan + code |
| 11 | Test report / fix loop | **Sonnet** | Read failures, patch |
| 12 | E2E / regression | **Sonnet** | Reasoning over integration surface |
| 13 | Pre-commit hygiene | **Haiku** | Mechanical cleanup |
| 14 | Sync with dev | **Haiku** → Sonnet if conflicts | Commands; conflicts need judgement |
| 15 | Summary + arch doc update | **Sonnet** | Writing from artifacts already on disk |
| 16 | Commit instructions | **Haiku** | Template fill |

Rule of thumb: **thinking → Opus, typing → Sonnet, typing out commands → Haiku.**

---

# **5. THE STEPS**

Every step ends with this footer, verbatim, then **stop**:

Copy

```
─────────────────────────────
✅ Step N complete — <name>
Artifact: <path>
Next:     Step N+1 — <name>   |   Model: <model>
          /dev-flow next
─────────────────────────────
```

---

# **Step 0 — Codebase map (once per repo)**

**Reads:** the repo · **Writes:** `ARCHITECTURE.md`, `CONVENTIONS.md` · **Model:** Opus

Run once, then never again — every future flow reads the output instead of re-parsing the code. Delegate the scanning to subagents by area; keep only summaries in the main context.

`ARCHITECTURE.md` must contain, and nothing more:

- **Purpose** — what the system does, in 3 lines
- **Stack & runtime** — languages, frameworks, versions, how it boots
- **Module map** — table: module → directory → responsibility → its public seam
- **Data flow** — request/event path end to end, one paragraph + a small diagram
- **State & persistence** — stores, schemas, caches, who owns what
- **Cross-cutting** — auth, config, error handling, logging, feature flags, i18n
- **Extension points** — "to add a new X, you touch A, B, C" for the 5 most common change shapes. This is the highest-value section; write it carefully.
- **Conventions in force** — naming, folder rules, layering rules, DI patterns
- **Landmines** — god files, circular deps, legacy areas, "do not touch" zones
- **Test topology** — where unit/integration/e2e live, what the fixtures are

`CONVENTIONS.md` is the operational sheet: install, run, build, lint, format, typecheck, unit test, e2e test, single-test-by-name — exact commands only.

> Re-run Step 0 from scratch only after a major refactor. Otherwise it is kept current by the incremental update in Step 15.
> 

---

# **Step 1 — Requirement gathering**

**Reads:** `STATE.md` · **Writes:** `01-requirements.md` · **Model:** Sonnet

Interview Geet. **One question at a time is wrong here — ask in one batch**, as a numbered list, so he answers in a single message. Cover:

1. Track: FEATURE / BUGFIX / HOTFIX?
2. **Expected output first** — describe the end state as a user sees it. For a bug: current wrong behaviour vs. expected behaviour, plus exact repro steps.
3. Who is the user of this change, and what triggers it?
4. In scope / explicitly out of scope.
5. Acceptance criteria — testable, numbered, "given/when/then".
6. Constraints: deadline, backward compatibility, API contract, performance, data migration, feature flag?
7. Known dependencies — other teams, other services, external APIs.
8. Anything already tried or already decided?

Write the answers up, then **restate the requirement back in your own words** and ask for confirmation. Do not proceed on an unconfirmed restatement.

Also create the flow folder `<NNN-slug>/` and the initial `STATE.md`.

---

# **Step 2 — Output expectation & solution design *(skipped on BUGFIX/HOTFIX)***

**Reads:** `01-requirements.md` · **Writes:** `02-solution-plan.md` · **Model:** Opus

Before any code question is asked, answer: **what will this look like when it's done?** Produce:

- **Target-state description** — the finished behaviour, concretely. UI: an ASCII wireframe or a step-by-step interaction trace. API: request/response examples. Job: input → output with a sample.
- **2–3 candidate approaches**, each with: how it works, what it costs, what it buys, what it forecloses. No straw men.
- **Recommendation + rationale**, and the explicit trade-off accepted.
- **Decision log** — every choice made here, one line each, with the reason. Later steps must not silently re-decide these.
- **Risks & unknowns** — what could invalidate the approach.
- **Non-goals** — restated, so scope creep has something to hit.

End by asking Geet to approve an approach. Do not proceed on silence.

---

# **Step 3 — Codebase context load**

**Reads:** `ARCHITECTURE.md`, `02-solution-plan.md` (or `01` on BUGFIX) · **Writes:** `03-code-context.md` · **Model:** Sonnet

Start from `ARCHITECTURE.md` — do **not** re-explore the repo broadly. Then do a *targeted* deep read of only the modules the change touches. If that means more than ~5 files, send a subagent and keep only its report.

Write:

- **Touch list** — every file likely to change, with its current responsibility
- **Seams** — the interfaces/extension points the change will hook into
- **Existing patterns to imitate** — name a concrete file that already does the same shape of thing correctly; the implementation must follow it
- **Reusable pieces already present** — utilities, hooks, services, types. Anything you're tempted to write from scratch, check here first.
- **Blast radius** — who calls the code being changed; what breaks if contracts shift; any shared state involved
- **Constraints discovered in code** — things the requirements didn't know about

For a BUGFIX, add: **root-cause hypothesis with file:line evidence.** State it as a hypothesis, not a conclusion, unless it's proven.

---

# **Step 4 — Action plan (technical execution plan)**

**Reads:** `02`, `03` · **Writes:** `04-action-plan.md` · **Model:** Opus

The final planning artifact. It must be precise enough that Step 7 requires no design thinking at all. Structure:

- **Change set** — an ordered list of atomic changes. For each:
    - file path (new or existing)
    - what changes — function/class/component signatures, props, types
    - why, tied back to a requirement or decision-log line
    - the pattern it follows (pointing at the file named in Step 3)
- **New abstractions** — any new module/hook/service, with its public API and a one-line justification for why it must exist rather than inline code
- **Data/contract changes** — types, schema, API shape, migration, versioning
- **Error & edge-case handling** — enumerated, with the intended behaviour
- **Build order** — the sequence to write them in, so the code compiles at each stop. Mark natural pause points where a session can safely end.
- **Test plan sketch** — what will be tested at unit / integration / e2e level (sketch only — no test code until Step 10)
- **Rollback** — how to undo if it goes wrong

Quality bar: **no hard-coding, no magic numbers, no copy-paste of an existing block with two values changed.** If the plan contains any of those, fix the plan.

---

# **Step 5 — Architect review of the plan**

**Reads:** `04`, `ARCHITECTURE.md` · **Writes:** `05-plan-review.md` · **Model:** Opus

Review the plan as a hostile senior architect who has to maintain this in two years. Do not be agreeable. Score each and cite the specific plan line:

1. **Correctness** — does it actually satisfy every acceptance criterion?
2. **Architectural fit** — does it respect the layering, ownership and conventions in `ARCHITECTURE.md`, or does it cut across them?
3. **Modularity** — single responsibility, clean seams, testable in isolation, no new god object, no new circular dependency
4. **Reuse** — is it rebuilding something that already exists?
5. **Hard-coding & magic** — anything that should be config, constant or type
6. **Naming** — does every new name say what it is, in the house idiom?
7. **Extensibility** — what is the *next* likely requirement, and does this plan make it easy or painful?
8. **Failure modes** — nulls, races, partial failures, empty/huge inputs, concurrent edits, offline
9. **Performance** — N+1s, re-renders, unnecessary passes, payload size
10. **Simplicity** — is there a materially smaller solution? Over-engineering is a finding, not a virtue.
11. **Blast radius** — anything the plan will break that it hasn't accounted for

Verdict: **APPROVED** / **APPROVED WITH CHANGES** (list them) / **REJECTED** (with the reason and what to do instead).

If not APPROVED: amend `04-action-plan.md` in place, mark step 4 `⟳` in STATE, and re-run this step. Loop until approved. Cap at 3 loops — if it's still not approved, stop and escalate to Geet with the disagreement written out.

---

# **Step 6 — Pull the latest code**

**Reads:** `STATE.md` · **Writes:** STATE note · **Model:** Haiku

No line of code is written on a stale tree. Hand Geet the commands:

**bash**Copy

```bash
git status                       # must be clean before pulling
git branch --show-current        # expect: dev
git pull --rebase origin dev
```

Wait for the output. If the tree is dirty or the pull conflicts, stop and tell him what to resolve — do not resolve it yourself. Record the resulting HEAD sha in `STATE.md`. If `04-action-plan.md` referenced files that changed in this pull, say so and recommend a quick Step 4 re-check before implementing.

---

# **Step 7 — Implementation (feature code only)**

**Reads:** `04-action-plan.md`, `03-code-context.md` · **Writes:** the code + `07-implementation.md` · **Model:** Sonnet

Execute the plan. Do not redesign. If the plan turns out to be wrong, **stop and say so** — don't improvise a different architecture silently.

Rules while writing:

- Follow the build order; the tree should compile at each pause point
- Match the pattern file named in Step 3, not your own preferred style
- No test files. None. (Step 10 owns those.)
- No `console.log`/`print` debugging left behind
- **No narration comments.** Comments explain *why*, never *what*. No "// Added for the new feature", no "// Step 3: loop over items"
- No TODOs unless Geet agreed to them; if you add one, log it in the artifact
- Keep functions small and single-purpose; extract rather than nest
- Types before implementation where the language has them

If the change set is large, implement up to the next pause point in the build order, log progress, and stop — a partial Step 7 is fine as long as `07-implementation.md` says exactly where it stopped and `STATE.md` says `7 ⟳`.

`07-implementation.md` is a running changelog: file → what changed → why → any deviation from the plan and its justification.

---

# **Step 8 — Architect review of the implementation**

**Reads:** `04`, `07`, `git diff` (stat first, then the changed files) · **Writes:** `08-code-review.md` · **Model:** Opus

Review the actual diff, not the plan, against:

- **Plan conformance** — anything implemented differently, and is that justified?
- **Correctness** — walk the main path and 3 edge cases by hand
- All 11 criteria from Step 5, now applied to real code
- **Dead code / leftovers** — unused imports, vars, stale branches, debug lines
- **Comment hygiene** — narration comments, commented-out code
- **Error handling** — no swallowed errors, no bare catches, messages are useful
- **Security** — input validation, injection, authz checks, secrets in code
- **Readability** — would a new team member follow this without a walkthrough?

Output findings as `BLOCKER` / `SHOULD FIX` / `NIT`, each with file:line and the concrete fix. Fix BLOCKERs and SHOULD FIXes (loop back into Step 7, mark `7 ⟳`), then stop. NITs are Geet's call.

---

# **Step 9 — Manual verification by Geet**

**Reads:** `01-requirements.md` (acceptance criteria), `07` · **Writes:** `09-manual-test.md` · **Model:** Haiku

**Do not test this yourself. No browser, no screenshots, no automation.**

Produce a test script Geet can run in a few minutes:

Copy

```
Pre-req: <command to start the app / seed data — he runs it>

1. <exact action>
   Expect: <exact observable result>
2. ...
Edge cases:
E1. <action>  → Expect: <result>
Regression:
R1. <nearby existing behaviour that must still work>
```

Map each numbered item back to an acceptance criterion. Then print:

> Run these and reply **PASS**, or tell me which number failed and what you saw.
> 

Stop and wait. On a failure: record it in `09-manual-test.md`, loop to Step 7 (`7 ⟳`), fix, and re-issue the script. Do not advance to Step 10 until PASS.

---

# **Step 10 — Write the tests**

**Reads:** `04` (test plan sketch), `07`, `CONVENTIONS.md` · **Writes:** test files + note in `07` · **Model:** Sonnet

Only now do test files appear. Follow the repo's existing test conventions and fixtures — find a neighbouring test file and mirror it.

- Test **behaviour and contracts**, not implementation details
- Cover: happy path, every acceptance criterion, the edge cases from Step 9, the error paths from Step 4
- One assertion concept per test; names read as sentences
- No snapshot tests as a substitute for real assertions
- Mock at the seam, not three layers deep
- **Never write a test that asserts current buggy behaviour just to get green**

---

# **Step 11 — Run and review the tests**

**Reads:** test files, `CONVENTIONS.md` · **Writes:** `11-test-report.md` · **Model:** Sonnet

Hand Geet the exact commands (unit suite, then the focused file), ask for the output, and wait. Then write the report:

Copy

```
Suite: <name>    Passed: X   Failed: Y   Skipped: Z   Duration: …
Coverage of the change: <files/lines touched by the new tests>

Failures:
  <test name>
    Cause:   <root cause, not the assertion text>
    Verdict: TEST IS WRONG | CODE IS WRONG | ENV/FLAKE
    Fix:     <what to change>
```

For every failure decide honestly whether the *test* or the *code* is wrong. If the code is wrong, loop to Step 7. **Never weaken an assertion to get green.** Repeat until the suite is clean, then stop.

---

# **Step 12 — End-to-end / regression pass**

**Reads:** `ARCHITECTURE.md`, `11`, `03` (blast radius) · **Writes:** `12-e2e-report.md` · **Model:** Sonnet

Everything so far tested the change in isolation. This step asks: **does the system still work with the change in it?**

- Run the full existing suite (hand Geet the command) — nothing previously green may now be red
- Trace the complete user journey the feature sits inside, end to end, across module boundaries; list the integration points touched
- Check the blast-radius list from Step 3 explicitly, item by item
- Build / typecheck / lint the whole project (commands to Geet)
- If an e2e harness exists, run its relevant specs; if the journey is UI-only, produce a manual E2E script as in Step 9 and wait for Geet's verdict

Report: what was exercised, what passed, what regressed, what remains unverified and why.

---

# **Step 13 — Pre-commit hygiene ritual**

**Reads:** `git diff` · **Writes:** `13-hygiene.md` · **Model:** Haiku

Mechanical sweep over the full diff. Checklist — report each as ✓ or a fix:

- [ ]  No narration/AI comments (`// Added…`, `// This function…`, step markers)
- [ ]  No commented-out code
- [ ]  No `console.log` / `print` / debugger statements
- [ ]  No unused imports, variables, functions, files
- [ ]  No leftover scratch/temp files in the diff
- [ ]  No secrets, tokens, local URLs, personal paths
- [ ]  No stray `.only` / `.skip` in tests
- [ ]  Formatter clean (command → Geet)
- [ ]  Linter clean, zero new warnings (command → Geet)
- [ ]  Typecheck clean (command → Geet)
- [ ]  No unintended files in `git status`
- [ ]  `.devflow/` is gitignored and not staged

Fix what you can directly; hand over what needs a command.

---

# **Step 14 — Sync with `dev` before handover**

**Reads:** `STATE.md` · **Writes:** STATE note · **Model:** Haiku (Sonnet if conflicts)

Someone else has pushed since Step 6. Commands to Geet:

**bash**Copy

```bash
git fetch origin
git log --oneline HEAD..origin/dev     # what landed while we worked
git diff --stat HEAD..origin/dev       # does it overlap our files?
```

- Nothing new → say so, move on.
- New commits that don't touch our files → `git pull --rebase origin dev`, then re-run the test command from Step 11 to confirm still green.
- New commits that **do** touch our files → switch to Sonnet, walk the overlap, propose the merge resolution, hand Geet the commands, and after the merge re-run Steps 11 and 12's suites before declaring green.

End with an explicit verdict: **🟢 READY TO COMMIT** or **🔴 BLOCKED —** .

---

# **Step 15 — Human summary + architecture doc update**

**Reads:** `01`, `02`, `04`, `07`, `08`, `11`, `12` · **Writes:** `SUMMARY.md`, updates `ARCHITECTURE.md` · **Model:** Sonnet

Two outputs.

**A. `SUMMARY.md`** — written for a human who has zero context: Geet after a week, or his senior in a review. Plain prose, no agent-speak. Print it in chat *and* save it.

**markdown**Copy

```markdown
# <Feature/Bug title>

## What this does
<2–3 sentences, in user language>

## Why it was needed
<the problem, and what it cost to not have this>

## Before → After
| | Before | After |
|---|---|---|
| Behaviour | … | … |
| Flow | … | … |
| Limitations | … | … |

## How it works
<the mechanism, end to end, in a paragraph or two — the flow a reviewer
should follow through the code>

## Approach & why this one
<the option chosen from Step 2, and what was rejected and why>

## Files changed
| File | Change | Why |
|---|---|---|

## New pieces introduced
<new modules/hooks/services/types and what each is for>

## Testing
<what was tested manually, what is covered by automated tests, results>

## Known limitations / follow-ups
<anything deliberately left, with the reason>

## Review pointers
<the 2–3 files a reviewer should read first, in order>
```

**B. `ARCHITECTURE.md` update** — incremental only, never a rewrite. Touch the module map, extension points, conventions or landmines *only where this change actually altered them*, and append one dated line to a `## Change log` section. This is what keeps Step 3 cheap for every future flow.

---

# **Step 16 — Commit instructions (Geet executes)**

**Reads:** `git status`, `SUMMARY.md` · **Writes:** printed block · **Model:** Haiku

You do not commit. You produce the runbook and stop.

**bash**Copy

```bash
# 1. Confirm what you're about to stage
git status
git diff --stat

# 2. Create the feature branch off current dev
git checkout -b feature/<slug>

# 3. Stage — review each group before adding
git add <file> <file>        # source
git add <file>               # tests

# 4. Verify nothing unintended is staged
git diff --cached --stat

# 5. Commit
git commit -m "<type>(<scope>): <subject>" -m "<body>"

# 6. Push and open the MR
git push -u origin feature/<slug>
```

Also print, ready to paste:

- the **suggested commit message** (conventional-commit style, body explaining *why*, wrapped at 72 chars)
- an **explicit list of files to stage**, grouped source / tests / config, and a separate list of anything in `git status` that must **not** be staged
- the **MR title and description**, drawn from `SUMMARY.md` — context, approach, testing done, review pointers

Then: `✅ Flow complete — <NNN-slug>`, mark all steps ✓ in `STATE.md`, stop.

---

# **6. FAILURE & LOOP-BACK RULES**

- A step that loops back marks the target step `⟳` in `STATE.md` and writes one line saying why. Never silently redo a step.
- Cap any review loop at 3 iterations, then escalate to Geet in writing.
- If a step reveals the requirement itself was wrong, stop the flow, say so, and go back to Step 1 rather than patching around it.
- If the session runs low on context mid-step: finish the current atomic unit, write the artifact, update `STATE.md` with exactly where it stopped, and tell Geet to resume in a fresh session. Never trail off mid-edit.

# **7. ANTI-PATTERNS — do not do these**

- Running two steps because the first was short
- Starting work off a question ("how does X work?" is not a go-ahead)
- Re-reading the whole codebase at Step 3 instead of using `ARCHITECTURE.md`
- Running a build, test suite or dev server yourself and waiting on it
- Opening a browser to "just check" the UI
- Writing tests during Step 7 "since I'm already here"
- Weakening a test or an assertion to make Step 11 green
- Committing, branching or pushing at any point
- Leaving `// Added for this feature` comments in the diff
- Answering "done" without the artifact file actually on disk
- Rewriting `ARCHITECTURE.md` wholesale at Step 15