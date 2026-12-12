import { existsSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { NestworkEvent, Task } from "@nestwork/core";
import { Daemon, DaemonAlreadyRunningError } from "./daemon.js";
import { pidPath } from "./paths.js";
import { RpcCallError } from "./rpc-client.js";
import { startHarness, type Harness } from "./test-helpers.js";

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(() => h.close());

const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as RpcCallError).code;
  }
  return undefined;
};

const enqueue = (title: string, extra: Record<string, unknown> = {}) =>
  h.client.call<Task>("run.enqueue", { title, ...extra });

/** Puts a task in needs_you with a pending approval, as the pipeline engine will. */
function askApproval(task: Task): void {
  h.daemon.eventStore.append({
    type: "approval.requested",
    taskId: task.id,
    data: { approval: { id: 1, step: 0, kind: "plan", summary: "Approve the plan" } },
  });
}

describe("status and tasks", () => {
  it("reports the daemon, mode and task counts", async () => {
    await enqueue("Dark mode");
    const status = await h.client.call<Record<string, unknown>>("status");
    expect(status).toMatchObject({
      pid: process.pid,
      mode: "gated",
      counts: { queued: 1, running: 0, needs_you: 0 },
      agents: 0,
      pendingApprovals: 0,
    });
  });

  it("enqueues tasks with unique slugs and defaults", async () => {
    const a = await enqueue("Add dark mode!");
    const b = await enqueue("Add dark mode!");
    expect([a.slug, b.slug]).toEqual(["add-dark-mode", "add-dark-mode-2"]);
    expect(a).toMatchObject({
      id: 1,
      state: "queued",
      track: "quick",
      pipeline: "quick",
      base: "origin/main",
    });
    expect(await h.client.call<Task[]>("tasks.list", { state: "queued" })).toHaveLength(2);
    expect(await h.client.call<Task[]>("tasks.list", { state: "done" })).toHaveLength(0);
  });

  it("gets a task by id, slug, with steps, runs and approvals", async () => {
    const task = await enqueue("Login fix");
    const byId = await h.client.call<{ task: Task }>("tasks.get", { target: task.id });
    const bySlug = await h.client.call<{
      task: Task;
      steps: unknown[];
      runs: unknown[];
      approvals: unknown[];
    }>("tasks.get", { target: "login-fix" });
    expect(byId.task.id).toBe(bySlug.task.id);
    expect(bySlug).toMatchObject({ steps: [], runs: [], approvals: [] });
  });

  it("rejects a dependency on a task that does not exist", async () => {
    await expect(enqueue("x", { dependsOn: [9] })).rejects.toThrow(/does not exist/);
  });
});

describe("approvals, pause and resume", () => {
  it("approves the pending approval and queues the task again", async () => {
    const task = await enqueue("Plan me");
    askApproval(task);
    expect((await h.client.call<{ pendingApprovals: number }>("status")).pendingApprovals).toBe(1);

    const result = await h.client.call<{ approval: { decision: string; by: string }; task: Task }>(
      "approve",
      {
        target: "plan-me",
      },
    );
    expect(result.approval).toMatchObject({ decision: "approved", by: "cli" });
    expect(result.task.state).toBe("queued");
  });

  it("rejects with feedback", async () => {
    const task = await enqueue("Plan me");
    askApproval(task);
    const result = await h.client.call<{ approval: { decision: string; feedback: string } }>(
      "reject",
      {
        target: task.id,
        feedback: "use the existing helper",
      },
    );
    expect(result.approval).toMatchObject({
      decision: "rejected",
      feedback: "use the existing helper",
    });
  });

  it("says so when nothing is waiting", async () => {
    await enqueue("Idle");
    await expect(h.client.call("approve", { target: "idle" })).rejects.toThrow(
      /Nothing is waiting/,
    );
  });

  it("finds a task by the agent running on it", async () => {
    const task = await enqueue("By agent");
    h.daemon.eventStore.append({
      type: "run.started",
      taskId: task.id,
      runId: "r1",
      data: {
        run: {
          id: "r1",
          taskId: task.id,
          step: 0,
          agent: "fe-dev-1",
          role: "dev",
          source: "built-in",
          model: "sonnet",
          startedAt: 1,
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
        },
      },
    });
    askApproval(task);
    const result = await h.client.call<{ task: Task }>("approve", { target: "fe-dev-1" });
    expect(result.task.id).toBe(task.id);
  });

  it("pauses and resumes", async () => {
    const task = await enqueue("Pausable");
    expect((await h.client.call<Task>("pause", { target: task.id })).state).toBe("paused");
    await expect(h.client.call("pause", { target: task.id })).rejects.toThrow(/only queued/);
    expect((await h.client.call<Task>("resume", { target: task.id })).state).toBe("queued");
    await expect(h.client.call("resume", { target: task.id })).rejects.toThrow(/not paused/);
  });
});

