---
name: safe-rebase
description: "Rebase without losing work; stop on conflicts."
---

# Safe rebase

1. Check the tree is clean (commit or stash first). Note the current commit so you can return to it.
2. Rebase onto the latest base.
3. On a conflict: stop. List the files and the conflicting hunks. Do not resolve by guessing, and do not use `--strategy-option` to force a side.
4. After a clean rebase, run the checks again before saying it is done.
5. Never force-push.
