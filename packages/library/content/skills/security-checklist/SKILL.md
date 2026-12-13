---
name: security-checklist
description: "Injection, auth, secrets and unsafe input (OWASP basics)."
---

# Security checklist

- Input: validated at the edge; never put it into a query, command, path, URL or HTML unescaped.
- Auth: every new route or action checks who is asking and what they may do.
- Secrets: none in code, logs, test data or error messages. `.env*` is never committed.
- Data: no more is returned or logged than needed; personal data is not logged.
- Dependencies: no new package without a reason; note its licence.
- Files and processes: no paths or commands built from input.