describe("mode and config", () => {
  it("changes the mode and records the change", async () => {
    expect(await h.client.call("mode.set", { mode: "night" })).toEqual({
      mode: "night",
      previous: "gated",
    });
    expect((await h.client.call<{ mode: string }>("status")).mode).toBe("night");
    expect(h.daemon.eventStore.events({ types: ["mode.changed"] })).toHaveLength(1);
    await expect(h.client.call("mode.set", { mode: "reckless" })).rejects.toThrow();
  });

  it("reads and writes config, keeping the file valid", async () => {
    const before = await h.client.call<{ limits: { maxAgents: number } }>("config.get");
    expect(before.limits.maxAgents).toBe(8);

    await h.client.call("config.set", { path: "limits.maxAgents", value: 3 });
    expect(
      (await h.client.call<{ limits: { maxAgents: number } }>("config.get")).limits.maxAgents,
    ).toBe(3);
    expect(readFileSync(join(h.repo.dir, ".nestwork/config.yaml"), "utf8")).toMatch(/maxAgents: 3/);

    expect(
      await code(h.client.call("config.set", { path: "limits.maxAgents", value: "lots" })),
    ).toBe(-32602);
    expect(
      (await h.client.call<{ limits: { maxAgents: number } }>("config.get")).limits.maxAgents,
    ).toBe(3);
  });
});

describe("events.subscribe and log.query", () => {
  it("replays the backlog, then streams live events", async () => {
    await enqueue("First");
    const seen: NestworkEvent[] = [];
    h.client.on("event", (event) => seen.push(event as NestworkEvent));

    const ack = await h.client.call<{ lastSeq: number; replayed: number }>("events.subscribe", {
      afterSeq: 0,
    });
    expect(ack.replayed).toBeGreaterThanOrEqual(2);

    await enqueue("Second");
    await new Promise((r) => setTimeout(r, 50));
    expect(seen.map((e) => e.seq)).toEqual([...seen.map((e) => e.seq)].sort((a, b) => a - b));
    expect(seen.at(-1)?.type).toBe("task.queued");
    expect(new Set(seen.map((e) => e.seq)).size).toBe(seen.length);
  });

  it("filters the work log by kind and task", async () => {
    const task = await enqueue("Logged");
    h.daemon.eventStore.append({ type: "gate.failed", taskId: task.id, data: { gate: "lint" } });
    h.daemon.eventStore.append({ type: "git.fetched", data: { stale: false } });

    const gates = await h.client.call<{ events: { type: string; kind: string }[] }>("log.query", {
      kinds: ["gate"],
    });
    expect(gates.events.map((e) => [e.type, e.kind])).toEqual([["gate.failed", "gate"]]);

    const forTask = await h.client.call<{ events: unknown[] }>("log.query", { taskId: task.id });
    expect(forTask.events).toHaveLength(2);

    const limited = await h.client.call<{ events: unknown[] }>("log.query", { limit: 1 });
    expect(limited.events).toHaveLength(1);
  });
});

