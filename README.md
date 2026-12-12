# Nestwork kickoff bundle

Everything needed to start building Nestwork in a fresh folder with Claude Code: the product idea, the implementation plan, the terminal UI designs and a ready `CLAUDE.md`.

## What's inside

```
nestwork-kickoff/
  README.md                         this file
  CLAUDE.md                         instructions Claude Code loads in the new repo
  docs/
    01-IDEATION.md                  the product: what, why, features, terms (exported 13 Dec 2026)
    02-IMPLEMENTATION-PLAN.md       architecture, repo layout, data model, phases broken into steps
    03-DESIGN-IMPLEMENTATION.md     how to build each terminal screen from the designs
    PROGRESS.md                     step checklist and log; the resume point for every session
  design/
    png/                            13 screens as pictures
    html/                           the same screens as offline HTML pages
    source/                         design-canvas source files
    tokens.json                     colours, symbols, Owlly frames, layout numbers
    sample-state.json               the demo story drawn in the designs, as data
  reference/
    DEV-FLOW.md                     the workflow skill the built-in pipeline is based on
```

## Start building

1. Unzip and rename the folder to `nestwork`, then initialise it:

   ```bash
   cd nestwork
   git init
   ```

2. Open Claude Code in the folder:

   ```bash
   claude
   ```

3. First message to Claude:

   > Read CLAUDE.md and docs/PROGRESS.md, then sections 0, 1 and 4 of docs/02-IMPLEMENTATION-PLAN.md. Plan step P1.01 and show me the plan before writing anything.

4. Each later session:

   > Read CLAUDE.md and docs/PROGRESS.md, then do the next step.

## Live versions

- Ideation doc: https://claude.ai/artifact/Q8n1wK3C7aqkAXrpKYaJd4
- Design canvas: https://claude.ai/artifact/4Jj7xJtfW3Diiy7qbdwuW5

Both links open only for the owner unless shared. If either changes, re-export it into `docs/` or `design/` so the repo stays the source Claude Code reads.
