import type { JournalEntry } from "@nestwork/core";
// The shape of what the dashboard draws. design/sample-state.json is an example of it, and the
// live adapter (live.ts) builds it from the daemon's `overview`.

import type { Command } from "./command.js";

export type VmState = "running" | "needsYou" | "paused" | "queued" | "done" | "failed";

export interface TaskVm {
  id: number;
  slug: string;
  /** The first line of what was asked; the slug stands in when there is none. */
  title?: string;
  track: string;
  step: number;
  stepName: string;
  /** Step numbers the track leaves out; drawn as `·`. */
  skipped: number[];
  who: string;
  state: VmState;
  note?: string;
  /** When it last did something: `21:42` today, `12 Dec` before that. */
  at?: string;
  /** The step after this one and who runs it, e.g. `8 code review by arch-1`. */
  next?: string;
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
  /** The run or task the entry belongs to, for replay and why. */
  ref?: { runId?: string; taskId?: number };
  /** The event type, e.g. `gate.failed`, for the entry panel. */
  event?: string;
  /** What the entry panel shows: what ran, what the agent saw, what it did. */
  detail?: { ran?: string; saw?: string; did?: string; meta?: string };
}

export interface LogQuery {
  /** Matches the text, agent or task id. */
  text?: string;
  kinds?: string[];
  agent?: string;
  limit: number;
}

export interface LogPage {
  rows: WorkLogVm[];
  /** How many rows match, before the limit. */
  total: number;
}

export interface CostVm {
  tasks: { name: string; models: string[]; tokens: number; tries: number; result: string }[];
  models: { name: string; tokens: number }[];
  agents: { name: string; tokens: number }[];
  totals: { tokens: number; tasks: number; merged: number };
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
  /** The step's file on disk, for `e` (edit) and `v` (view full). */
  file?: string;
}

export interface DiffLineVm {
  /** ` ` context, `+` added, `-` removed, `@` hunk header. */
  kind: " " | "+" | "-" | "@";
  oldNo?: number;
  newNo?: number;
  text: string;
}

export interface DiffFileVm {
  /** The short name, e.g. `ThemeToggle.tsx`. */
  name: string;
  path?: string;
  add: number;
  del: number;
  lines?: DiffLineVm[];
}

/** What the agent screen shows for the agent being watched. */
export interface DetailVm {
  agent: string;
  files: DiffFileVm[];
  totalAdd: number;
  totalDel: number;
  checks: { ok: boolean | null; text: string; note?: string }[];
  /** The latest output lines of its run, newest last. */
  output: { text: string; ok?: boolean }[];
  /** What this task's agents noted. */
  journal?: JournalEntry[];
  /** Why the router picked the model, e.g. `feature work`. */
  routedBecause?: string;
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
  /** What pressing 1 to 3 does for each suggestion. */
  suggestedCommands?: Command[];
  suggestedNote: string;
  lastRequest: string;
  owllyReply: string;
}

export interface ViewModel {
  /** `off` when no daemon answers; screens show "Daemon is off. Run owl up." */
  daemon: "on" | "off";
  /** Agent or skill files that will not load; Owlly looks worried while there are any. */
  problems: { file: string; error: string }[];
  /** `dir` is for display (home collapsed to ~); `root` is the real path, when known. */
  repo: { dir: string; root?: string; branch: string; base: string; mode: string; user: string };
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
  detail: DetailVm | null;
  /** The whole config, for the settings page. */
  config: Record<string, unknown>;
}
