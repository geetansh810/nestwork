# Nestwork: design implementation

How to build the terminal UI from the designs in `design/`. The build steps that use this file are P1.12 to P1.16 in `02-IMPLEMENTATION-PLAN.md`.

## 1. Sources

| File | What it is |
| --- | --- |
| `design/png/NN-name.png` | What each screen should look like. Open these first. |
| `design/html/NN-name.html` | The same screens as plain HTML pages that open offline in a browser. Read their markup for exact text, colours and order. |
| `design/source/*.dc.html`, `canvas.json` | The original design-canvas files, kept so the canvas can be rebuilt. Not needed for coding. |
| `design/tokens.json` | Colours, symbols, ASCII fallbacks, Owlly frames, sizes. The TUI's theme is generated from it. |
| `design/sample-state.json` | The sample story shown in the designs (repo `shop-web`, tasks 410–418, 7 agents) as daemon state. UI snapshot tests and `owl dash --demo` render from it. |

The live canvas is at https://claude.ai/artifact/4Jj7xJtfW3Diiy7qbdwuW5. If it changes, re-export the files.

| # | Screen | PNG | Terminal size drawn |
| --- | --- | --- | --- |
| 1 | Dashboard overview | `01-main.png` | 120 columns |
| 2 | Agent detail, diff tab | `02-detail.png` | 120 |
| 3 | Approval prompt | `03-approval.png` | 120 |
| 4 | Command palette | `04-palette.png` | 120 |
| 5 | Narrow terminal | `05-compact.png` | 80 |
| 6 | Visual system | `06-system.png` | reference sheet |
| 7 | Owlly states | `07-mascot.png` | reference sheet |
| 8 | Start page | `08-home.png` | 120 |
| 9 | Work log page | `09-log.png` | 120 |
| 10 | Modules page | `10-modules.png` | 120 |
| 11 | Journal page | `11-journal.png` | 120 |
| 12 | Cost page | `12-cost.png` | 120 |
| 13 | Settings page | `13-settings.png` | 120 |

## 2. From the drawings to terminal cells

The designs are drawn in a browser at 13 px JetBrains Mono, with one text row every 20 px and one character about 7.8 px wide. Treat them as a guide to layout, content and colour, not as pixel specs.

- **Character width:** a width in px divided by 7.8 gives the width in characters. The overview's rows are status, id, title (as wide as the longest, at most 56), what it is doing, step dots, agent and tokens.
- **Rows:** a height in px divided by 20 gives rows. Panel padding is one space inside a box-drawing border (`borderStyle: "round"` in Ink).
- **The grey bar at the top of each drawing** ("owl dash — shop-web — 120×36") stands for the terminal window's own title. Don't draw it; set the terminal title to the same text with an OSC escape where supported.
- **Height:** the real terminal decides it. Every screen must work at 24 rows, look as drawn at 36, and use extra rows for longer lists. Section 5 gives each screen's vertical budget.
- **Width breakpoints:**

| Width | Layout |
| --- | --- |
| under 80 | A single list with header and bottom bar only, plus a note asking for a wider terminal for the dashboard |
| 80 to 119 | The narrow layout of screen 5: one column, short labels, Owlly as a face only |
| 120 to 199 | As drawn |
| 200 and up | Detail shows file list and diff side by side wider |

## 3. Tokens and themes

`design/tokens.json` is the single source. A build script generates `packages/tui/src/theme/tokens.ts` from it; nothing else hard-codes a colour or symbol.

- **Colour roles** are named by job, not by hue:
  - **Surfaces:** `ground`, `surface`, `border`, `divider`, `selection`.
  - **Text:** `text`, `textStrong`, `muted`.
  - **Status:** `needsYou` (amber), `ok` (green), `paused` (yellow), `failed` (red), `focus` (blue).
  - **Diff:** `diffAdd`, `diffDel`.
- **Rule from the visual system:** amber is the only loud colour and always means "needs you". Every status has a symbol, so nothing relies on colour alone.
- **Themes:**
  - Dark is fully specified.
  - Light and high contrast specify ground, border, text and amber. Derive their other roles and check them at 4.5:1 contrast for text, then add them to `tokens.json`.
  - The theme setting is dark, light, contrast or auto; auto follows the terminal's background where it can be detected.
