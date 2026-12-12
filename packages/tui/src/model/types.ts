// The shape of what the dashboard draws. design/sample-state.json is an example of it, and the
// live adapter (live.ts) builds it from the daemon's `overview`.

export type VmState = "running" | "needsYou" | "paused" | "queued" | "done" | "failed";

export interface TaskVm {
  id: number;
  slug: string;
  track: string;
  step: number;
  stepName: string;
  /** Step numbers the track leaves out; drawn as `·`. */
  skipped: number[];
  who: string;
  state: VmState;
  note?: string;
}

export interface AgentVm {
  name: string;
  role: string;
  model: string;
  task: number;
  text: string;
  state: VmState;
  tokens: number;
  minutes: number | null;
  source: string;
  worktree?: string;
  branch?: string;
  port?: number;
  db?: string;
  routedBecause?: string;
  attempt?: number;
  journalIn?: number;
}

export interface NeedsYouVm {
  agent: string;
  kind: string;
  task: number;
  label: string;
  detail: string;
}

export interface WorkLogVm {
  time: string;
  agent: string;
  task: string | null;
  step: number;
  kind: "test" | "gate" | "route" | "git";
  ok?: boolean;
  waiting?: boolean;
  paused?: boolean;
  text: string;
  tokens: string | null;
}

export interface ApprovalVm {
  kind: string;
  task: number;
  slug: string;
  agent: string;
  step: number;
  track: string;
  mode: string;
  model: string;
  tokens: number;
  minutes: number;
  files: number;
  modules: number;
  waiting: string;
  plan: string[];
  onApproval: string[];
  feedbackDraft: string;
}

export interface DiffVm {
  agent: string;
  file: string;
  add: number;
  del: number;
  fileIndex: number;
  fileCount: number;
  totalAdd: number;
  totalDel: number;
  files: { name: string; add: number; del: number }[];
  checks: { ok: boolean | null; text: string; note?: string }[];
}

export interface StartPageVm {
  greeting: string;
  sinceYouLeft: { at: string; done: number; failed: number; needYou: number };
  status: string;
  branchesReady: number;
  newFindings: number;
  waitingOnYou: { text: string; agent: string }[];
  since: { ok: boolean; text: string; note: string }[];
  suggested: string[];
  suggestedNote: string;
  lastRequest: string;
  owllyReply: string;
}

export interface ViewModel {
  /** `off` when no daemon answers; screens show "Daemon is off. Run owl up." */
  daemon: "on" | "off";
  repo: { dir: string; branch: string; base: string; mode: string; user: string };
  counts: { running: number; needsYou: number; paused: number; queued: number; doneToday: number };
  /** `total` is the machine's RAM, so the cap marker sits where the cap falls on the bar. */
  resources: {
    cpu: { value: number; cap: number };
    ramGb: { value: number; cap: number; total?: number };
  };
  /** `percent` is null until claude has reported plan utilisation. */
  usage: { percent: number | null; estimate: boolean; pacing: string; pauseAt: number };
  /** Savings need model routing (phase 2); until then they are null and the meter says so. */
  tokensToday: { total: number; savedVsAllOpusPercent: number | null; savedTokens: number | null };
  tasks: TaskVm[];
  agents: AgentVm[];
  needsYou: NeedsYouVm[];
  approvals: ApprovalVm[];
  /** Latest output lines per agent, newest last. */
  output: Record<string, { text: string; ok?: boolean }[]>;
  queue: { title: string; waitsFor: string }[];
  queueMore: number;
  mergeQueue: { branch: string; status: string }[];
  workLog: WorkLogVm[];
  workLogTotals: { eventsToday: number; tasks: number; agents: number; matching: number };
  startPage: StartPageVm;
  detailDiff: DiffVm | null;
}
