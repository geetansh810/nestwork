import { describe, expect, it } from "vitest";
import type { Task } from "@nestwork/core";
import {
  AGING_STEP_MS,
  effectivePriority,
  filesOverlap,
  pickNext,
  roomForAnother,
  type Candidate,
} from "./admission.js";

const caps = { maxCpu: 75, maxRamGb: 12, maxAgents: 2 };
const idle = { runningAgents: 0, cpuAvgPercent: 10, ramUsedGb: 4 };

const task = (id: number, extra: Partial<Task> = {}): Task => ({
  id,
  slug: `t${id}`,
  title: `t${id}`,
  track: "quick",
  pipeline: "quick",
  state: "queued",
  currentStep: 0,
  base: "",
  branch: "",
  worktree: "",
  dependsOn: [],
  files: [],
  priority: 0,
  night: false,
  ...extra,
});

const pick = (candidates: Candidate[], extra: Partial<Parameters<typeof pickNext>[1]> = {}) =>
  pickNext(candidates, {
    now: 1_000_000,
    running: [],
    all: new Map(candidates.map((c) => [c.task.id, c.task])),
    ...extra,
  })?.id;

describe("roomForAnother", () => {
  it("admits when under every cap", () => {
    expect(roomForAnother(idle, caps)).toEqual({ ok: true });
  });
  it.each([
    ["agents", { ...idle, runningAgents: 2 }],
    ["cpu", { ...idle, cpuAvgPercent: 75 }],
    ["ram", { ...idle, ramUsedGb: 12 }],
  ] as const)("blocks on %s", (reason, load) => {
    expect(roomForAnother(load, caps)).toEqual({ ok: false, reason });
  });
});

describe("filesOverlap", () => {
  it("matches the same file, and a folder against a file inside it", () => {
    expect(filesOverlap(["src/a.ts"], ["src/a.ts"])).toBe(true);
    expect(filesOverlap(["src"], ["src/a.ts"])).toBe(true);
    expect(filesOverlap(["src/a.ts"], ["src/"])).toBe(true);
  });
  it("does not match siblings or similar names", () => {
    expect(filesOverlap(["src/a.ts"], ["src/b.ts"])).toBe(false);
    expect(filesOverlap(["src"], ["src2/a.ts"])).toBe(false);
    expect(filesOverlap([], ["src"])).toBe(false);
  });
});

describe("pickNext", () => {
  it("orders by priority, then age, then id", () => {
    const c = [
      { task: task(1), queuedSince: 300 },
      { task: task(2, { priority: 5 }), queuedSince: 400 },
      { task: task(3), queuedSince: 100 },
      { task: task(4), queuedSince: 100 },
    ];
    expect(pick(c)).toBe(2);
    expect(pick(c.slice(2))).toBe(3);
    expect(pick([c[0] as Candidate, c[2] as Candidate])).toBe(3);
  });

  it("lets an old low-priority task overtake a new high-priority one (no starvation)", () => {
    const now = 10 * AGING_STEP_MS;
    const old = { task: task(1, { priority: 0 }), queuedSince: 0 };
    const fresh = { task: task(2, { priority: 5 }), queuedSince: now };
    expect(effectivePriority(old.task, old.queuedSince, now)).toBe(10);
    expect(pick([old, fresh], { now })).toBe(1);
    expect(pick([old, fresh], { now: AGING_STEP_MS })).toBe(2);
  });

  it("skips tasks whose dependencies are not done, without blocking the rest", () => {
    const dep = task(1, { state: "running" });
    const blocked = { task: task(2, { dependsOn: [1], priority: 9 }), queuedSince: 0 };
    const free = { task: task(3), queuedSince: 50 };
    const all = new Map([dep, blocked.task, free.task].map((t) => [t.id, t]));
    expect(pick([blocked, free], { all })).toBe(3);
    all.set(1, { ...dep, state: "done" });
    expect(pick([blocked, free], { all })).toBe(2);
  });

  it("skips a task that plans to touch files a running task touches", () => {
    const running = [task(1, { state: "running", files: ["src/auth"] })];
    const clash = { task: task(2, { files: ["src/auth/login.ts"], priority: 9 }), queuedSince: 0 };
    const other = { task: task(3, { files: ["docs/readme.md"] }), queuedSince: 10 };
    expect(pick([clash, other], { running })).toBe(3);
    expect(pick([clash], { running })).toBeUndefined();
    expect(pick([clash], { running: [] })).toBe(2);
  });

  it("honours an extra gate, such as the usage pacer", () => {
    const c = [
      { task: task(1), queuedSince: 0 },
      { task: task(2), queuedSince: 5 },
    ];
    expect(pick(c, { allow: (t) => t.id !== 1 })).toBe(2);
    expect(pick(c, { allow: () => false })).toBeUndefined();
  });
});