- **Colour depth:** truecolor when the terminal supports it, else nearest 256-colour, else 16-colour. `NO_COLOR` turns colour off and keeps the symbols.
- **ASCII mode:** used for SSH sessions without UTF-8, CI, `--ascii`, or a `LANG` without UTF-8. Every symbol has an ASCII fallback in `tokens.json` (● → `*`, ◐ → `!`, █ → `#`, and so on). Box borders fall back to `+-|`.

## 4. Components

Build these in `packages/tui/src/components/`, each with a snapshot test. Props listed are the minimum.

| Component | Props | Used on screens | Notes |
| --- | --- | --- | --- |
| `Header` | `repoDir`, `branch`, `mode`, `pageName?`, `counts` | all dashboard screens | `nestwork  dir ~/code/shop-web  ⎇ main  mode gated`; counts on the right: `● 4 running  ◐ 2 need you  ‖ 1 paused  ○ 8 queued  ✓ 11 done today`. Agent screens show the worktree and branch instead. At 80 columns: `nestwork shop-web ⎇ main · gated` and short counts `●4 ◐2 ‖1 ○8`. |
| `NavBar` | `active`, `keys[]`, `face`, `note?` | 1, 9–13 | The one bottom row of a page: a rule, then `1 overview … 6 settings` (current bold and underlined), the few keys that work here and Owlly's face. When narrow, only the current page is named and keys are dropped, never `? help`. |
| `KeyBar` | `keys[]`, `mascotFace` | agent and start screens | Bottom row on `surface`; key chips on `selection`; Owlly's face at the right end. |
| `StatusGlyph` | `state` | all | running, needsYou, paused, queued, done, failed, with colour and symbol from tokens. |
| `Meter` | `label`, `value`, `cap?`, `tone` | 1, 5, 12 | Bar with a cap marker. In the terminal: `█` filled and `░` empty, with the cap shown as `│` at its position. |
| `PipelineBar` | `steps[]` (each done, now, todo, skipped) | 1, 2, 6 | 17 cells: `█` done (green), `▓` now (blue), `░` to do (muted), `·` skipped by the track (muted). Always followed by the step number and name, so it never relies on colour. |
| `Panel` | `title`, `count?`, `tone?` | most | Rounded border; title in muted bold caps; `tone="needsYou"` makes the border amber (the "Needs you" panel). |
| `Table` | `columns[]` (width, align), `rows`, `selectedIndex` | 1, 5, 9, 11, 12 | Fixed-width columns with one flexible; the selected row gets the `selection` background and a blue left edge `▎`. |
| `TaskRow` | `task` | 1 | Task id + slug, track, `PipelineBar`, "now at", who and state. |
| `AgentRow` | `run` | 1, 5 | Glyph, agent, role, model, task or state text, tokens, time. Needs-you rows are amber. |
| `LogLine` | `event` | 1, 9 | `21:42  fe-dev-1  ✓ vitest --changed · 18 passed`; on page 9 also task, step, kind and tokens columns. |
| `DiffView` | `hunks`, `file` | 2 | Line numbers, `−`/`+` gutter, `diffDel`/`diffAdd` backgrounds. |
| `Modal` | `title`, `tone`, children | 3, 4 | Centred over a dimmed screen; Ink has no true overlay, so render the screen behind it in `muted` and the modal box on top in the same tree. |
| `CommandPalette` | `items`, `query` | 4 | Groups (actions, recent, go to); fuzzy match with `fuzzysort`, matched letters bold. |
| `TextField` | `label`, `value`, `placeholder` | 3, 8, 9 | `ink-text-input` with a visible label above it. |
| `SettingRow` | `label`, `value`, `hint?`, `editable` | 13 | `‹ 75% ›` arrows only on the focused row. |
| `Owlly` | `state`, `size` (full, face, off) | 7, 8, key bar | See section 8. |
| `Chip` | `label`, `active` | 9, 11 | Filter chips. |
| `Tile` | `label`, `big`, `sub` | 12 | Large number with a line under it. |

## 5. Screens

For each screen: what it shows, where the data comes from (daemon RPC), keys, and what happens when space is short. Screen numbers match the PNG files.

### Screen 1: Dashboard overview (`owl dash`, page 1)

This replaces the panels drawn in `01-main.png` and `05-narrow.png`, which the developer found cluttered in use (13 December 2026). The pictures still show the old layout.

