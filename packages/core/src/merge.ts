export type MergeState = "waiting" | "rebasing" | "checking" | "landed" | "blocked";

export interface MergeItem {
  taskId: number;
  slug: string;
  branch: string;
  state: MergeState;
  /** Why it is blocked, or what it landed as. */
  detail: string;
}

export interface MergeStatus {
  running: boolean;
  items: MergeItem[];
}
