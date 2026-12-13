---
name: review-checklist
description: "Correctness, edge cases, naming and dead code."
---

# Review checklist

- Does it do what the requirements say? Check each acceptance criterion.
- Edge cases: empty, one, many, huge, null, duplicate, concurrent, offline.
- Errors are handled where they can be handled, and not swallowed.
- Names say what things are. No narration comments, no commented-out code, no debug output.
- Reuse: is there existing code that already does this?
- Tests cover the change and would fail without it.
