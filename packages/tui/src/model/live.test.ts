import { describe, expect, it } from "vitest";
import type { NestworkEvent } from "@nestwork/core";
import {
  buildViewModel,
  offlineModel,
  toWorkLogRow,
  type LiveConfig,
  type Overview,
  type OverviewTask,
} from "./live.js";

const NOW = new Date(2026, 11, 13, 21, 45).getTime();
const MIN = 60_000;
const steps = [4, 6, 7, 11, 15, 16].map((n) => ({ n, name: `s${n}`, role: null, model: null }));

const task = (
  id: number,
  state: OverviewTask["state"],
  extra: Partial<OverviewTask> = {},
): OverviewTask => ({
  id,
  slug: `task-${id}`,
  title: `Do thing ${id}`,
  track: "quick",
  pipeline: "quick",
  state,
  currentStep: 7,
  base: "origin/main @ abc1234",
  branch: `task/task-${id}`,
  worktree: `.nestwork/wt/task-${id}`,
  dependsOn: [],
  night: false,
  pipelineSteps: steps,
  lastRun:
    state === "queued"
      ? null
      : {
          agent: `dev-${id}`,
          role: "dev",
          model: "sonnet",
          tokensIn: 30_000,
          tokensOut: 12_000,
          startedAt: NOW - 12 * MIN,
          endedAt: null,
        },
  step: { n: 7, name: "build", status: "in_progress" },
  run:
    state === "running" ? { agent: `dev-${id}`, port: 3000 + id, startedAt: NOW - 12 * MIN } : null,
  approval: null,
  ...extra,
});

const config: LiveConfig = {
  base: "origin/main",
  limits: { maxCpu: 75, maxRamGb: 12, maxAgents: 8 },
  pacing: { enabled: true, pauseAt: 80 },
};

const overview = (tasks: OverviewTask[], status: Partial<Overview["status"]> = {}): Overview => ({
  status: {
    mode: "gated",
    counts: {},
    agents: 1,
    pendingApprovals: 0,
    resources: { cpuAvgPercent: 34.2, ramUsedGb: 7.1, ramTotalGb: 16 },
    pacer: { enabled: true, state: "open", usagePercent: 51 },
    ...status,
  },
  tasks,
  tokensToday: { in: 300_000, out: 40_000 },
  repo: { root: "/Users/sam/code/shop", branch: "main", user: "Sam Lee" },
});

const build = (o: Overview, events: NestworkEvent[] = []) =>
  buildViewModel({ overview: o, config, events, doneToday: 3, now: NOW, home: "/Users/sam" });

describe("buildViewModel", () => {
  it("counts tasks by state and ignores finished ones in the lists", () => {
    const vm = build(
      overview([
        task(1, "running"),
        task(2, "running"),
        task(3, "needs_you", {
          approval: { id: 1, kind: "plan", step: 4, summary: "1. a\n2. b", requestedAt: NOW },
        }),
        task(4, "paused"),
        task(5, "queued"),
        task(6, "done"),
        task(7, "failed"),
      ]),
    );
    expect(vm.counts).toEqual({ running: 2, needsYou: 1, paused: 1, queued: 1, doneToday: 3 });
    expect(vm.tasks.map((t) => t.id)).toEqual([1, 2, 3, 4]);
    expect(vm.agents.map((a) => a.name)).toEqual(["dev-1", "dev-2", "dev-3", "dev-4"]);
  });

  it("stamps a task with a time today and a date before that", () => {
    const at = (startedAt: number) => {
      const t = task(1, "running");
      const lastRun = t.lastRun && { ...t.lastRun, startedAt, endedAt: null };
      return build(overview([{ ...t, lastRun }])).tasks[0]?.at;
    };
    expect(at(NOW - 5 * MIN)).toBe("21:40");
    expect(at(new Date(2026, 11, 12, 9, 0).getTime())).toBe("12 Dec");
  });

  it("fills the header, meters and usage from the daemon and the config", () => {
    const vm = build(overview([task(1, "running")]));
    expect(vm.repo).toMatchObject({
      dir: "~/code/shop",
      branch: "main",
      mode: "gated",
      user: "Sam",
    });
    expect(vm.resources).toEqual({
      cpu: { value: 34.2, cap: 75 },
      ramGb: { value: 7.1, cap: 12, total: 16 },
    });
    expect(vm.usage).toEqual({ percent: 51, estimate: false, pacing: "on", pauseAt: 80 });
    expect(vm.tokensToday).toEqual({
      total: 340_000,
      savedVsAllOpusPercent: null,
      savedTokens: null,
    });
  });

  it("marks the steps a pipeline leaves out as skipped, and names the current step", () => {
    const vm = build(overview([task(1, "running")]));
    expect(vm.tasks[0]).toMatchObject({ step: 7, stepName: "build", who: "dev-1" });
    expect(vm.tasks[0]?.skipped).toEqual([0, 1, 2, 3, 5, 8, 9, 10, 12, 13, 14]);
  });

  it("turns a pending approval into a needs-you row, an agent row and an approval modal", () => {
    const vm = build(
      overview([
        task(3, "needs_you", {
          currentStep: 4,
          approval: {
            id: 1,
            kind: "plan",
            step: 4,
            summary: "1. add table\n2. add endpoint",
            requestedAt: NOW,
          },
        }),
      ]),
    );
    expect(vm.needsYou).toEqual([
      { agent: "dev-3", kind: "plan", task: 3, label: "approve plan", detail: "task-3 · step 4" },
    ]);
    expect(vm.agents[0]).toMatchObject({
      text: "plan ready · needs you",
      state: "needsYou",
      minutes: null,
    });
    expect(vm.approvals[0]).toMatchObject({
      kind: "plan",
      slug: "task-3",
      plan: ["1. add table", "2. add endpoint"],
      waiting: "1 of 1",
    });
    expect(vm.approvals[0]?.onApproval).toEqual([
      "step 6: s6",
      "step 7: s7",
      "step 11: s11",
      "step 15: s15",
      "step 16: s16",
    ]);
  });

  it("says what each queued task is waiting for", () => {
    const base = overview(
      [
        task(1, "running"),
        task(2, "queued", { dependsOn: [1] }),
        task(3, "queued"),
        task(4, "queued", { night: true }),
      ],
      { blockedBy: "cpu" },
    );
    expect(build(base).queue.map((q) => q.waitsFor)).toEqual(["task 1", "cpu", "cpu"]);

    const paced = overview([task(3, "queued")], {
      pacer: { enabled: true, state: "pacing", usagePercent: 85 },
    });
    expect(build(paced).queue[0]?.waitsFor).toBe("usage");

    const night = overview([task(4, "queued", { night: true })], {
      pacer: { enabled: true, state: "open", usagePercent: 10, nightShift: { open: false } },
    });
    expect(build(night).queue[0]?.waitsFor).toBe("night");
  });

  it("says pacing when a task is paused while the pacer holds runs", () => {
    const vm = build(
      overview([task(4, "paused")], {
        pacer: { enabled: true, state: "pacing", usagePercent: 85 },
      }),
    );
    expect(vm.agents[0]?.text).toBe("paused · usage pacing");
    expect(vm.tasks[0]?.note).toBe("usage pacing");
  });

  it("has an unknown usage until claude reports one", () => {
    expect(
      build(overview([], { pacer: { enabled: true, state: "open", usagePercent: null } })).usage
        .percent,
    ).toBeNull();
  });

  it("lists a push approval in the merge queue", () => {
    const vm = build(
      overview([
        task(1, "needs_you", {
          currentStep: 16,
          approval: { id: 2, kind: "push", step: 16, summary: "ok", requestedAt: NOW },
        }),
      ]),
    );
    expect(vm.mergeQueue).toEqual([{ branch: "task/task-1", status: "✓ checks · push waits" }]);
  });
});

