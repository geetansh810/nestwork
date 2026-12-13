#!/usr/bin/env node
// Stand-in for `claude -p ... --output-format stream-json`. It replays recorded
// fixtures so the adapter, scheduler and daemon can be tested without the real API.
//
// Scenario: a `[fake:<name>]` marker in the prompt, else FAKE_CLAUDE_SCENARIO,
// else `resume` when --resume is given, else `plain`.
//   plain, tool, denied, resume, retry, usage-limit, unknown, crash,
//   verdict-approve, verdict-changes, verdict-changes-once, verdict-wrong-once (only when --json-schema is passed)
// Environment:
//   FAKE_CLAUDE_FIXTURES   fixture directory (default: newest next to this script)
//   FAKE_CLAUDE_DELAY_MS   pause between lines (default 20)
//   FAKE_CLAUDE_SLOW=1     long pauses, so a signal can arrive mid-run
//   FAKE_CLAUDE_IGNORE_SIGINT=1  ignore SIGINT, so the caller has to escalate to SIGTERM
//   FAKE_CLAUDE_ARGS_LOG   append each run's argv, as a JSON line, to this file
//   FAKE_CLAUDE_RESULT_TEXT  replace every result text (and the answer shown) with this
//   FAKE_CLAUDE_CPU_MS     busy-loop this long per line, to simulate CPU load
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SLOW_DELAY_MS = 1000;
const DEFAULT_DELAY_MS = 20;
const SIGTERM_EXIT = 143;
const CRASH_EXIT = 1;

const FLAGS_WITH_VALUE = new Set([
  "--output-format",
  "--input-format",
  "--model",
  "--resume",
  "-r",
  "--session-id",
  "--permission-mode",
  "--permission-prompts",
  "--append-system-prompt",
  "--system-prompt",
  "--agents",
  "--plugin-dir",
  "--mcp-config",
  "--json-schema",
  "--max-budget-usd",
  "--setting-sources",
  "--settings",
  "--effort",
  "--fallback-model",
  "--add-dir",
  "--name",
  "-n",
]);
const FLAGS_WITH_LIST = new Set([
  "--allowedTools",
  "--allowed-tools",
  "--disallowedTools",
  "--disallowed-tools",
  "--tools",
]);

function parseArgs(argv) {
  const args = { prompt: "", flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-p" || a === "--print") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        args.prompt = next;
        i++;
      }
    } else if (FLAGS_WITH_VALUE.has(a)) {
      args.flags[a] = argv[++i];
    } else if (FLAGS_WITH_LIST.has(a)) {
      args.flags[a] = argv[++i];
    } else if (!a.startsWith("-") && !args.prompt) {
      args.prompt = a;
    }
  }
  return args;
}

function fixtureDir() {
  if (process.env.FAKE_CLAUDE_FIXTURES) return process.env.FAKE_CLAUDE_FIXTURES;
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
  const versions = readdirSync(root)
    .filter((n) => n.startsWith("claude-"))
    .sort();
  return join(root, versions[versions.length - 1]);
}

const FILES = {
  plain: "plain.jsonl",
  tool: "tool.jsonl",
  denied: "denied.jsonl",
  resume: "resume.jsonl",
  retry: "synthetic-retry.jsonl",
  "usage-limit": "synthetic-usage-limit.jsonl",
  unknown: "synthetic-unknown.jsonl",
  crash: "plain.jsonl",
  // Review steps pass --json-schema; these answer it. `-once` ones change their mind on the second call.
  "verdict-approve": "plain.jsonl",
  "verdict-changes": "plain.jsonl",
  "verdict-changes-once": "plain.jsonl",
  "verdict-wrong-once": "plain.jsonl",
};

const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  process.stdout.write("2.1.346 (Claude Code)\n");
  process.exit(0);
}
if (argv[0] === "auth" && argv[1] === "status") {
  process.stdout.write(`${JSON.stringify({ loggedIn: true, authMethod: "claude.ai" })}\n`);
  process.exit(0);
}

if (process.env.FAKE_CLAUDE_ARGS_LOG) {
  appendFileSync(process.env.FAKE_CLAUDE_ARGS_LOG, `${JSON.stringify(argv)}\n`);
}

