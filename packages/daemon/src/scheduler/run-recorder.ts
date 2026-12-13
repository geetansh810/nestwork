import { randomUUID } from "node:crypto";
import type { AdapterEvent, RunExit, RunHandle } from "@nestwork/adapter-claude";
import type { Run } from "@nestwork/core";
import type { EventStore } from "@nestwork/store";

const RUN_ID_LENGTH = 8;

export interface RunMeta {
  taskId: number;
  step: number;
  agent: string;
  role: string;
  model: string;
  source: Run["source"];
  port?: number;
  agentFileHash?: string;
  routedBecause?: string;
}

export interface RunOutcome {
  runId: string;
  exit: RunExit;
  /** Data of the final `run.result` event, if the run produced one, with the full `resultText`. */
  result: Record<string, unknown> | undefined;
}

export const newRunId = (): string => `r-${randomUUID().slice(0, RUN_ID_LENGTH)}`;

/**
 * Writes a run's life into the store: the run record, then each adapter event
 * under the run's id. Returns when the process has exited.
 */
export async function recordRun(
  store: EventStore,
  meta: RunMeta,
  handle: RunHandle,
  runId = newRunId(),
): Promise<RunOutcome> {
  const run: Run = {
    id: runId,
    taskId: meta.taskId,
    step: meta.step,
    agent: meta.agent,
    role: meta.role,
    source: meta.source,
    model: meta.model,
    startedAt: Date.now(),
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
    ...(handle.pid !== undefined && { pid: handle.pid }),
    ...(meta.port !== undefined && { port: meta.port }),
    ...(meta.agentFileHash !== undefined && { agentFileHash: meta.agentFileHash }),
    ...(meta.routedBecause !== undefined && { routedBecause: meta.routedBecause }),
  };
  store.append({ type: "run.started", taskId: meta.taskId, runId, data: { run } });

  let result: Record<string, unknown> | undefined;
  for await (const event of handle.events) {
    if (event.type === "run.result") {
      result = event.data;
      const stored = { ...event.data };
      delete stored["resultText"];
      store.append({ type: "run.result", data: stored, taskId: meta.taskId, runId });
      continue;
    }
    store.append({ ...toStoreEvent(event), taskId: meta.taskId, runId });
    // A denied call is worth its own row in the work log, and the morning summary lists them.
    if (event.type === "run.tool" && event.data["phase"] === "denied") {
      store.append({
        type: "run.denied",
        taskId: meta.taskId,
        runId,
        data: { name: event.data["name"], message: event.data["message"] },
      });
    }
  }
  return { runId, exit: await handle.done, result };
}

/**
 * The adapter's own `run.started` (the CLI's init line) is the session record,
 * not the run record. Its tool and capability lists are long and the same every
 * run, so only their sizes are kept.
 */
function toStoreEvent(event: AdapterEvent): AdapterEvent {
  if (event.type !== "run.started") return event;
  const { sessionId, model, permissionMode, apiKeySource, cliVersion, tools, capabilities } =
    event.data;
  return {
    type: "run.session",
    data: {
      sessionId,
      model,
      permissionMode,
      apiKeySource,
      cliVersion,
      toolCount: Array.isArray(tools) ? tools.length : 0,
      capabilityCount: Array.isArray(capabilities) ? capabilities.length : 0,
    },
  };
}
