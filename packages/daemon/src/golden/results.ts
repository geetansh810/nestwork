import type { Task } from "@nestwork/core";
import type { EventStore } from "@nestwork/store";
import type { DaemonContext } from "../context.js";
import { runCommand } from "../pipeline/gates.js";
import { addHiddenFiles, goldenNames, loadGolden } from "./files.js";

export interface GoldenResult {
  name: string;
  taskId: number;
  passed: boolean;
  /** Why it failed: the run stopped, or a check did. */
  reason?: string;
  tokens: number;
  /** The agent file each role ran with, to tell which change made the difference. */
  agents: Record<string, string>;
  at: number;
}

/** Runs the expected checks against a finished golden task, records the outcome and tidies up. */
export async function finishGolden(task: Task, ctx: DaemonContext): Promise<void> {
  const { store, git, repoRoot } = ctx;
  const current = store.task(task.id);
  if (!task.golden || (current?.state !== "done" && current?.state !== "failed")) return;
  const runs = store.runs(task.id);
  let reason: string | undefined;
  if (current.state === "failed") {
    const failed = store.events({ taskId: task.id, types: ["task.failed"] }).at(-1);
    reason = String(failed?.data["reason"] ?? "the run failed");
  } else {
    try {
      const golden = loadGolden(repoRoot, task.golden);
      const worktree = git.getWorktree(task.slug);
      if (!worktree) throw new Error("its worktree is gone");
      const cwd = `${repoRoot}/${worktree.path}`;
      addHiddenFiles(repoRoot, golden.name, cwd);
      for (const command of golden.expect) {
        const { exitCode } = await runCommand(command, cwd, {});
        if (exitCode !== 0) {
          reason = `\`${command}\` failed (exit ${exitCode})`;
          break;
        }
      }
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
  }
  await git.removeWorktree(task.slug);
  await git.deleteBranch(task.slug, task.track);
  // Last, so a recorded result means the run is over and tidied.
  store.append({
    type: "golden.result",
    taskId: task.id,
    data: {
      name: task.golden,
      passed: reason === undefined,
      ...(reason && { reason }),
      tokens: runs.reduce((n, r) => n + r.tokensIn + r.tokensOut, 0),
      agents: Object.fromEntries(runs.map((r) => [r.role, r.agentFileHash ?? ""])),
    },
  });
}

export interface GoldenSummary {
  name: string;
  last?: GoldenResult;
  previous?: GoldenResult;
  running: boolean;
}

export function goldenSummaries(store: EventStore, repoRoot: string): GoldenSummary[] {
  const results = store.events({ types: ["golden.result"] }).map((e) => ({
    ...(e.data as unknown as Omit<GoldenResult, "taskId" | "at">),
    taskId: e.taskId ?? 0,
    at: e.at,
  }));
  return goldenNames(repoRoot).map((name) => {
    const own = results.filter((r) => r.name === name);
    const last = own.at(-1);
    const previous = own.at(-2);
    return {
      name,
      ...(last && { last }),
      ...(previous && { previous }),
      running: store
        .tasks()
        .some((t) => t.golden === name && !["done", "failed"].includes(t.state)),
    };
  });
}
