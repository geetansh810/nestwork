import { z } from "zod";
import { EVENT_TYPES } from "./events.js";

export const TRACKS = ["feature", "bugfix", "hotfix", "quick"] as const;
export const TASK_STATES = ["queued", "running", "needs_you", "paused", "done", "failed"] as const;
export const STEP_STATUSES = ["not_started", "in_progress", "done", "blocked", "skipped"] as const;
export const APPROVAL_KINDS = [
  "approach",
  "plan",
  "manual_check",
  "push",
  "merge",
  "escalation",
] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];
export const APPROVAL_DECISIONS = ["approved", "rejected"] as const;
export const RUN_SOURCES = ["repo", "user", "team", "built-in"] as const;

/** Where a task came from when a person did not type it. Its text is not to be trusted. */
export const TaskSourceSchema = z.object({
  kind: z.literal("github"),
  number: z.number().int().positive(),
  url: z.string().min(1),
  author: z.string(),
  body: z.string(),
});
export type TaskSource = z.infer<typeof TaskSourceSchema>;

export const TaskSchema = z.object({
  id: z.number().int().positive(),
  slug: z.string().min(1),
  title: z.string().min(1),
  track: z.enum(TRACKS),
  pipeline: z.string().min(1),
  state: z.enum(TASK_STATES),
  currentStep: z.number().int().min(0),
  base: z.string(),
  branch: z.string(),
  worktree: z.string(),
  dependsOn: z.array(z.number().int().positive()).default([]),
  files: z.array(z.string()).default([]),
  priority: z.number().int().default(0),
  night: z.boolean().default(false),
  /** A model the person set for the whole task; the router leaves it alone. */
  model: z.string().optional(),
  source: TaskSourceSchema.optional(),
  /** The golden task this run measures. Nobody is asked and nothing is pushed. */
  golden: z.string().optional(),
});
export type Task = z.infer<typeof TaskSchema>;

export const StepSchema = z.object({
  taskId: z.number().int().positive(),
  n: z.number().int().min(0).max(16),
  name: z.string().min(1),
  status: z.enum(STEP_STATUSES),
  role: z.string(),
  model: z.string(),
  artifact: z.string().optional(),
  attempts: z.number().int().min(0).default(0),
});
export type Step = z.infer<typeof StepSchema>;

export const RunSchema = z.object({
  id: z.string().min(1),
  taskId: z.number().int().positive(),
  step: z.number().int().min(0),
  agent: z.string(),
  role: z.string(),
  source: z.enum(RUN_SOURCES),
  model: z.string(),
  sessionId: z.string().optional(),
  pid: z.number().int().optional(),
  port: z.number().int().optional(),
  startedAt: z.number(),
  endedAt: z.number().optional(),
  exit: z.number().int().optional(),
  tokensIn: z.number().int().min(0).default(0),
  tokensOut: z.number().int().min(0).default(0),
  costUsd: z.number().min(0).default(0),
  agentFileHash: z.string().optional(),
  /** Why the router picked this model, e.g. `escalated after 2 failed tries`. */
  routedBecause: z.string().optional(),
});
export type Run = z.infer<typeof RunSchema>;

export const JOURNAL_KINDS = ["output", "finding", "failure", "decision"] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

/**
 * A linked file as it was when the entry was written: the version the agent saw, and the one on
 * the base then. An entry is stale once the base holds neither. Empty string: no such file.
 */
export const JournalFileSchema = z.object({
  path: z.string().min(1),
  seen: z.string(),
  base: z.string(),
});
export type JournalFile = z.infer<typeof JournalFileSchema>;

export const JournalEntrySchema = z.object({
  id: z.number().int().positive(),
  kind: z.enum(JOURNAL_KINDS),
  text: z.string().min(1),
  files: z.array(JournalFileSchema).default([]),
  /** The base commit when the entry was written. */
  commit: z.string(),
  agent: z.string(),
  taskId: z.number().int().positive().optional(),
  createdAt: z.number(),
  verified: z.boolean().default(false),
  /** What backs a verified entry, e.g. `checks passed` or `approved by you`. */
  proof: z.string().optional(),
  stale: z.boolean().default(false),
  /** Later runs that were given this entry. */
  uses: z.number().int().min(0).default(0),
});
export type JournalEntry = z.infer<typeof JournalEntrySchema>;

export const EventSchema = z.object({
  seq: z.number().int().positive(),
  at: z.number(),
  type: z.enum(EVENT_TYPES),
  taskId: z.number().int().positive().optional(),
  runId: z.string().optional(),
  data: z.record(z.string(), z.unknown()).default({}),
});
export type NestworkEvent = z.infer<typeof EventSchema>;

export const ApprovalSchema = z.object({
  id: z.number().int().positive(),
  taskId: z.number().int().positive(),
  step: z.number().int().min(0),
  kind: z.enum(APPROVAL_KINDS),
  summary: z.string(),
  requestedAt: z.number(),
  decidedAt: z.number().optional(),
  decision: z.enum(APPROVAL_DECISIONS).optional(),
  by: z.string().optional(),
  feedback: z.string().optional(),
});
export type Approval = z.infer<typeof ApprovalSchema>;
