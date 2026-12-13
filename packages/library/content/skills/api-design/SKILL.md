---
name: api-design
description: "Naming, errors, paging and versioning for HTTP and library APIs."
---

# API design

- Name by what the thing is, not how it works. Match the repo's existing style first.
- Errors: a stable code, a human message, no internals. Use the status codes the repo already uses.
- Lists are paged from day one; prefer cursors to offsets. Say the default and maximum page size.
- Changes must not break existing callers. Add fields; do not rename or remove them without a version.
- Validate at the edge; reject unknown or malformed input with a clear message.
