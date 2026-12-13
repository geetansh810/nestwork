// One place for event type names, so a typo is a compile error.
export const EVENT_TYPES = [
  "task.queued",
  "task.started",
  "task.state",
  "task.mode",
  "task.done",
  "task.failed",
  "step.started",
  "step.done",
  "step.blocked",
  "step.reset",
  "step.verdict",
  "lean.checked",
  "context.built",
  "safety.checked",
  "run.started",
  "run.session",
  "run.tool",
  "run.message",
  "run.usage",
  "run.denied",
  "run.retry",
  "run.result",
  "run.exited",
  "gate.passed",
  "gate.failed",
  "golden.result",
  "approval.requested",
  "approval.given",
  "pacer.paused",
  "pacer.probe",
  "pacer.resumed",
  "git.fetched",
  "git.drift",
  "git.checkpoint",
  "merge.started",
  "merge.checking",
  "merge.landed",
  "merge.blocked",
  "mode.changed",
  "config.changed",
  "library.changed",
  "journal.added",
  "journal.verified",
  "journal.stale",
  "journal.used",
  "journal.removed",
  "daemon.started",
  "daemon.stopped",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

// Work log "kind" column, mapped from the event type (plan section 5).
export type LogKind = "test" | "gate" | "route" | "git" | "run" | "task";

export function logKind(type: EventType): LogKind {
  if (type.startsWith("gate.") || type.startsWith("safety.")) return "gate";
  if (type.startsWith("git.") || type.startsWith("merge.")) return "git";
  if (type.startsWith("run.")) return "run";
  if (type === "mode.changed" || type.startsWith("pacer.")) return "route";
  return "task";
}
