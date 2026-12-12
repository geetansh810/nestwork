import { join } from "node:path";
import { ClaudeRunner, type RunHandle } from "@nestwork/adapter-claude";
import type { Task } from "@nestwork/core";
import type { DaemonContext } from "../context.js";
import { logsDir } from "../paths.js";
import type { Executor } from "./executor.js";
import { newRunId, recordRun } from "./run-recorder.js";

export const DEFAULT_MODEL = "sonnet";
const DEFAULT_TOOLS = ["Read", "Edit", "Write", "Glob", "Grep"];

/**
 * One run per task: the title is the prompt. It is the simplest executor that
 * still uses a worktree, a port and a saved session; the pipeline engine
 * replaces it with real steps.
 */
export class DirectExecutor implements Executor {
  private readonly active = new Map<number, RunHandle>();
  private stopping = false;

  async execute(task: Task, context: DaemonContext): Promise<void> {
    const { store, git, ports, repoRoot } = context;
    const config = context.config();

    const allocation = await ports.allocate(task.slug);
    try {
      let worktree = git.getWorktree(task.slug);
      if (!worktree) {
        if (config.git.fetchBeforeTask) await git.fetchBase();
        worktree = await git.createWorktree({ slug: task.slug, track: task.track });
      }
      store.append({
        type: "task.started",
        taskId: task.id,
        data: {
          worktree: worktree.path,
          branch: worktree.branch,
          base: `${worktree.baseRef} @ ${worktree.baseSha.slice(0, 7)}`,
        },
      });

      const resumeSessionId = store
        .runs(task.id)
        .map((r) => r.sessionId)
        .filter((id): id is string => id !== undefined)
        .at(-1);
      const runId = newRunId();
      const handle = new ClaudeRunner({
        binary: config.claude.binary,
        extraArgs: config.claude.extraArgs,
        onUnknown: (reason) => context.log(`${task.slug}: skipped ${reason}`),
      }).start({
        cwd: join(repoRoot, worktree.path),
        prompt: task.title,
        model: DEFAULT_MODEL,
        allowedTools: DEFAULT_TOOLS,
        permissionMode: "acceptEdits",
        permissionPrompts: "none",
        settingSources: "project",
        env: allocation.env,
        logDir: logsDir(repoRoot),
        runId,
        ...(resumeSessionId && { resumeSessionId }),
      });
      this.active.set(task.id, handle);

      const outcome = await recordRun(
        store,
        {
          taskId: task.id,
          step: 0,
          agent: `agent-${task.id}`,
          role: "dev",
          model: DEFAULT_MODEL,
          source: "built-in",
          port: allocation.port,
        },
        handle,
        runId,
      );
      this.active.delete(task.id);

      if (this.stopping) {
        store.append({
          type: "task.state",
          taskId: task.id,
          data: { state: "queued", reason: "daemon stopping" },
        });
      } else if (store.task(task.id)?.state === "paused") {
        // Paused by a person: the session is saved, and resume continues it.
      } else if (outcome.exit.crashed || outcome.result?.["isError"] === true) {
        store.append({
          type: "task.failed",
          taskId: task.id,
          data: { reason: failureReason(outcome) },
        });
      } else {
        store.append({ type: "task.done", taskId: task.id });
      }
    } finally {
      this.active.delete(task.id);
      ports.release(task.slug);
    }
  }

  async pause(taskId: number): Promise<void> {
    await this.active.get(taskId)?.pause();
  }

  async stopAll(): Promise<void> {
    this.stopping = true;
    await Promise.all([...this.active.values()].map((handle) => handle.pause()));
  }
}

function failureReason(outcome: {
  exit: { crashed: boolean; exit: number | null };
  result?: Record<string, unknown> | undefined;
}): string {
  if (outcome.result?.["usageLimit"] === true) return "usage limit";
  if (outcome.exit.crashed)
    return `process ended without a result (exit ${outcome.exit.exit ?? "signal"})`;
  return String(outcome.result?.["terminalReason"] ?? "run reported an error");
}
