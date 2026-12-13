import { join } from "node:path";
import type { NestworkEvent } from "@nestwork/core";
import type { DaemonContext, ServiceFactory } from "../context.js";
import { recordFeedback, verifyTaskEntries } from "./capture.js";

/** The kinds of approval that mean a person looked at the task's work and accepted it. */
const BACKING = new Set(["plan", "manual_check", "push", "merge"]);

/** Turns a person's answers into journal entries and verifications. */
export function journalService(): ServiceFactory {
  return () => {
    let queue = Promise.resolve();
    let off = () => {};
    const answer = async (ctx: DaemonContext, event: NestworkEvent) => {
      if (!ctx.config().journal.enabled || event.taskId === undefined) return;
      const task = ctx.store.task(event.taskId);
      const approval = ctx.store
        .approvals({ taskId: event.taskId })
        .find((a) => a.id === event.data["id"]);
      if (!task || !approval) return;
      if (approval.decision === "rejected") await recordFeedback(ctx, task, approval);
      else if (BACKING.has(approval.kind)) {
        const worktree = task.worktree ? join(ctx.repoRoot, task.worktree) : ctx.repoRoot;
        await verifyTaskEntries(ctx, task, "approved by you", worktree);
      }
    };

    return {
      name: "journal",
      start: (ctx) => {
        off = ctx.store.subscribe((event) => {
          if (event.type !== "approval.given") return;
          queue = queue.then(() => answer(ctx, event)).catch((error) => ctx.log(String(error)));
        });
      },
      stop: async () => {
        off();
        await queue;
      },
    };
  };
}