const args = parseArgs(argv);
const marker = /\[fake:([a-z-]+)\]/.exec(args.prompt)?.[1];
const resumeId = args.flags["--resume"] ?? args.flags["-r"];
const scenario = marker ?? process.env.FAKE_CLAUDE_SCENARIO ?? (resumeId ? "resume" : "plain");
if (!(scenario in FILES)) {
  process.stderr.write(`fake-claude: unknown scenario "${scenario}"\n`);
  process.exit(2);
}

const dir = fixtureDir();
const read = (file) => readFileSync(join(dir, file), "utf8").split("\n").filter(Boolean);
const recorded = read(FILES[scenario]);
const recordedSession = JSON.parse(recorded[0]).session_id;
const sessionId = resumeId ?? args.flags["--session-id"] ?? randomUUID();
const withSession = (line) => line.replaceAll(recordedSession, sessionId);

const slow = process.env.FAKE_CLAUDE_SLOW === "1";
const delay = slow ? SLOW_DELAY_MS : Number(process.env.FAKE_CLAUDE_DELAY_MS ?? DEFAULT_DELAY_MS);
const cpuMs = Number(process.env.FAKE_CLAUDE_CPU_MS ?? 0);
const format = args.flags["--output-format"] ?? "text";

let interrupted = false;
process.on("SIGINT", () => {
  if (process.env.FAKE_CLAUDE_IGNORE_SIGINT !== "1") interrupted = true;
});
process.on("SIGTERM", () => process.exit(SIGTERM_EXIT));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function burn(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end);
}

function finish(lines) {
  const result = JSON.parse(lines[lines.length - 1]);
  if (format === "stream-json") return;
  process.stdout.write(
    format === "json" ? `${JSON.stringify(result)}\n` : `${result.result ?? ""}\n`,
  );
}

let lines = recorded.map(withSession);

function verdictFor(name) {
  if (name === "verdict-approve") return "APPROVE";
  if (name === "verdict-changes") return "CHANGES_NEEDED";
  // The counter file lives in FAKE_CLAUDE_COUNTER_DIR (or the temp dir) so a later call sees the earlier one.
  const dir = process.env.FAKE_CLAUDE_COUNTER_DIR ?? tmpdir();
  const file = join(dir, `fake-claude-${name}.count`);
  const calls = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
  writeFileSync(file, String(calls + 1));
  if (calls > 0) return "APPROVE";
  return name === "verdict-wrong-once" ? "WRONG_REQUIREMENT" : "CHANGES_NEEDED";
}

if (process.env.FAKE_CLAUDE_RESULT_TEXT) {
  lines = lines.map((line) => {
    const event = JSON.parse(line);
    if (event.type === "result")
      return JSON.stringify({ ...event, result: process.env.FAKE_CLAUDE_RESULT_TEXT });
    return line;
  });
}

// Any run asked for a structured answer gets a verdict; unless a scenario says otherwise, it approves.
if (argv.includes("--json-schema")) {
  const verdict = verdictFor(scenario.startsWith("verdict") ? scenario : "verdict-approve");
  const structured = {
    verdict,
    issues:
      verdict === "APPROVE" ? [] : ["handle the empty case", "name the file the change touches"],
    summary: `fake ${verdict}`,
  };
  lines = lines.map((line) => {
    const event = JSON.parse(line);
    if (event.type !== "result") return line;
    return JSON.stringify({
      ...event,
      result: JSON.stringify(structured),
      structured_output: structured,
    });
  });
}
if (scenario === "crash") lines = lines.slice(0, 2);

for (let i = 0; i < lines.length; i++) {
  if (interrupted) {
    const aborted = read("interrupted.jsonl");
    const abortedSession = JSON.parse(aborted[0]).session_id;
    const last = aborted[aborted.length - 1].replaceAll(abortedSession, sessionId);
    process.stdout.write(`${last}\n`);
    process.exit(0);
  }
  if (cpuMs) burn(cpuMs);
  if (format === "stream-json") process.stdout.write(`${lines[i]}\n`);
  if (scenario === "crash" && i === lines.length - 1) {
    process.stdout.write('{"type":"assistant","message":{"con');
    process.exit(CRASH_EXIT);
  }
  if (delay && i < lines.length - 1) await sleep(delay);
}
if (format !== "stream-json") finish(lines);
