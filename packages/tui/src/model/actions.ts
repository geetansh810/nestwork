import type { JournalEntry, ModulesReport, Transcript } from "@nestwork/core";
import type { CostVm, LogPage, LogQuery, WorkLogVm } from "./types.js";
/** What the dashboard can ask the daemon to do. Demo mode swaps in no-ops. */
export interface Actions {
  approve(target: string | number): Promise<void>;
  reject(target: string | number, feedback: string): Promise<void>;
  pause(target: string | number): Promise<void>;
  resume(target: string | number): Promise<void>;
  /** Queues a task. The answer says what the pipeline will do with it, for Owlly's reply. */
  enqueue(title: string): Promise<EnqueueReply | undefined>;
  setMode(mode: "step" | "gated" | "night"): Promise<void>;
  setConfig(path: string, value: unknown): Promise<void>;
  undo(target: string | number): Promise<void>;
  loadLog(query: LogQuery): Promise<LogPage>;
  loadCost(days: number): Promise<CostVm>;
  loadModules(): Promise<ModulesReport | undefined>;
  loadJournal(): Promise<JournalEntry[]>;
  verifyNote(id: number): Promise<void>;
  removeNote(id: number): Promise<void>;
  exportJournal(): Promise<string>;
  loadTranscript(
    kind: "replay" | "why",
    ref: { runId?: string; taskId?: number },
  ): Promise<Transcript | undefined>;
  /** Writes rows to a CSV file and says where. */
  exportCsv(name: string, header: string[], rows: string[][]): Promise<string>;
  /** Tells the live source which agent the detail screen shows, or null when none. */
  watchAgent(name: string | null): void;
}

export interface EnqueueReply {
  slug: string;
  track: string;
  /** The steps that wait for a person, e.g. `step 4 plan`. */
  stops: string[];
}

const done = () => Promise.resolve();
export type { WorkLogVm };

export const noActions: Actions = {
  approve: done,
  reject: done,
  pause: done,
  resume: done,
  enqueue: () => Promise.resolve(undefined),
  setMode: done,
  setConfig: done,
  undo: done,
  loadLog: () => Promise.resolve({ rows: [], total: 0 }),
  loadCost: () =>
    Promise.resolve({
      tasks: [],
      models: [],
      agents: [],
      totals: { tokens: 0, tasks: 0, merged: 0 },
    }),
  loadModules: () => Promise.resolve(undefined),
  loadTranscript: () => Promise.resolve(undefined),
  loadJournal: () => Promise.resolve([]),
  verifyNote: done,
  removeNote: done,
  exportJournal: () => Promise.resolve("LEARNINGS.md"),
  exportCsv: (name) => Promise.resolve(name),
  watchAgent: () => undefined,
};
