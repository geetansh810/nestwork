import type { Task } from "@nestwork/core";

/** A task that has waited this long gains one point of priority, so nothing starves. */
export const AGING_STEP_MS = 10 * 60_000;

export type Blocked = "agents" | "cpu" | "ram";

export interface Load {
  runningAgents: number;
  cpuAvgPercent: number;
  ramUsedGb: number;
}

export interface Caps {
  maxCpu: number;
  maxRamGb: number;
  maxAgents: number;
}

/** Whether the machine has room for one more agent. Existing agents are never touched. */
export function roomForAnother(
  load: Load,
  caps: Caps,
): { ok: true } | { ok: false; reason: Blocked } {
  if (load.runningAgents >= caps.maxAgents) return { ok: false, reason: "agents" };
  if (load.cpuAvgPercent >= caps.maxCpu) return { ok: false, reason: "cpu" };
  if (load.ramUsedGb >= caps.maxRamGb) return { ok: false, reason: "ram" };
  return { ok: true };
}

const asDir = (path: string) => (path.endsWith("/") ? path : `${path}/`);

/** Two planned files clash when they are the same, or one is a folder holding the other. */
export function filesOverlap(a: readonly string[], b: readonly string[]): boolean {
  return a.some((x) =>
    b.some((y) => x === y || asDir(x).startsWith(asDir(y)) || asDir(y).startsWith(asDir(x))),
  );
}

export const effectivePriority = (task: Task, queuedSince: number, now: number): number =>
  task.priority + Math.floor(Math.max(0, now - queuedSince) / AGING_STEP_MS);

export interface Candidate {
  task: Task;
  queuedSince: number;
}

export interface PickContext {
  now: number;
  running: Task[];
  /** Every task by id, to see whether dependencies are done. */
  all: ReadonlyMap<number, Task>;
  /** Extra checks, such as the usage pacer or the night-shift window. */
  allow?: (task: Task) => boolean;
}

/**
 * The next task to start, or undefined. Order is priority (with aging), then
 * age, then id. A task that cannot start yet (unfinished dependency, file
 * overlap, a closed gate) is skipped, so it never blocks the ones behind it.
 */
export function pickNext(candidates: Candidate[], context: PickContext): Task | undefined {
  const runningFiles = context.running.flatMap((t) => t.files);
  const ordered = [...candidates].sort(
    (a, b) =>
      effectivePriority(b.task, b.queuedSince, context.now) -
        effectivePriority(a.task, a.queuedSince, context.now) ||
      a.queuedSince - b.queuedSince ||
      a.task.id - b.task.id,
  );
  return ordered.find(({ task }) => {
    if (task.dependsOn.some((id) => context.all.get(id)?.state !== "done")) return false;
    if (task.files.length > 0 && filesOverlap(task.files, runningFiles)) return false;
    return context.allow?.(task) ?? true;
  })?.task;
}
