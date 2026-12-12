import { afterEach, describe, expect, it } from "vitest";
import type { Task } from "@nestwork/core";
import type { DaemonContext } from "../context.js";
import type { Executor } from "./executor.js";
import type { ResourceSources } from "./resources.js";
import { schedulerService } from "./scheduler.js";
import { startHarness, type Harness } from "../test-helpers.js";

/** Executor that starts tasks but lets the test decide when each one ends. */
class ManualExecutor implements Executor {
  started: number[] = [];
  /** Tasks that ask a person for approval as soon as they start, then hand the slot back. */
  needsYou = new Set<number>();
  paused: number[] = [];
  stoppedAll = false;
  private finish = new Map<number, () => void>();

  execute(task: Task, context: DaemonContext): Promise<void> {
    this.started.push(task.id);
    context.store.append({ type: "task.started", taskId: task.id });
    if (this.needsYou.has(task.id)) {
      context.store.append({
        type: "approval.requested",
        taskId: task.id,
        data: { approval: { id: task.id, step: 0, kind: "plan", summary: "x" } },
      });
      return Promise.resolve();
    }
    return new Promise((resolve) => this.finish.set(task.id, resolve));
  }
  complete(taskId: number, h: Harness): void {
    h.daemon.eventStore.append({ type: "task.done", taskId });
    this.finish.get(taskId)?.();
  }
  pause(taskId: number): Promise<void> {
    this.paused.push(taskId);
    return Promise.resolve();
  }
  stopAll(): Promise<void> {
    this.stoppedAll = true;
    for (const resolve of this.finish.values()) resolve();
    return Promise.resolve();
  }
}

function sources(): ResourceSources & {
  cpuBusy: number;
  ramGb: number;
  idle: number;
  total: number;
} {
  const s = {
    cpuBusy: 0,
    ramGb: 2,
    idle: 0,
    total: 0,
    cores: 4,
    now: Date.now,
    cpuTimes: () => {
      s.total += 1000;
      s.idle += 1000 * (1 - s.cpuBusy / 100);
      return { idle: s.idle, total: s.total };
    },
    memory: () => Promise.resolve({ usedGb: s.ramGb, totalGb: 32 }),
    usage: () => Promise.resolve(new Map()),
    tree: (pid: number) => Promise.resolve([pid]),
  };
  return s;
}

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const settle = () => new Promise((r) => setTimeout(r, 40));

async function setup(
  config: Record<string, unknown> = {},
  extra: Parameters<typeof schedulerService>[0] = {},
) {
  const executor = new ManualExecutor();
  const src = sources();
  h = await startHarness(
    {
      services: [
        schedulerService({ executor, sources: src, spacingMs: 0, sampleMs: 30, ...extra }),
      ],
    },
    { limits: { maxAgents: 2, maxCpu: 75, maxRamGb: 12 }, ...config },
  );
  const enqueue = (title: string, extra: Record<string, unknown> = {}) =>
    h?.client.call<Task>("run.enqueue", { title, ...extra }) as Promise<Task>;
  return { executor, src, enqueue, h };
}

