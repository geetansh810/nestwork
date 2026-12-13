import type { Approval, Task } from "@nestwork/core";
import type { DaemonContext } from "../context.js";
import { addEntry, verifyEntry, type JournalRepo } from "./journal.js";

export const journalRepo = (ctx: DaemonContext): JournalRepo => ({
  store: ctx.store,
  repoRoot: ctx.repoRoot,
  base: ctx.config().base,
});

/** A passing check or a person's approval backs what the task's agents noted. */
export async function verifyTaskEntries(
  ctx: DaemonContext,
  task: Task,
  proof: string,
  worktree: string,
): Promise<void> {
  const repo = journalRepo(ctx);
  for (const entry of ctx.store.journal()) {
    if (entry.taskId !== task.id || entry.verified) continue;
    await verifyEntry(repo, entry.id, proof, worktree);
  }
}

/** Gates that failed and now pass are a failure someone solved. */
export async function recordFixedGates(
  ctx: DaemonContext,
  task: Task,
  worktree: string,
  files: readonly string[],
): Promise<void> {
  const failed = new Map<string, string>();
  for (const event of ctx.store.events({ taskId: task.id, types: ["gate.failed"] })) {
    failed.set(String(event.data["gate"]), firstErrorLine(String(event.data["output"] ?? "")));
  }
  for (const [gate, line] of failed) {
    await addEntry(
      journalRepo(ctx),
      {
        kind: "failure",
        text: `The ${gate} check failed on "${title(task)}"${line ? `: ${line}` : ""}. It passed after another build.`,
        files,
        agent: "checks",
        taskId: task.id,
        verified: true,
        proof: "checks passed",
      },
      worktree,
    );
  }
}

/** What a person said when turning something down is a decision later steps must keep. */
export async function recordFeedback(
  ctx: DaemonContext,
  task: Task,
  approval: Approval,
): Promise<void> {
  if (!approval.feedback?.trim()) return;
  await addEntry(journalRepo(ctx), {
    kind: "decision",
    text: `On "${title(task)}": ${approval.feedback}`,
    agent: "you",
    taskId: task.id,
    verified: true,
    proof: "your feedback",
  });
}

const title = (task: Task) => (task.title.split("\n")[0] ?? task.slug).slice(0, 80);

function firstErrorLine(output: string): string {
  const lines = output
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return (lines.find((l) => /error|fail|expected|assert/i.test(l)) ?? lines[0] ?? "").slice(0, 160);
}
