---
name: stack-node-express
description: "Conventions for Node / Express projects. Applies only if the repo's own CLAUDE.md does not say otherwise."
---

# Node / Express

The repo's CLAUDE.md and existing code come first. These are defaults for gaps.

Routes are thin: parse and validate input, call a service, shape the response.

- One error-handling middleware; do not send responses from deep inside services.
- Validate input with the schema library the repo already uses.
- Async handlers must not leak rejected promises; use the repo's wrapper.
- Tests call the app with a test client, without opening a real port.
