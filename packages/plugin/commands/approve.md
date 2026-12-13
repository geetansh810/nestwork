---
description: Approve what a Nestwork agent or task is waiting on
argument-hint: <task or agent>
allowed-tools: Bash(owl approve:*), Bash(owl status:*)
---

First show what is waiting with `owl status`. Then approve `$ARGUMENTS` only if the person named it in this request; otherwise ask which one.

!`owl approve "$ARGUMENTS"`