- **Shows, top to bottom:**
  1. `Header`: wordmark, repo, branch and mode; only the counts that are not zero.
  2. One line of figures: cpu, ram, claude usage, tokens today. A figure turns amber only near its limit.
  3. One list, a row per task, grouped needs you, running, paused, queued. Each row: glyph, id, title, what it is doing, one dot per step of its own pipeline (`●` done, `◉` now, `○` to do), when it last did something (`21:42`, or `12 Dec` from an earlier day), agent and tokens (from 110 columns).
  4. A preview of the selected task: the start of the plan or text waiting for approval, otherwise its step and latest output, with the keys that act on it.
  5. Queue, merge queue (only when not empty) and the latest work-log lines.
  6. `NavBar`.
- **Data:** `status`, `tasks.list`, `events.subscribe`.
- **Keys:** `↑↓` move between tasks, `enter` opens its agent (screen 2), `a` approve (screen 3), `r` reject with a note, `d` diff, `l` log, `p` pause or resume, `n` new task, `:` palette, `?` help, `q` quit, `1`–`6` pages.
- **When rows are short:** the list scrolls with the selection; the preview shrinks next, then the queue, merge queue and recent lines drop out.
- **Empty states:** no tasks shows "No tasks yet. Press n to add one." Daemon not running shows "Daemon is off. Run `owl up`."

### Screen 2: Agent detail, diff tab (`enter` on an agent)

- **Shows:**
  - a breadcrumb (`nestwork › agents › fe-dev-1 ● running`);
  - the run's role, model and why it was routed;
  - the worktree and branch line;
  - a **task line:** `task 412 dark-mode · feature · ███████▓░░░░░░░░░ step 7 build · next: 8 code review by arch-1 · mode gated`;
  - left, the agent list and context (worktree, branch, port, database, agent source, journal entries in);
  - right, tabs `1 output`, `2 diff`, `3 journal`, `4 usage`.
- **Diff tab:** file header with counts; `DiffView`; under it the files list and checks. Checks during build are the repo's gate commands. New tests show as "step 10, after review".
- **Data:** `tasks.get`, run events, `git diff` from the worktree (daemon method `diff.get`).
- **Keys:** `1`–`4` tabs, `j k` scroll, `] [` next and previous file, `o` open in `$EDITOR`, `c` comment to agent, `p` pause, `esc` back.
- **At 80 columns:** the agent list hides; the context shows as one line under the task line.

### Screen 3: Approval prompt (`a`)

- A modal with an amber border over the dimmed dashboard.
- **Title:** `◐ Approve plan · step 5 · arch-1 · 415 search-v2`, with `1 of 2 waiting` on the right.
- **Meta line:** track, mode, model, tokens, time, files and modules touched.
- **Plan:** the numbered summary from the step's file (`04-action-plan.md`, short form).
- **"On approval, Owlly will":** what the next steps do, with their step numbers and models: fresh base, build with which agents, which tasks run one after another and why, test steps, journal findings passed on, and the next stop for a person.
- **Feedback field**, used if rejected.
- **Keys:** `a` approve, `r` reject with feedback, `e` edit plan (opens the file in `$EDITOR`), `v` view full plan, `tab` next waiting item, `esc` later.
- **Kinds:** the same modal serves approach (step 2), plan (5), manual check (9: shows the numbered script and asks PASS or the failure), push or merge (16: shows the PR text from `SUMMARY.md`), and escalation (the disagreement written out).

### Screen 4: Command palette (`:`)

- A modal at the top third with an input `: appr`. Groups:
  - **actions:** waiting approvals with step numbers, "approve all low-risk";
  - **recent:** recent commands;
  - **go to:** pages with counts.
- **Keys:** `↑↓` select, `enter` run, `tab` fill arguments, `esc` close.
- Every CLI command is reachable here, including `mode night`.

### Screen 5: Narrow terminal (80 columns)

- One column: short header, compact meters on one line (`cpu ██████░░░░ 61%`), short tab names, the agents table with a **step** column, then the selected agent's latest output lines.
- No tasks panel at 80 columns. The step column and the agent detail's task line carry the pipeline information.
- Owlly is a face only, or off with `--no-mascot`.

### Screen 6: Visual system (reference)

Not a screen. It defines colours, status symbols, the pipeline bar legend, keys and selection, the header format and themes. `tokens.json` holds all of it.

### Screen 7: Owlly states (reference)

The eight states and where Owlly appears. See section 8.

### Screen 8: Start page (`owl` with no arguments)

