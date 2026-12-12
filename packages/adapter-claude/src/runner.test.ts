import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import type { AdapterEvent } from "./events.js";
import { ClaudeRunner, type RunHandle } from "./runner.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nw-runner-"));
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const runner = (extra: { stopGraceMs?: number; onUnknown?: (r: string) => void } = {}) =>
  new ClaudeRunner({ binary: FAKE_CLAUDE, ...extra });

async function collect(handle: RunHandle): Promise<AdapterEvent[]> {
  const events: AdapterEvent[] = [];
  for await (const event of handle.events) events.push(event);
  return events;
}

const start = (
  scenario: string,
  extra: Partial<Parameters<ClaudeRunner["start"]>[0]> = {},
  r = runner(),
) => r.start({ cwd: dir, prompt: `go [fake:${scenario}]`, model: "haiku", ...extra });

describe("ClaudeRunner", () => {
  it("runs a normal task to a result and a clean exit", async () => {
    const handle = start("plain");
    const events = await collect(handle);
    const exit = await handle.done;

    expect(events.map((e) => e.type)).toEqual([
      "run.started",
      "run.message",
      "run.usage",
      "run.result",
      "run.exited",
    ]);
    expect(exit).toMatchObject({ exit: 0, sawResult: true, crashed: false });
    expect(exit.sessionId).toBeTruthy();
  });

  it("reports a tool denial on the result", async () => {
    const events = await collect(start("denied"));
    expect(events.some((e) => e.type === "run.tool" && e.data["phase"] === "denied")).toBe(true);
    expect(events.find((e) => e.type === "run.result")?.data["denials"]).toHaveLength(1);
  });

  it("surfaces rate-limit retries", async () => {
    const events = await collect(start("retry"));
    const retries = events.filter((e) => e.type === "run.retry");
    expect(retries).toHaveLength(2);
    expect(retries[0]?.data["error"]).toBe("rate_limit");
  });

  it("reports a usage-limit failure", async () => {
    const events = await collect(start("usage-limit"));
    expect(events.find((e) => e.type === "run.result")?.data).toMatchObject({ usageLimit: true });
  });

  it("pauses with SIGINT, then resumes the same session", async () => {
    vi.stubEnv("FAKE_CLAUDE_SLOW", "1");
    const first = start("plain");
    const iterator = first.events[Symbol.asyncIterator]();
    await iterator.next();
    const sessionId = await first.pause();
    expect(sessionId).toBeTruthy();
    const exit = await first.done;
    expect(exit).toMatchObject({ exit: 0, sawResult: true, crashed: false });

    vi.stubEnv("FAKE_CLAUDE_SLOW", "");
    const second = start("resume", sessionId ? { resumeSessionId: sessionId } : {});
    await collect(second);
    expect((await second.done).sessionId).toBe(sessionId);
  });

  it("escalates to SIGTERM when SIGINT is ignored", async () => {
    vi.stubEnv("FAKE_CLAUDE_SLOW", "1");
    vi.stubEnv("FAKE_CLAUDE_IGNORE_SIGINT", "1");
    const handle = start("plain", {}, runner({ stopGraceMs: 150 }));
    await handle.events[Symbol.asyncIterator]().next();
    const exit = await handle.stop();
    expect(exit.exit).toBe(143);
    expect(exit.crashed).toBe(true);
  });

  it("marks a crash mid-stream and keeps the events seen before it", async () => {
    const handle = start("crash");
    const events = await collect(handle);
    const exit = await handle.done;
    expect(exit).toMatchObject({ exit: 1, sawResult: false, crashed: true });
    expect(events.at(-1)).toMatchObject({ type: "run.exited", data: { crashed: true, exit: 1 } });
    expect(events.map((e) => e.type)).toContain("run.started");
  });

  it("logs and skips unknown events, and still finishes", async () => {
    const skipped: string[] = [];
    const handle = start("unknown", {}, runner({ onUnknown: (reason) => skipped.push(reason) }));
    const events = await collect(handle);
    expect(skipped).toHaveLength(1);
    expect(events.map((e) => e.type)).toContain("run.result");
    expect((await handle.done).crashed).toBe(false);
  });

  it("saves raw stdout and stderr per run", async () => {
    const logDir = join(dir, "logs");
    const handle = start("plain", { logDir, runId: "run-1" });
    await collect(handle);
    await handle.done;
    await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(join(logDir, "run-1.stderr.log"))).toBe(true);
    expect(readFileSync(join(logDir, "run-1.stdout.log"), "utf8")).toContain('"subtype":"init"');
  });

  it("reports a missing binary as a crash instead of throwing", async () => {
    const handle = new ClaudeRunner({ binary: join(dir, "nope") }).start({ cwd: dir, prompt: "x" });
    const events = await collect(handle);
    const exit = await handle.done;
    expect(exit.crashed).toBe(true);
    expect(events.at(-1)?.data["error"]).toMatch(/ENOENT/);
  });
});
