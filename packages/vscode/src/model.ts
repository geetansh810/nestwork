import type { Approval, Task } from "@nestwork/core";
import type { Snapshot } from "./daemon.js";

/** What a row allows; the menus in package.json match on it. */
export type RowKind = "approval" | "active" | "paused" | "other";

export interface Row {
  taskId: number;
  label: string;
  description: string;
  kind: RowKind;
  approval?: Approval;
  worktree: string;
}

export interface Group {
  label: string;
  open: boolean;
  rows: Row[];
}

const GROUPS: { state: Task["state"]; label: string; open: boolean }[] = [
  { state: "needs_you", label: "Needs you", open: true },
  { state: "running", label: "Running", open: true },
  { state: "queued", label: "Queued", open: true },
  { state: "paused", label: "Paused", open: true },
  { state: "failed", label: "Failed", open: false },
  { state: "done", label: "Done", open: false },
];

function rowOf(task: Task, approval: Approval | undefined): Row {
  const kind: RowKind = approval
    ? "approval"
    : task.state === "running" || task.state === "queued"
      ? "active"
      : task.state === "paused"
        ? "paused"
        : "other";
  return {
    taskId: task.id,
    label: task.title.split("\n")[0] ?? task.slug,
    description: approval ? `#${task.id} · approve the ${approval.kind}` : `#${task.id}`,
    kind,
    ...(approval && { approval }),
    worktree: task.worktree,
  };
}

export function groups(data: Snapshot): Group[] {
  return GROUPS.flatMap(({ state, label, open }) => {
    const rows = data.tasks
      .filter((t) => t.state === state)
      .map((t) =>
        rowOf(
          t,
          data.approvals.find((a) => a.taskId === t.id),
        ),
      );
    return rows.length ? [{ label: `${label} (${rows.length})`, open, rows }] : [];
  });
}

export function statusText(data: Snapshot): string {
  const count = (state: Task["state"]) => data.tasks.filter((t) => t.state === state).length;
  return `$(hubot) ${count("running")} running · ${count("needs_you")} need you · ${data.mode}`;
}

export function describeRow(row: Row): string {
  return row.approval
    ? `# ${row.label}\n\nWaiting for you to approve the ${row.approval.kind}.\n\n${row.approval.summary}\n`
    : `# ${row.label}\n\nTask ${row.taskId}${row.worktree ? `, in ${row.worktree}` : ""}.\n`;
}
