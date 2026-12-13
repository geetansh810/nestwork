# Claude Code CLI contract

What Nestwork relies on, checked against the installed binary. Re-check on every new Claude Code version: record new fixtures under `packages/testkit/fixtures/claude-<version>/` and diff them.

**Version checked:** 2.1.346 (13 December 2026). Fixtures: `packages/testkit/fixtures/claude-2.1.346/`.

## Flags

| Flag | Status | Notes |
| --- | --- | --- |
| `-p` / `--print` | confirmed | One non-interactive run. **Close stdin** (`stdio: "ignore"`): otherwise it waits about 3 seconds and prints "no stdin data received". |
| `--output-format stream-json --verbose` | confirmed | One JSON event per line. `--verbose` is needed for stream-json. |
| `--model <alias>` | confirmed | Aliases such as `haiku`, `sonnet`, `opus`, or a full name. |
| `--resume <session id>` | confirmed | The resumed run keeps the **same** `session_id`. |
| `--allowedTools` | confirmed | Comma or space separated permission rules. |
| `--disallowedTools` | confirmed, **not a denial** | The tool is removed from the model's tool list, so the model never tries it and `permission_denials` stays empty. |
| `--permission-mode` | confirmed | Choices: `acceptEdits`, `auto`, `bypassPermissions`, `manual`, `dontAsk`, `plan`. |
| `--permission-prompts none` | confirmed | Anything that would prompt is denied automatically. |
| `--setting-sources` | confirmed | `project` ignores the developer's user-level allow rules. Without it, user rules apply to Nestwork runs (a Bash allow rule let a "denied" test run). |
| `--append-system-prompt <text>` | confirmed | Takes the text itself. |
| `--append-system-prompt-file` | **not present** in 2.1.346 | Plan section 2 assumed it. The adapter reads the file and passes `--append-system-prompt`. |
| `--agents <json-or-file>` | confirmed | With `-p`, a path to a file works, and so does inline JSON. Each entry takes `description`, `prompt`, `tools` and `model`. |
| `--agent <name>` | confirmed (P2.02) | Runs the session as that agent: its prompt, its `tools` list (a one-tool agent really had one tool) and its persona. Works with an agent defined in `--agents`. |
| `--plugin-dir <folder>` | confirmed (P2.02) | Skills in `skills/<name>/SKILL.md` load as `<plugin name>:<skill>`. The model can only use them if `Skill` is in the agent's `tools`; without it the skill is listed but never used. |
| `--mcp-config <file>` | confirmed (P3.02) | Works with `--agent`/`--agents`. The agent's `tools` must list the MCP tool (`mcp__journal__search`) or it cannot call it. The CLI sends `server/discover` first; answering "method not found" (-32601) is fine and `initialize` follows. |
| `--disallowedTools 'Edit(glob)'` | confirmed (P3.04) | Blocks both Write and Edit on matching paths; other paths stay writable. |
| `--allowedTools 'Edit(glob)'` | confirmed (P3.05) | Permits writes, new files included, under those paths only. |
| `--json-schema` | confirmed in `--help` | Not exercised yet. |
| `--session-id <uuid>` | present | Lets the daemon choose the id before the run starts. |
| `--bare` | present | Never passed for plan logins; see plan section 2. |

**Is `-p` bare by default?** No. A plain `-p` run in 2.1.346 loaded the developer's login, settings and `CLAUDE.md`, and `apiKeySource` was `"none"`. `owl doctor` re-checks this.

Writes under `~/.claude/` are refused in `dontAsk` mode, so run CLI experiments in a scratch folder elsewhere.

## Events seen (stream-json)

Match on `type` and `subtype`, never on position.

| `type` / `subtype` | Fields Nestwork uses |
| --- | --- |
| `system/init` | `session_id`, `model`, `tools`, `permissionMode`, `apiKeySource`, `claude_code_version`, `capabilities`, `cwd` |
| `system/thinking_tokens` | ignored |
| `system/commands_changed` | ignored |
| `system/permission_denied` | the denied call; also listed in `result.permission_denials` |
| `system/api_retry` | `attempt`, `max_retries`, `retry_delay_ms`, `error_status`, `error`. **Synthetic fixture only**: not yet recorded from a real rate limit. |
| `assistant` | `message.content[]`: `text`, `thinking`, `tool_use` (`name`, `input`); `message.usage`; `parent_tool_use_id` |
| `user` | `message.content[]`: `tool_result` |
| `rate_limit_event` | `rate_limit_info.status`, `rateLimitType`, `unifiedWindows.five_hour.utilization`, `unifiedWindows.seven_day.utilization` (0 to 1), `resetsAt` (epoch seconds) |
| `result` | `subtype`, `is_error`, `result`, `session_id`, `total_cost_usd`, `usage`, `modelUsage`, `permission_denials`, `terminal_reason`, `api_error_status`, `num_turns`, `duration_ms` |

**`rate_limit_event` is a real usage signal.** It reports plan utilisation for the 5-hour and 7-day windows on every run. The pacer (P1.09) reads it instead of only estimating. The plan assumed no such signal.

## Behaviour seen

- **SIGINT** mid-answer: the process exits with code **0**. The last line is a `result` with `subtype: "error_during_execution"`, `terminal_reason: "aborted_streaming"`, `is_error: true`.
- **Permission denial** (`--permission-mode manual`, tool not allowed): a `system/permission_denied` event, an error `tool_result`, the model carries on, and the final `result` has `is_error: false` with `permission_denials` filled in.
- **A tool the user's settings allow runs even if the flags don't list it.** Pass `--setting-sources project` for unattended runs unless the developer wants their own rules.
- Unknown event types appear (`commands_changed`, `thinking_tokens`, `rate_limit_event`). The parser logs and skips anything it doesn't know.
