---
name: stack-go
description: "Conventions for Go projects. Applies only if the repo's own CLAUDE.md does not say otherwise."
---

# Go

The repo's CLAUDE.md and existing code come first. These are defaults for gaps.

Keep packages small and named for what they provide. Accept interfaces, return structs.

- Handle every error: wrap with context (`fmt.Errorf("...: %w", err)`), never ignore.
- Pass `context.Context` first. No global mutable state.
- Table-driven tests; run with `-race` when the repo does.
- Use the standard library before adding a dependency.
