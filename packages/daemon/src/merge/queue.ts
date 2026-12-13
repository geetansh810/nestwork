import { join } from "node:path";
import type { MergeItem, MergeState, NestworkEvent, Task } from "@nestwork/core";
import type { EventStore } from "@nestwork/store";
import type { DaemonContext } from "../context.js";
import { runGates } from "../pipeline/gates.js";
import { assessTask, describeSecrets } from "../safety/assess.js";

/** A base that moved under a landing is rebased onto once more before asking the person. */
const LAND_ATTEMPTS = 2;

const STATE_OF: Partial<Record<NestworkEvent["type"], MergeState>> = {
  "merge.started": "rebasing",
  "merge.checking": "checking",
  "merge.landed": "landed",
  "merge.blocked": "blocked",
};

const MERGE_EVENTS = ["merge.started", "merge.checking", "merge.landed", "merge.blocked"] as const;

/** Finished tasks whose branch was pushed, in the order they should land. */
function finished(store: EventStore): Task[] {
  const doneAt = new Map<number, number>();
  for (const event of store.events({ types: ["task.done"] })) {
    if (event.taskId !== undefined) doneAt.set(event.taskId, event.seq);
  }
  const ready = store
    .tasks("done")
    .filter((t) => store.steps(t.id).some((s) => s.role === "push" && s.status === "done"))
    .sort((a, b) => b.priority - a.priority || (doneAt.get(a.id) ?? 0) - (doneAt.get(b.id) ?? 0));

  // A task never lands ahead of one it depends on.
  const ordered: Task[] = [];
  const placed = new Set<number>();
  const byId = new Map(ready.map((t) => [t.id, t]));
  const place = (task: Task) => {
    if (placed.has(task.id)) return;
    placed.add(task.id);
    for (const id of task.dependsOn) {
      const dependency = byId.get(id);
      if (dependency) place(dependency);
    }
    ordered.push(task);
  };
  ready.forEach(place);
  return ordered;
}

function latestByTask(store: EventStore): Map<number, NestworkEvent> {
  const latest = new Map<number, NestworkEvent>();
  for (const event of store.events({ types: [...MERGE_EVENTS] })) {
    if (event.taskId !== undefined) latest.set(event.taskId, event);
  }
  return latest;
}

const item = (task: Task, state: MergeState, detail = ""): MergeItem => ({
  taskId: task.id,
  slug: task.slug,
  branch: task.branch,
  state,
  detail,
});

/** The queue as it stands: what is waiting, being landed or stuck. Landed tasks drop out. */
export function mergeItems(store: EventStore, running: boolean): MergeItem[] {
  const latest = latestByTask(store);
  return finished(store).flatMap((task) => {
    const event = latest.get(task.id);
    let state = (event && STATE_OF[event.type]) ?? "waiting";
    if (state === "landed") return [];
    // Left mid-way by a daemon that stopped.
    if (!running && state !== "blocked") state = "waiting";
    return [item(task, state, String(event?.data["reason"] ?? ""))];
  });
}

export class MergeQueue {
  private current: Promise<void> | undefined;

  constructor(private readonly ctx: DaemonContext) {}

  get running(): boolean {
    return this.current !== undefined;
  }

  /** Lands the queue, or one task from it. Returns what it will work on. */
  start(taskId?: number): MergeItem[] {
    const { store } = this.ctx;
    if (this.current) return mergeItems(store, true);
    const tasks = finished(store).filter((task) => {
      const landed = latestByTask(store).get(task.id)?.type === "merge.landed";
      return !landed && (taskId === undefined || task.id === taskId);
    });
    this.current = this.landAll(tasks, taskId)
      .catch((error) => this.ctx.log(`merge queue: ${String(error)}`))
      .finally(() => {
        this.current = undefined;
      });
    return tasks.map((task) => item(task, "waiting"));
  }

  async idle(): Promise<void> {
    await this.current;
  }

  private async landAll(tasks: Task[], taskId: number | undefined): Promise<void> {
    const stuck = new Set<number>();
    for (const task of tasks) {
      const blocker = task.dependsOn.find((id) => stuck.has(id));
      const reason = blocker
        ? `waits for task ${blocker}, which did not land`
        : await this.land(task, taskId !== undefined).catch((error) =>
            error instanceof Error ? (error.message.split("\n")[0] ?? "failed") : String(error),
          );
      if (!reason) continue;
      stuck.add(task.id);
      this.ctx.store.append({ type: "merge.blocked", taskId: task.id, data: { reason } });
    }
  }

  /** Rebases, checks and lands one task. Returns why it could not, or undefined on success. */
  private async land(task: Task, named: boolean): Promise<string | undefined> {
    const { store, git, repoRoot } = this.ctx;
    const info = git.getWorktree(task.slug);
    if (!info) return "its worktree is gone";

    for (let attempt = 1; ; attempt++) {
      store.append({ type: "merge.started", taskId: task.id, data: { branch: task.branch } });
      // Rules copied in for the agent must not ride along into the base.
      await git.restoreCopiedFiles(task.slug);
      const fresh = await git.refreshBase(task.slug);
      if (fresh.conflict) return "it conflicts with the latest base. Resolve it in its worktree.";
      if (fresh.stale) return "the remote cannot be reached";
      if ((await git.aheadCount(task.slug)) === 0) {
        store.append({ type: "merge.landed", taskId: task.id, data: { sha: fresh.baseSha } });
        return undefined;
      }

      const report = await assessTask(this.ctx, task);
      if (report.secrets.length) return describeSecrets(report);
      // A risky change lands only when a person names it.
      if (!named && (report.level === "high" || report.protected.length)) {
        return `high risk (${report.reasons.join("; ")}). Read it, then run: owl merge ${task.slug}`;
      }

      const config = this.ctx.config();
      if (config.modules.qualityGates) {
        store.append({ type: "merge.checking", taskId: task.id });
        const results = await runGates(config.gates, join(repoRoot, info.path), {});
        const failed = results.filter((r) => !r.passed);
        if (failed.length > 0) {
          return `checks failed after rebasing: ${failed.map((r) => r.gate).join(", ")}`;
        }
      }

      const landing = await git.landBranch(task.slug);
      if (landing.landed) {
        store.append({ type: "merge.landed", taskId: task.id, data: { sha: landing.sha } });
        return undefined;
      }
      if (!landing.moved || attempt >= LAND_ATTEMPTS) return landing.reason;
    }
  }
}
