/** What the dashboard can ask the daemon to do. Demo mode swaps in no-ops. */
export interface Actions {
  approve(target: string | number): Promise<void>;
  reject(target: string | number, feedback: string): Promise<void>;
  pause(target: string | number): Promise<void>;
  resume(target: string | number): Promise<void>;
  enqueue(title: string): Promise<void>;
  setMode(mode: "step" | "gated" | "night"): Promise<void>;
  setConfig(path: string, value: unknown): Promise<void>;
  undo(target: string | number): Promise<void>;
  /** Tells the live source which agent the detail screen shows, or null when none. */
  watchAgent(name: string | null): void;
}

const done = () => Promise.resolve();

export const noActions: Actions = {
  approve: done,
  reject: done,
  pause: done,
  resume: done,
  enqueue: done,
  setMode: done,
  setConfig: done,
  undo: done,
  watchAgent: () => undefined,
};
