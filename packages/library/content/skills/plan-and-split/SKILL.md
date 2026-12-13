---
name: plan-and-split
description: "Turn a request into tasks with owners, dependencies and model tiers."
---

# Plan and split

1. Restate the request in one sentence. If it has independent parts, each part is a task.
2. For each task give: a title, the files it will touch, which role does it, and the model tier (haiku for routine, sonnet for building, opus for planning and review).
3. Mark dependencies. Two tasks that touch the same file run one after the other; say which goes first and why.
4. Name the steps where a person must approve: the plan, any manual check, and the push.
5. Keep each task small enough to review in one sitting. Split anything that touches more than about ten files.
6. Output a numbered list, then a line `Files: ` for each task.
