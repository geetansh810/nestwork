import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NestworkEvent, Task } from "@nestwork/core";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import { startHarness, type Harness } from "../test-helpers.js";
import { schedulerService } from "./scheduler.js";

let h: Harness;
beforeEach(() => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "60");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

async function until(check: () => boolean, ms = 15_000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 40));
  }
}

describe("DirectExecutor with fake-claude", () => {
  it("runs queued tasks through worktrees without exceeding maxAgents", async () => {
    h = await startHarness(
      { services: [schedulerService({ spacingMs: 0, sampleMs: 100 })] },
      { claude: { binary: FAKE_CLAUDE }, limits: { maxAgents: 2, maxCpu: 100, maxRamGb: 1000 } },
    );
    for (const n of [1, 2, 3, 4, 5]) {
      await h.client.call("run.enqueue", { title: `Work ${n} [fake:tool]` });
    }

    let active = 0;
    let peak = 0;
    h.daemon.eventStore.subscribe((e: NestworkEvent) => {
      if (e.type === "run.started") peak = Math.max(peak, ++active);
      if (e.type === "run.exited") active--;
    });

    await until(() => h.daemon.eventStore.tasks().every((t) => t.state === "done"));

    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(2);
    const store = h.daemon.eventStore;
    const task = store.task(1) as Task;
    expect(task.worktree).toBe(".nestwork/wt/work-1-fake-tool");
    expect(task.branch).toBe("task/work-1-fake-tool");
    expect(store.runs()).toHaveLength(5);
    expect(store.runs().every((r) => r.sessionId && r.endedAt && r.exit === 0)).toBe(true);
    expect(store.runs()[0]?.port).toBeGreaterThanOrEqual(3001);
  }, 30_000);

  it("marks a task failed when claude hits the usage limit", async () => {
    h = await startHarness(
      { services: [schedulerService({ spacingMs: 0, sampleMs: 100 })] },
      { claude: { binary: FAKE_CLAUDE } },
    );
    await h.client.call("run.enqueue", { title: "Limited [fake:usage-limit]" });
    await until(() => h.daemon.eventStore.task(1)?.state === "failed");
    const failed = h.daemon.eventStore.events({ types: ["task.failed"] })[0];
    expect(failed?.data["reason"]).toBe("usage limit");
  }, 30_000);

  it("pauses a running task with SIGINT and resumes the same session", async () => {
    vi.stubEnv("FAKE_CLAUDE_SLOW", "1");
    h = await startHarness(
      { services: [schedulerService({ spacingMs: 0, sampleMs: 100 })] },
      { claude: { binary: FAKE_CLAUDE } },
    );
    const task = await h.client.call<Task>("run.enqueue", { title: "Long [fake:plain]" });
    await until(() => h.daemon.eventStore.runs()[0]?.sessionId !== undefined);
    const sessionId = h.daemon.eventStore.runs()[0]?.sessionId;

    await h.client.call("pause", { target: task.id });
    await until(() => h.daemon.eventStore.runs()[0]?.endedAt !== undefined);
    expect(h.daemon.eventStore.task(task.id)?.state).toBe("paused");

    vi.stubEnv("FAKE_CLAUDE_SLOW", "");
    await h.client.call("resume", { target: task.id });
    await until(() => h.daemon.eventStore.task(task.id)?.state === "done");
    expect(h.daemon.eventStore.runs()).toHaveLength(2);
    expect(h.daemon.eventStore.runs()[1]?.sessionId).toBe(sessionId);
  }, 30_000);
});
