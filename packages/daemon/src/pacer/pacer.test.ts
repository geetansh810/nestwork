import { afterEach, describe, expect, it } from "vitest";
import type { Task } from "@nestwork/core";
import type { DaemonContext } from "../context.js";
import { Daemon } from "../daemon.js";
import type { Executor } from "../scheduler/executor.js";
import { schedulerService } from "../scheduler/scheduler.js";
import { startHarness, type Harness } from "../test-helpers.js";
import { PacerService } from "./pacer.js";
import { PROBE_BACKOFF_MS } from "./state-machine.js";

class RecordingExecutor implements Executor {
  started: number[] = [];
  private readonly open: (() => void)[] = [];
  execute(task: Task, context: DaemonContext): Promise<void> {
    this.started.push(task.id);
    context.store.append({ type: "task.started", taskId: task.id });
    return new Promise((resolve) => this.open.push(resolve));
  }
  pause = () => Promise.resolve();
  stopAll = () => {
    for (const resolve of this.open) resolve();
    return Promise.resolve();
  };
}

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

async function setup(
  options: {
    now?: () => number;
    probe?: () => Promise<boolean>;
    config?: Record<string, unknown>;
  } = {},
) {
  const executor = new RecordingExecutor();
  const pacer = new PacerService({
    tickMs: 3_600_000,
    ...(options.now && { now: options.now }),
    ...(options.probe && { probe: options.probe }),
  });
  h = await startHarness(
    { services: [() => pacer, schedulerService({ executor, spacingMs: 0, sampleMs: 40 })] },
    { limits: { maxAgents: 4, maxCpu: 100, maxRamGb: 1000 }, ...options.config },
  );
  const store = (h as Harness).daemon.eventStore;
  const enqueue = (title: string, extra: Record<string, unknown> = {}) =>
    (h as Harness).client.call<Task>("run.enqueue", { title, ...extra });
  return { executor, pacer, store, enqueue };
}

const usage = (
  store: ReturnType<Daemon["eventStore"]["append"]> extends never
    ? never
    : { append: Daemon["eventStore"]["append"] },
  fiveHour: number,
  status = "allowed",
) =>
  store.append({
    type: "run.usage",
    data: { status, fiveHour, sevenDay: 0.1, resetsAt: 1_900_000_000 },
  });

describe("pacer service", () => {
  it("holds new runs when usage passes pauseAt, lets running ones continue, and resumes", async () => {
    const { executor, pacer, store, enqueue } = await setup();
    await enqueue("first");
    await settle();
    expect(executor.started).toEqual([1]);

    usage(store, 0.85);
    await enqueue("second");
    await settle();
    expect(pacer.state.state).toBe("pacing");
    expect(executor.started).toEqual([1]);
    expect(store.task(1)?.state).toBe("running");
    expect(store.events({ types: ["pacer.paused"] })[0]?.data).toMatchObject({
      state: "pacing",
      usage: 85,
    });

    usage(store, 0.4);
    await settle();
    expect(pacer.state.state).toBe("open");
    expect(executor.started).toEqual([1, 2]);
    expect(store.events({ types: ["pacer.resumed"] })).toHaveLength(1);
  });

  it("closes on a usage-limit result, then reopens when the probe succeeds", async () => {
    let probes = 0;
    let clock = 1_000_000;
    const { executor, pacer, store, enqueue } = await setup({
      now: () => clock,
      probe: () => Promise.resolve(++probes > 0),
    });
    store.append({
      type: "run.result",
      data: { isError: true, usageLimit: true, apiErrorStatus: 429 },
    });
    await enqueue("blocked");
    await settle();
    expect(pacer.state.state).toBe("closed");
    expect(executor.started).toEqual([]);

    await pacer.tick();
    expect(probes).toBe(0);

    clock += PROBE_BACKOFF_MS[0] ?? 0;
    await pacer.tick();
    expect(probes).toBe(1);
    expect(pacer.state.state).toBe("open");
    expect(store.events({ types: ["pacer.probe"] })[0]?.data).toEqual({ ok: true });
    await settle();
    expect(executor.started).toEqual([1]);
  });

  it("keeps the doors closed when the probe fails", async () => {
    let clock = 1_000_000;
    const { pacer, store } = await setup({ now: () => clock, probe: () => Promise.resolve(false) });
    store.append({ type: "run.result", data: { isError: true, usageLimit: true } });
    clock += PROBE_BACKOFF_MS[0] ?? 0;
    await pacer.tick();
    expect(pacer.state).toMatchObject({ state: "closed", probeAttempts: 1 });
  });

  it("starts night tasks only inside the night-shift window", async () => {
    let clock = new Date(2026, 11, 13, 12, 0).getTime();
    const { executor, store, enqueue } = await setup({ now: () => clock });
    await enqueue("by day");
    await enqueue("for the night", { night: true });
    await settle();
    expect(executor.started).toEqual([1]);

    clock = new Date(2026, 11, 14, 2, 0).getTime();
    store.append({ type: "daemon.started" });
    await (h as Harness).client.call("config.set", {
      path: "pacing.nightShift",
      value: "23:00-07:00",
    });
    await settle();
    expect(executor.started).toEqual([1, 2]);
  });

  it("ignores usage when pacing is switched off", async () => {
    const { executor, pacer, store, enqueue } = await setup({
      config: { pacing: { enabled: false } },
    });
    usage(store, 0.99);
    await enqueue("goes anyway");
    await settle();
    expect(pacer.state.state).toBe("open");
    expect(executor.started).toEqual([1]);
  });

  it("reports its state and night window in status and pacer.get", async () => {
    const { store } = await setup();
    usage(store, 0.58);
    const status = await (h as Harness).client.call<{ pacer: Record<string, unknown> }>("status");
    expect(status.pacer).toMatchObject({
      enabled: true,
      state: "open",
      usagePercent: 58,
      usageSource: "reported by claude",
    });
    expect(status.pacer["nightShift"]).toMatchObject({ window: "23:00-07:00" });
    expect(await (h as Harness).client.call("pacer.get")).toMatchObject({ usagePercent: 58 });
  });
});

describe("pacer after a restart", () => {
  it("comes back closed, with its probe time, from the event log", async () => {
    h = await startHarness();
    const { repo, daemon } = h;
    daemon.eventStore.append({
      type: "run.usage",
      data: { status: "allowed", fiveHour: 0.9, sevenDay: 0.2 },
    });
    daemon.eventStore.append({
      type: "pacer.paused",
      data: { state: "closed", reason: "usage limit reached", nextProbeAt: 12345 },
    });
    h.client.close();
    await daemon.stop();

    const pacer = new PacerService({ tickMs: 3_600_000, probe: () => Promise.resolve(false) });
    const again = new Daemon({ repoRoot: repo.dir, services: [() => pacer] });
    await again.start();
    expect(pacer.state).toMatchObject({ state: "closed", nextProbeAt: 12345 });
    expect(pacer.state.usage?.percent).toBe(90);
    await again.stop();
    h = {
      ...h,
      daemon: again,
      client: { close: () => undefined } as never,
      close: async () => repo.cleanup(),
    };
  });
});
