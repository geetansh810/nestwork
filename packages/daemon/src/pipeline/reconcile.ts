import type { DaemonContext, DaemonService, ServiceFactory } from "../context.js";
import { loadPipeline } from "./load.js";
import { readStateSteps } from "./state-file.js";

/**
 * A step counts as done when its file is written and STATE.md updated. If the
 * daemon died between that and the `step.done` event, STATE.md is ahead of the
 * store: bring the store up to it. Returns how many steps were repaired.
 */
export function reconcileFromStateFiles(context: DaemonContext): number {
  const { store, repoRoot } = context;
  let repaired = 0;
  for (const task of store.tasks()) {
    if (task.state === "done" || task.state === "failed") continue;
    const fromFile = readStateSteps(repoRoot, task);
    if (fromFile.size === 0) continue;
    let pipeline;
    try {
      pipeline = loadPipeline(repoRoot, task.pipeline);
    } catch {
      continue;
    }
    const known = new Map(store.steps(task.id).map((s) => [s.n, s]));
    for (const def of pipeline.steps) {
      if (fromFile.get(def.n) !== "done" || known.get(def.n)?.status === "done") continue;
      if (!known.has(def.n)) {
        store.append({
          type: "step.started",
          taskId: task.id,
          data: {
            step: {
              n: def.n,
              name: def.name,
              role: def.role ?? def.kind,
              model: def.model ?? "none",
              attempts: 0,
            },
          },
        });
      }
      store.append({ type: "step.done", taskId: task.id, data: { n: def.n, reconciled: true } });
      repaired++;
    }
  }
  return repaired;
}

class PipelineService implements DaemonService {
  readonly name = "pipeline";

  start(context: DaemonContext): void {
    const repaired = reconcileFromStateFiles(context);
    if (repaired > 0) context.log(`pipeline: repaired ${repaired} step(s) from STATE.md`);
  }

  stop(): Promise<void> {
    return Promise.resolve();
  }
}

export function pipelineService(): ServiceFactory {
  return () => new PipelineService();
}
