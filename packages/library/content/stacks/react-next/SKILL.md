---
name: stack-react-next
description: "Conventions for React / Next.js projects. Applies only if the repo's own CLAUDE.md does not say otherwise."
---

# React / Next.js

The repo's CLAUDE.md and existing code come first. These are defaults for gaps.

Components are function components with hooks. Server and client code are kept apart (in Next.js, mark client components explicitly).

- Co-locate a component with its test and styles. Reuse existing components and design tokens.
- Data fetching goes through the repo's existing data layer, never ad hoc `fetch` in a component.
- Test with the repo's runner (Vitest or Jest) and Testing Library: query by role and label, not by class.