- **Top:** Owlly full size; greeting with the person's first name from `git config user.name` ("Good evening, Sam."); what happened since they left (done, failed, need you); a usage and machine line.
- **Right:** dir, branch, mode; branches ready; new journal findings.
- **Three panels:**
  - **Waiting on you:** each approval with its agent.
  - **Since you left:** merged and failed items.
  - **Suggested next:** 2 or 3 actions, picked with `1`–`3`, with a note on whether usage allows them.
- **Bottom:** the last request and Owlly's reply, then the input "Tell the architect what you need". Owlly's reply names each task's track and where it will stop for the person.
- **Keys:** the box has the keyboard when the page opens, and every character is typed into it, so a request can start with any letter; `enter` sends. `esc` on an empty box (or `tab`) leaves it, and then `1`–`3` suggestion, `a` approvals, `d` dashboard, `l` log, `:` palette, `?` help and `q` quit work; `enter` or `tab` goes back. The bottom bar lists the keys that work at that moment.
- **Data:** `status`, a `since` query (events after the last time this person closed the UI, stored per user in `.nestwork/`), `suggestions.get`.

### Screen 9: Work log page (page 2)

- **Filter row:** `find` text field (text, file or task id), chips for agent, task and kind, a time range, and `f` follow live.
- **Table:** time, agent, task, step, kind, event, tokens.
  - Kinds: test, gate, route, git, with colour and symbol.
  - The selected row opens an **entry** panel on the right: what ran, what the agent saw, what it did, journal effect.
  - Panel keys: `r` replay from here, `w` why?, `d` diff.
- Footer: "showing 14 of 213 matching".
- **Data:** `log.query` with paging; new events append live when following.
- Render the list with a window of visible rows only; see section 7.

### Screen 10: Modules page (page 3; live in phase 2)

- One card per module: name, on/off, one line on what it does, one line on what it did today.
- Footer: overlapping plugins found, and a pointer to `owl doctor`.
- **Keys:** `↑↓ ←→` move, `space` on/off, `enter` details.
- **Phase 1:** a stub listing the modules with "arrives in phase 2" and those already on (scheduler, work log, cost band).

### Screen 11: Journal page (page 4; live in phase 3)

- **Filter chips:** kind and status. Status symbols: `✓` verified, `?` unverified, `◌` stale.
- **Table:** kind, entry, from, age.
- **Detail panel:** text, files, source run, proof, used-by count, when it goes stale.
- **Keys:** `v` verify, `x` remove, `e` export to `LEARNINGS.md`.
- **Phase 1:** a stub.

### Screen 12: Cost page (page 5)

- Four tiles: tokens today, saved against all-Opus, claude usage, tokens per merged task.
- **By task** table: task, models, tokens, tries, result.
- **By model** bars; **this week** summary.
- Money shows only with API-key billing; on a plan, tokens only (header note).
- **Keys:** `t` today or week, `g` group by task, agent or model, `e` export CSV.

### Screen 13: Settings page (page 6)

Nine panels in a 3 × 3 grid:

| Row | Panels |
| --- | --- |
| 1 | Limits, pacing, models |
| 2 | Safety, look, login and data |
| 3 | Pipeline (autonomy mode, track, review loops, pipelines folder, steps kept by organisation policy); commands from `CLAUDE.md`, used by gates; git (base branch, fetch, re-fetch, last fetch) |

- A help line at the bottom explains the focused setting and its default.
- Header note: "saved to .nestwork/config.yaml · shared with the team".
- **Keys:** `↑↓ tab` move, `←→` change, `enter` edit, `r` reset to default.
- Changes go through `config.set`. The daemon validates them and writes the file.
- **At 80 columns:** one panel per row, scrolling.

## 6. Keys and focus

- **Global keys:** `1`–`6` pages, `:` palette, `?` help overlay listing the current screen's keys, `q` quit (asks only if a text field has unsent text), `esc` back or close.
- **Focus moves between panels** with `tab` / `shift-tab`; arrows move within a panel. The focused panel's title is `textStrong`.
- **Text fields** take all keys until `esc` or `enter`.
- **No global key steals typing** on the start page input.
- **Mouse is optional:** clicking a row selects it where the terminal reports mouse events. Every action still has a key.

## 7. Smoothness rules in Ink

