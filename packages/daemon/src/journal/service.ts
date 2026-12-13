import type { NestworkEvent } from "@nestwork/core";
import type { DaemonContext, ServiceFactory } from "../context.js";
import { recordFeedback } from "./capture.js";

/** Turns what a person says when rejecting work into journal entries. */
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
