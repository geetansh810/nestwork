import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { NestworkEvent } from "@nestwork/core";
import { EventStore } from "./store.js";
import { sampleRun, sampleTask } from "./test-helpers.js";

let dir: string;
let store: EventStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nw-store-"));
  store = EventStore.open(join(dir, "state.db"));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("EventStore", () => {
  it("queues tasks with increasing ids and projects them", () => {
    const a = store.queueTask(sampleTask("a"));
    const b = store.queueTask(sampleTask("b"));
    expect([a.id, b.id]).toEqual([1, 2]);
    expect(store.tasks().map((t) => t.slug)).toEqual(["a", "b"]);
    expect(store.task(1)?.state).toBe("queued");
  });

  it("projects a task through steps, runs and an approval", () => {
    const task = store.queueTask(sampleTask());
    store.append({ type: "task.started", taskId: task.id });
    store.append({
      type: "step.started",
      taskId: task.id,
      data: { step: { n: 0, name: "plan", role: "architect", model: "opus" } },
    });
    store.append({
      type: "run.started",
      taskId: task.id,
      runId: "r1",
      data: { run: sampleRun("r1", task.id) },
    });
    store.append({
      type: "run.result",
      taskId: task.id,
      runId: "r1",
      data: { sessionId: "s1", tokensIn: 10, tokensOut: 5, costUsd: 0.02 },
    });
    store.append({
      type: "approval.requested",
      taskId: task.id,
      data: { approval: { id: 1, step: 0, kind: "plan", summary: "Approve plan" } },
    });

    expect(store.task(task.id)?.state).toBe("needs_you");
    expect(store.steps(task.id)[0]).toMatchObject({ name: "plan", status: "in_progress" });
    expect(store.run("r1")).toMatchObject({ sessionId: "s1", tokensOut: 5 });
    expect(store.approvals({ pending: true })).toHaveLength(1);

    store.append({
      type: "approval.given",
      taskId: task.id,
      data: { id: 1, decision: "approved", by: "me" },
    });
    expect(store.approvals({ pending: true })).toHaveLength(0);
    expect(store.approvals()[0]).toMatchObject({ decision: "approved", by: "me" });
  });

  it("notifies subscribers after each append and stops after unsubscribe", () => {
    const seen: NestworkEvent[] = [];
    const off = store.subscribe((e) => seen.push(e));
    store.queueTask(sampleTask());
    off();
    store.append({ type: "daemon.started" });
    expect(seen.map((e) => e.type)).toEqual(["task.queued"]);
  });

  it("queries events by task, type and position", () => {
    const t = store.queueTask(sampleTask());
    store.append({ type: "task.started", taskId: t.id });
    store.append({ type: "daemon.started" });
    expect(store.events({ taskId: t.id })).toHaveLength(2);
    expect(store.events({ types: ["daemon.started"] })).toHaveLength(1);
    expect(store.events({ afterSeq: 2 }).map((e) => e.seq)).toEqual([3]);
    expect(store.events({ limit: 1 })).toHaveLength(1);
  });

  it("skips events about records it has never seen", () => {
    store.append({ type: "task.done", taskId: 99 });
    store.append({ type: "run.exited", runId: "ghost", data: { exit: 1 } });
    expect(store.tasks()).toEqual([]);
    expect(store.lastSeq()).toBe(2);
  });

  it("rebuilds from a snapshot plus later events to the same projections", () => {
    const t = store.queueTask(sampleTask());
    store.snapshot();
    store.append({ type: "task.started", taskId: t.id });
    const before = store.dump();
    store.rebuild({ fromSnapshot: true });
    expect(store.dump()).toEqual(before);
  });

  it("appendAll is atomic", () => {
    const t = store.queueTask(sampleTask());
    expect(() =>
      store.appendAll([
        { type: "task.started", taskId: t.id },
        { type: "task.done", taskId: t.id, data: { bad: 1n as unknown as number } },
      ]),
    ).toThrow();
    expect(store.task(t.id)?.state).toBe("queued");
    expect(store.lastSeq()).toBe(1);
  });
});