describe("cost.get", () => {
  it("adds tokens by task, model and agent, most first", async () => {
    const a = await enqueue("Big one");
    const b = await enqueue("Small one");
    const run = (id: string, task: Task, agent: string, model: string, tokens: number) => {
      h.daemon.eventStore.append({
        type: "run.started",
        taskId: task.id,
        runId: id,
        data: {
          run: {
            id,
            taskId: task.id,
            step: 0,
            agent,
            role: "dev",
            source: "built-in",
            model,
            startedAt: Date.now(),
            tokensIn: 0,
            tokensOut: 0,
            costUsd: 0,
          },
        },
      });
      h.daemon.eventStore.append({
        type: "run.result",
        taskId: task.id,
        runId: id,
        data: { tokensIn: tokens, tokensOut: 100 },
      });
    };
    run("r1", a, "dev-1", "claude-sonnet-5-5", 9000);
    run("r2", a, "dev-1", "claude-opus-5-5", 20000);
    run("r3", b, "dev-2", "claude-haiku-5-5", 400);

    const cost = await h.client.call<{
      tasks: { name: string; tokens: number; tries: number; models: string[] }[];
      models: { name: string; tokens: number }[];
      totals: { tokens: number; tasks: number };
    }>("cost.get");

    expect(cost.tasks.map((t) => [t.name, t.tokens, t.tries, t.models])).toEqual([
      ["big-one", 29200, 2, ["sonnet", "opus"]],
      ["small-one", 500, 1, ["haiku"]],
    ]);
    expect(cost.models.map((m) => m.name)).toEqual(["opus", "sonnet", "haiku"]);
    expect(cost.totals).toMatchObject({ tokens: 29700, tasks: 2 });
  });
});

describe("protocol errors", () => {
  it("answers unknown methods and bad params with standard codes", async () => {
    expect(await code(h.client.call("nope"))).toBe(-32601);
    expect(await code(h.client.call("run.enqueue", { title: "" }))).toBe(-32602);
    expect(await code(h.client.call("tasks.get", { target: "ghost" }))).toBe(-32000);
  });

  it("answers garbage with a parse error and keeps the connection usable", async () => {
    const socket = connect(h.daemon.socket);
    const lines: string[] = [];
    socket.setEncoding("utf8");
    socket.on("data", (c: string) => lines.push(...c.split("\n").filter(Boolean)));
    await new Promise((r) => socket.once("connect", r));
    socket.write("{not json\n");
    socket.write('{"jsonrpc":"2.0","id":7,"method":"status"}\n');
    await new Promise((r) => setTimeout(r, 100));
    socket.destroy();
    expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({ id: null, error: { code: -32700 } });
    expect(JSON.parse(lines[1] ?? "{}")).toMatchObject({ id: 7, result: { pid: process.pid } });
  });
});

describe("lifecycle", () => {
  it("refuses a second daemon for the same repo", async () => {
    const second = new Daemon({ repoRoot: h.repo.dir });
    await expect(second.start()).rejects.toBeInstanceOf(DaemonAlreadyRunningError);
    expect((await h.client.call<{ pid: number }>("status")).pid).toBe(process.pid);
  });

  it("stops on daemon.stop and removes its socket and pid file", async () => {
    await h.client.call("daemon.stop");
    await h.daemon.stopped;
    expect(existsSync(h.daemon.socket)).toBe(false);
    expect(existsSync(pidPath(h.repo.dir))).toBe(false);
  });

  it("keeps queued work queued across a clean restart", async () => {
    await enqueue("Survivor");
    h.client.close();
    await h.daemon.stop();
    const again = new Daemon({ repoRoot: h.repo.dir });
    await again.start();
    expect(again.eventStore.tasks().map((t) => [t.slug, t.state])).toEqual([
      ["survivor", "queued"],
    ]);
    expect(again.recovery).toEqual({ runs: 0, tasks: 0 });
    await again.stop();
  });
});
