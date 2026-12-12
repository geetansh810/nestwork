import type { EventStore } from "@nestwork/store";

export const ORPHAN_STOP_GRACE_MS = 10_000;
const POLL_MS = 100;

export interface RecoveryReport {
  runs: number;
  tasks: number;
}

export const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A `claude` child that outlived a killed daemon: ask it to stop so two copies never work in one worktree. */
async function stopOrphan(pid: number, graceMs: number): Promise<void> {
  if (!isAlive(pid)) return;
  process.kill(pid, "SIGINT");
  for (let waited = 0; waited < graceMs && isAlive(pid); waited += POLL_MS) await sleep(POLL_MS);
  if (isAlive(pid)) process.kill(pid, "SIGTERM");
}

/**
 * After a crash (kill -9, power loss) the store still says tasks are running.
 * Close their runs and put the tasks back in the queue; the scheduler resumes
 * each from its saved session id.
 */
export async function recover(
  store: EventStore,
  graceMs = ORPHAN_STOP_GRACE_MS,
): Promise<RecoveryReport> {
  const report: RecoveryReport = { runs: 0, tasks: 0 };

  for (const run of store.runs().filter((r) => r.endedAt === undefined)) {
    if (run.pid !== undefined) await stopOrphan(run.pid, graceMs);
    store.append({
      type: "run.exited",
      taskId: run.taskId,
      runId: run.id,
      data: { exit: -1, crashed: true, orphaned: true, sessionId: run.sessionId },
    });
    report.runs++;
  }

  for (const task of store.tasks("running")) {
    store.append({
      type: "task.state",
      taskId: task.id,
      data: { state: "queued", recovered: true },
    });
    report.tasks++;
  }
  return report;
}
