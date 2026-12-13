---
name: pre-commit-hygiene
description: "Narration comments, debug lines, dead code, secrets and stray .only."
---

# Pre-commit hygiene

Sweep the diff for, and report with file and line:

- comments that narrate what the code does instead of why
- debug output: console.log, print, debugger, TODO left behind
- dead or commented-out code
- secrets: keys, tokens, passwords, `.env` content
- focused or skipped tests: `.only`, `.skip`, `xit`
- files that should not be committed: build output, editor files, local config

Do not fix anything. List findings, most serious first.
