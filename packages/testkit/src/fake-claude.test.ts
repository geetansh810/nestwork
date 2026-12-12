import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FAKE_CLAUDE, FIXTURES_DIR, FIXTURE_CLI_VERSION } from "./paths.js";

const FIXTURES = join(FIXTURES_DIR, `claude-${FIXTURE_CLI_VERSION}`);
const STREAM_ARGS = ["-p", "--output-format", "stream-json", "--verbose", "--model", "haiku"];

const lines = (text: string) => text.split("\n").filter(Boolean);
const fixture = (name: string) => lines(readFileSync(join(FIXTURES, `${name}.jsonl`), "utf8"));
const sessionOf = (jsonl: string[]) =>
  (JSON.parse(jsonl[0] ?? "{}") as { session_id: string }).session_id;

function run(scenario: string, extra: string[] = [], env: Record<string, string> = {}) {
  const result = spawnSync(
    process.execPath,
    [FAKE_CLAUDE, ...STREAM_ARGS, ...extra, `hello [fake:${scenario}]`],
    { encoding: "utf8", env: { ...process.env, FAKE_CLAUDE_DELAY_MS: "0", ...env } },
  );
  return { ...result, out: lines(result.stdout) };
}

describe("fake-claude replays the recorded fixtures", () => {
  it.each(["plain", "tool", "denied"])("%s matches the real recording line for line", (name) => {
    const { out, status } = run(name);
    const recorded = fixture(name);
    const normalise = (jsonl: string[]) =>
      jsonl.map((l) => l.replaceAll(sessionOf(jsonl), "SESSION"));
    expect(status).toBe(0);
    expect(normalise(out)).toEqual(normalise(recorded));
  });

  it("gives each run its own session id", () => {
    expect(sessionOf(run("plain").out)).not.toBe(sessionOf(run("plain").out));
  });

  it("keeps the session id on --resume", () => {
    const result = spawnSync(
      process.execPath,
      [FAKE_CLAUDE, ...STREAM_ARGS, "--resume", "abc-123", "again"],
      { encoding: "utf8", env: { ...process.env, FAKE_CLAUDE_DELAY_MS: "0" } },
    );
    const sessions = lines(result.stdout).map(
      (l) => (JSON.parse(l) as { session_id: string }).session_id,
    );
    expect(new Set(sessions)).toEqual(new Set(["abc-123"]));
  });

  it("emits api_retry events for the retry scenario", () => {
    const events = run("retry").out.map(
      (l) => JSON.parse(l) as { type: string; subtype?: string; error?: string },
    );
    const retries = events.filter((e) => e.subtype === "api_retry");
    expect(retries.map((e) => e.error)).toEqual(["rate_limit", "rate_limit"]);
    expect(events.at(-1)?.type).toBe("result");
  });

  it("fails the result with a 429 in the usage-limit scenario", () => {
    const last = JSON.parse(run("usage-limit").out.at(-1) ?? "{}") as {
      is_error: boolean;
      api_error_status: number;
    };
    expect(last).toMatchObject({ is_error: true, api_error_status: 429 });
  });

  it("includes an unknown event type and field for the unknown scenario", () => {
    expect(run("unknown").stdout).toContain('"type":"hologram"');
  });

  it("dies mid-line with exit 1 in the crash scenario", () => {
    const { status, stdout } = run("crash");
    expect(status).toBe(1);
    expect(stdout.endsWith("\n")).toBe(false);
  });

  it("rejects unknown scenarios", () => {
    expect(run("nope").status).toBe(2);
  });
});

describe("fake-claude signals", () => {
  const start = () =>
    spawn(process.execPath, [FAKE_CLAUDE, ...STREAM_ARGS, "slow [fake:plain]"], {
      env: { ...process.env, FAKE_CLAUDE_SLOW: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    });

  it("ends the turn with an aborted result on SIGINT and exits 0", async () => {
    const child = start();
    let out = "";
    child.stdout.on("data", (c: Buffer) => {
      out += c.toString();
      if (out.includes('"subtype":"init"')) child.kill("SIGINT");
    });
    const code = await new Promise((r) => child.on("exit", r));
    const last = JSON.parse(lines(out).at(-1) ?? "{}") as {
      subtype: string;
      terminal_reason: string;
    };
    expect(code).toBe(0);
    expect(last).toMatchObject({
      subtype: "error_during_execution",
      terminal_reason: "aborted_streaming",
    });
  });

  it("exits 143 on SIGTERM", async () => {
    const child = start();
    child.stdout.once("data", () => child.kill("SIGTERM"));
    expect(await new Promise((r) => child.on("exit", r))).toBe(143);
  });
});