describe("scheduler admission", () => {
  it("never runs more than maxAgents, and starts the next when one finishes", async () => {
    const { executor, enqueue } = await setup();
    for (const n of [1, 2, 3, 4]) await enqueue(`task ${n}`);
    await settle();
    expect(executor.started).toEqual([1, 2]);

    executor.complete(1, h as Harness);
    await settle();
    expect(executor.started).toEqual([1, 2, 3]);
    expect(
      (await (h as Harness).client.call<{ agents: number }>("status")).agents,
    ).toBeLessThanOrEqual(2);
  });

  it("holds new runs while CPU is over the cap, and releases them when it drops", async () => {
    const { executor, src, enqueue } = await setup({
      limits: { maxAgents: 4, maxCpu: 70, maxRamGb: 12 },
    });
    src.cpuBusy = 95;
    await new Promise((r) => setTimeout(r, 200));
    await enqueue("waits for cpu");
    await new Promise((r) => setTimeout(r, 200));
    expect(executor.started).toEqual([]);
    expect((await (h as Harness).client.call<{ blockedBy: string }>("status")).blockedBy).toBe(
      "cpu",
    );

    src.cpuBusy = 5;
    await new Promise((r) => setTimeout(r, 500));
    expect(executor.started).toEqual([1]);
  });

  it("holds new runs while RAM is over the cap", async () => {
    const { executor, src, enqueue } = await setup({
      limits: { maxAgents: 4, maxCpu: 75, maxRamGb: 8 },
    });
    src.ramGb = 9;
    await new Promise((r) => setTimeout(r, 100));
    await enqueue("waits for ram");
    await new Promise((r) => setTimeout(r, 150));
    expect(executor.started).toEqual([]);
    src.ramGb = 3;
    await new Promise((r) => setTimeout(r, 200));
    expect(executor.started).toEqual([1]);
  });

  it("does not start a task that plans to touch files a running task touches", async () => {
    const { executor, enqueue } = await setup({
      limits: { maxAgents: 3, maxCpu: 75, maxRamGb: 12 },
    });
    await enqueue("auth", { files: ["src/auth"] });
    await enqueue("login", { files: ["src/auth/login.ts"] });
    await enqueue("docs", { files: ["docs/readme.md"] });
    await settle();
    expect(executor.started).toEqual([1, 3]);

    executor.complete(1, h as Harness);
    await settle();
    expect(executor.started).toEqual([1, 3, 2]);
  });

  it("starts higher priority first, and runs a task only after its dependency is done", async () => {
    const { executor, enqueue } = await setup({
      limits: { maxAgents: 1, maxCpu: 75, maxRamGb: 12 },
    });
    await enqueue("base");
    await settle();
    await enqueue("low");
    await enqueue("dependent", { dependsOn: [1], priority: 9 });
    await enqueue("high", { priority: 5 });
    await settle();
    expect(executor.started).toEqual([1]);

    executor.complete(1, h as Harness);
    await settle();
    // The dependent task (id 3) is now allowed and has the highest priority.
    expect(executor.started).toEqual([1, 3]);
    executor.complete(3, h as Harness);
    await settle();
    expect(executor.started).toEqual([1, 3, 4]);
  });

  it("is not blocked by a task that is waiting on a person", async () => {
    const { executor, enqueue } = await setup({
      limits: { maxAgents: 1, maxCpu: 75, maxRamGb: 12 },
    });
    executor.needsYou.add(1);
    await enqueue("needs me");
    await enqueue("other a");
    await settle();
    expect(executor.started).toEqual([1, 2]);
    expect(
      (await (h as Harness).client.call<Task[]>("tasks.list", { state: "needs_you" })).map(
        (t) => t.id,
      ),
    ).toEqual([1]);
  });

  it("spaces admissions so each new agent shows up in the CPU numbers", async () => {
    const { executor, enqueue } = await setup({}, { spacingMs: 250 });
    await enqueue("a");
    await enqueue("b");
    await settle();
    expect(executor.started).toEqual([1]);
    await new Promise((r) => setTimeout(r, 350));
    expect(executor.started).toEqual([1, 2]);
  });
});

describe("scheduler control", () => {
  it("asks the executor to pause a running task when it is paused", async () => {
    const { executor, enqueue } = await setup();
    const task = await enqueue("pause me");
    await settle();
    await (h as Harness).client.call("pause", { target: task.id });
    await settle();
    expect(executor.paused).toEqual([task.id]);
  });

  it("stops every run without killing, on shutdown", async () => {
    const { executor, enqueue } = await setup();
    await enqueue("a");
    await settle();
    await (h as Harness).daemon.stop();
    expect(executor.stoppedAll).toBe(true);
  });

  it("reports resources and what is blocking in status", async () => {
    const { enqueue } = await setup();
    await enqueue("a");
    await settle();
    const status = await (h as Harness).client.call<{
      resources: { ramTotalGb: number };
      services: string[];
    }>("status");
    expect(status.services).toEqual(["scheduler"]);
    expect(status.resources.ramTotalGb).toBe(32);
    expect(await (h as Harness).client.call("resources.get")).toMatchObject({ ramTotalGb: 32 });
  });
});
