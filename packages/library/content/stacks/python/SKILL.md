---
name: stack-python
description: "Conventions for Python (Django, FastAPI) projects. Applies only if the repo's own CLAUDE.md does not say otherwise."
---

# Python (Django, FastAPI)

The repo's CLAUDE.md and existing code come first. These are defaults for gaps.

Follow the repo's formatter and type checker settings exactly.

- Type-annotate new functions. Use the repo's models and schemas, not raw dicts.
- Django: logic in services or model methods, not in views; migrations are generated and reviewed. FastAPI: dependencies for auth and database sessions, Pydantic models at the edge.
- Tests use pytest fixtures the repo already has; no network and no real clock.