describe("work log rows", () => {
  const tasks = new Map([[1, task(1, "running")]]);
  const event = (
    type: NestworkEvent["type"],
    data: Record<string, unknown>,
    taskId = 1,
  ): NestworkEvent => ({ seq: 1, at: NOW, type, taskId, data });

  it("maps checks, approvals, pacing and git events", () => {
    expect(toWorkLogRow(event("gate.passed", { command: "pnpm test" }), tasks)).toMatchObject({
      kind: "test",
      ok: true,
      text: "pnpm test",
      agent: "dev-1",
      task: "T-1",
      time: "21:45",
    });
    expect(
      toWorkLogRow(
        event("gate.failed", { command: "pnpm lint", output: "\nsrc/a.ts:3 bad" }),
        tasks,
      ),
    ).toMatchObject({ kind: "test", ok: false, text: "pnpm lint · src/a.ts:3 bad" });
    expect(
      toWorkLogRow(event("approval.requested", { approval: { kind: "plan" } }), tasks),
    ).toMatchObject({ kind: "gate", waiting: true, text: "plan for task-1 waits for you" });
    expect(
      toWorkLogRow(event("pacer.paused", { reason: "usage 85%" }, 0), new Map()),
    ).toMatchObject({ kind: "gate", paused: true, agent: "owlly" });
    expect(
      toWorkLogRow(event("git.fetched", { ref: "origin/main", stale: true }), tasks),
    ).toMatchObject({ kind: "git", text: "fetched origin/main · offline, stale" });
  });

  it("marks a denied call in the log, with what was refused", () => {
    expect(
      toWorkLogRow(event("run.denied", { name: "Bash", message: "not allowed" }), tasks),
    ).toMatchObject({
      kind: "gate",
      ok: false,
      text: "denied Bash · not allowed on this run",
      detail: { ran: "Bash", saw: "not allowed" },
    });
  });

  it("skips events that are noise", () => {
    expect(toWorkLogRow(event("run.tool", { name: "Read" }), tasks)).toBeUndefined();
    expect(toWorkLogRow(event("run.message", {}), tasks)).toBeUndefined();
  });

  it("lists the newest first and at most 14", () => {
    const events = Array.from({ length: 20 }, (_, i): NestworkEvent => ({
      seq: i + 1,
      at: NOW + i * 1000,
      type: "git.checkpoint",
      taskId: 1,
      data: { n: i },
    }));
    const vm = build(overview([task(1, "running")]), events);
    expect(vm.workLog).toHaveLength(14);
    expect(vm.workLog[0]?.text).toBe("checkpoint after step 19");
  });
});

describe("offlineModel", () => {
  it("is empty and says the daemon is off", () => {
    const vm = offlineModel("/Users/sam/code/shop");
    expect(vm.daemon).toBe("off");
    expect(vm.tasks).toEqual([]);
    expect(vm.counts).toEqual({ running: 0, needsYou: 0, paused: 0, queued: 0, doneToday: 0 });
  });
});
