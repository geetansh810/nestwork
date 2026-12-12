import type { EventType } from "@nestwork/core";

/** What the adapter hands the daemon; the daemon adds task and run ids when it appends. */
export interface AdapterEvent {
  type: EventType;
  data: Record<string, unknown>;
}

export interface RunExit {
  /** Process exit code, or null when a signal ended it. */
  exit: number | null;
  signal: NodeJS.Signals | null;
  sessionId: string | undefined;
  sawResult: boolean;
  /** Ended without a `result` line, or with half a line on stdout. */
  crashed: boolean;
}
