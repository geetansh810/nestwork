import type Database from "better-sqlite3";
import type { Approval, JournalEntry, NestworkEvent, Run, Step, Task } from "@nestwork/core";

type Data = Record<string, unknown>;

function read<T>(db: Database.Database, sql: string, ...params: unknown[]): T | undefined {
  const row = db.prepare(sql).get(...params) as { doc: string } | undefined;
  return row ? (JSON.parse(row.doc) as T) : undefined;
}

function putTask(db: Database.Database, task: Task): void {
  db.prepare(
    "INSERT INTO tasks (id, state, doc) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, doc = excluded.doc",
  ).run(task.id, task.state, JSON.stringify(task));
}

function putStep(db: Database.Database, step: Step): void {
  db.prepare(
    "INSERT INTO steps (task_id, n, doc) VALUES (?, ?, ?) ON CONFLICT(task_id, n) DO UPDATE SET doc = excluded.doc",
  ).run(step.taskId, step.n, JSON.stringify(step));
}

function putRun(db: Database.Database, run: Run): void {
  db.prepare(
    "INSERT INTO runs (id, task_id, doc) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET doc = excluded.doc",
  ).run(run.id, run.taskId, JSON.stringify(run));
}

function putApproval(db: Database.Database, approval: Approval): void {
  db.prepare(
    "INSERT INTO approvals (id, task_id, pending, doc) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET pending = excluded.pending, doc = excluded.doc",
  ).run(approval.id, approval.taskId, approval.decision ? 0 : 1, JSON.stringify(approval));
}

function putEntry(db: Database.Database, entry: JournalEntry): void {
  db.prepare(
    "INSERT INTO journal (id, doc) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET doc = excluded.doc",
  ).run(entry.id, JSON.stringify(entry));
}

function updateEntry(
  db: Database.Database,
  id: unknown,
  patch: (entry: JournalEntry) => Partial<JournalEntry>,
): void {
  const entry = read<JournalEntry>(db, "SELECT doc FROM journal WHERE id = ?", id);
  if (entry) putEntry(db, { ...entry, ...patch(entry) });
}

function updateTask(db: Database.Database, id: number | undefined, patch: Partial<Task>): void {
  if (id === undefined) return;
  const task = read<Task>(db, "SELECT doc FROM tasks WHERE id = ?", id);
  if (task) putTask(db, { ...task, ...patch });
}

function updateStep(db: Database.Database, taskId: number, n: number, patch: Partial<Step>): void {
  const step = read<Step>(db, "SELECT doc FROM steps WHERE task_id = ? AND n = ?", taskId, n);
  if (step) putStep(db, { ...step, ...patch });
}

function updateRun(db: Database.Database, id: string | undefined, patch: Partial<Run>): void {
  if (id === undefined) return;
  const run = read<Run>(db, "SELECT doc FROM runs WHERE id = ?", id);
  if (run) putRun(db, { ...run, ...patch });
}

/**
 * Applies one event to the projections. Events with no projection effect, and
 * events that refer to records we have never seen, are skipped rather than
 * fatal: the log is the truth and must always replay.
 */
export function applyEvent(db: Database.Database, event: NestworkEvent): void {
  const data: Data = event.data;
  const { taskId } = event;

  switch (event.type) {
    case "task.queued":
      putTask(db, data["task"] as Task);
      return;
    case "task.started":
      updateTask(db, taskId, { state: "running", ...pick(data, ["worktree", "branch", "base"]) });
      return;
    case "task.state":
      updateTask(db, taskId, pick(data, ["state", "currentStep", "night", "priority"]));
      return;
    case "task.done":
      updateTask(db, taskId, { state: "done" });
      return;
    case "task.failed":
      updateTask(db, taskId, { state: "failed" });
      return;
    case "step.started":
      if (taskId === undefined) return;
      putStep(db, {
        attempts: 0,
        ...(data["step"] as Omit<Step, "taskId" | "status" | "attempts">),
        taskId,
        status: "in_progress",
      } as Step);
      updateTask(db, taskId, { currentStep: (data["step"] as Step).n });
      return;
    case "step.done":
      if (taskId !== undefined) {
        updateStep(db, taskId, data["n"] as number, {
          status: "done",
          ...pick(data, ["artifact"]),
        });
      }
      return;
    case "step.blocked":
      if (taskId !== undefined) updateStep(db, taskId, data["n"] as number, { status: "blocked" });
      return;
    case "step.reset":
      if (taskId !== undefined)
        updateStep(db, taskId, data["n"] as number, { status: "not_started" });
      return;
    case "run.started":
      putRun(db, data["run"] as Run);
      return;
    case "run.session":
      updateRun(db, event.runId, pick(data, ["sessionId", "model"]));
      return;
    case "run.result":
      updateRun(db, event.runId, pick(data, ["sessionId", "tokensIn", "tokensOut", "costUsd"]));
      return;
    case "run.exited":
      updateRun(db, event.runId, { endedAt: event.at, ...pick(data, ["exit"]) });
      return;
    case "approval.requested":
      if (taskId === undefined) return;
      putApproval(db, {
        ...(data["approval"] as Omit<Approval, "taskId" | "requestedAt">),
        taskId,
        requestedAt: event.at,
      });
      updateTask(db, taskId, { state: "needs_you" });
      return;
    case "approval.given": {
      const id = data["id"] as number;
      const approval = read<Approval>(db, "SELECT doc FROM approvals WHERE id = ?", id);
      if (approval) {
        putApproval(db, {
          ...approval,
          decidedAt: event.at,
          ...pick(data, ["decision", "by", "feedback"]),
        });
      }
      return;
    }
    case "journal.added":
      putEntry(db, data["entry"] as JournalEntry);
      return;
    case "journal.verified":
      // Verifying re-reads the linked files, so it also clears staleness.
      updateEntry(db, data["id"], () => ({
        verified: true,
        stale: false,
        ...pick(data, ["proof", "files"]),
      }));
      return;
    case "journal.stale":
      updateEntry(db, data["id"], () => ({ stale: true }));
      return;
    case "journal.used":
      for (const id of (data["ids"] as number[] | undefined) ?? []) {
        updateEntry(db, id, (entry) => ({ uses: entry.uses + 1 }));
      }
      return;
    case "journal.removed":
      db.prepare("DELETE FROM journal WHERE id = ?").run(data["id"]);
      return;
    default:
      return;
  }
}

function pick(data: Data, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) if (data[key] !== undefined) out[key] = data[key];
  return out;
}
