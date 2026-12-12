# Fixtures

`claude-<version>/` holds output recorded from the real `claude` binary of that version
(P1.04). The paths and personal skill lists in them are scrubbed.

- `plain`, `tool`, `denied`, `resume`, `interrupted`: **recorded** with `claude -p ... --output-format stream-json --verbose --model haiku`.
  `denied` used `--setting-sources project --permission-mode manual --allowedTools Read` so the user's own allow rules did not apply. `interrupted` is a real SIGINT 1.5 seconds into a long answer.
- `synthetic-*`: **hand-written** from the documented `system/api_retry` shape and from the `api_error_status` field seen on real results. Replace with recordings when a real rate limit can be captured.
- `help.txt`, `version.txt`: output of `claude --help` and `claude --version`.