- **One store, throttled.** The RPC event stream feeds a store. React state updates from it at most 30 times a second (batched), never once per event.
- **Memoised rows:** `React.memo` on `AgentRow`, `TaskRow` and `LogLine`, keyed by id, with shallow-equal props.
- **Long lists render only visible rows.** This covers the work log, journal and diff. Use a fixed row height and compute the window from the scroll offset. Finished output that never changes can go in Ink's `<Static>`.
- **No full-screen clears.** Let Ink diff the output; avoid `console.clear`. Use the alternate screen buffer for `owl dash` and restore on exit.
- **Keys respond first.** Input handling never waits on RPC; it updates the selection at once and fetches after.
- **Same layout on every page:** header and bottom bar stay in place when switching pages.
- **Measure.** Add `NESTWORK_DEBUG_RENDER=1` to log render counts and times. The P1.18 load test checks key-to-screen time under 100 ms with 15 agents streaming.

## 8. Owlly

Frames (4 lines; the body never changes, only the eyes line and small extras):

```
idle       blink      thinking   needs you    done       worried    sleeping     error
 ,___,      ,___,      ,___,      ,___,        ,___,      ,___,      ,___,  z    ,___,
 (o,o)      (-,-)      (o,-)      (O,O) !      (^,^)      (;,;)      (u,u) z     (>,<)
 /)  )      /)  )      /)  )      /)  )       \(   )/     /)  )      /)  )       /)  )
 -"-"-      -"-"-      -"-"-      -"-"-        -"-"-      -"-"-      -"-"-       -"-"-
```

**State, from daemon state, highest priority first**

| Priority | State | When |
| --- | --- | --- |
| 1 | error | Something broke and needs a person |
| 2 | needs you | An approval is waiting |
| 3 | worried | Near a cap, a task is failing, or an agent file won't load |
| 4 | thinking | A plan is being made |
| 5 | done | A task finished; shows for one beat, then back |
| 6 | sleeping | Nothing running, or night mode |
| 7 | idle | Anything else |

**Animation**

- 2 to 6 frames at 8 to 12 frames per second.
- Idle blinks every 4 to 6 seconds, at a random interval.
- Thinking glances between `(o,-)` and `(-,o)`.
- Owlly moves only when the state changes.

**Reduced motion:** `look.reducedMotion`, `--no-mascot`, `CI`, or ASCII mode means no animation. The face still changes with the state.

**Sizes:** full size on the start page; face only (`(O,O)`) at the right end of the bottom bar; face only or off at 80 columns.

## 9. Accessibility

- Every colour has a symbol or a word beside it: status glyphs, pipeline bar plus step name, "needs you" in words.
- Text contrast at least 4.5:1 in every theme; check the light and contrast themes when deriving them.
- Every action has a key. `?` lists the keys for the current screen.
- No meaning carried by animation alone.
- `--json` output from plain commands gives screen-reader users and scripts the same information as the dashboard.

## 10. Testing the UI

- **Snapshots:** `ink-testing-library` renders each screen from `design/sample-state.json` at 80, 120 and 200 columns and 24 and 36 rows. Snapshots are committed.
- **Demo mode:** `owl dash --demo` renders the sample story without a daemon, for comparing with the PNGs.
- **Manual check per UI step:** Claude lists what to compare (layout, text, colours, symbols, keys). The developer runs `owl dash --demo` beside the PNG and confirms, or reports differences. No browser automation.
- **Regression:** a change that moves a snapshot needs a sentence in the step's notes saying why.

## 11. Gaps the designs leave open

Decide these during the UI steps and record each decision here.

- **Light and high-contrast themes:** the colours beyond ground, border, text and amber.
- **The 200-column layout.**
- **The help overlay (`?`)** and an error screen (daemon crashed, `claude` missing).
- **Output of plain commands** (`owl init`, `owl status`, `owl doctor`): short text formats. Write them to match the dashboard's wording.
- **The first-run experience:** what `owl` shows before `owl init` has run in a repo.
- **Light terminal detection** for the auto theme.

### Decisions recorded while building

- **Light and high-contrast themes (P1.12):** derived in `design/tokens.json`. Every text role reads at 4.5:1 or better on the ground and the surface in all three themes; `packages/tui/src/theme/tokens.test.ts` checks it. Light keeps the designed ground, border, text and amber, and uses a slightly lighter surface (`#F5F5F2`) so amber keeps 4.5:1 on it. High contrast uses white borders and a brighter amber.
- **Auto theme:** follows `COLORFGBG` (background 7 or 15 means light), otherwise dark.
- **Snapshots:** `renderToString` from Ink, colour off, so the symbols and words carry the meaning in the committed snapshots.

