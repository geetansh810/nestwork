import type { NestworkEvent } from "@nestwork/core";
import type { DaemonContext, ServiceFactory } from "../context.js";
import { writeAudit, type AuditRecord } from "./audit.js";

/** How often a running daemon looks for a changed policy. */
export const POLICY_REFRESH_MS = 15 * 60_000;

function auditRecord(ctx: DaemonContext, event: NestworkEvent): AuditRecord | undefined {
  const task = event.taskId === undefined ? undefined : ctx.store.task(event.taskId);
  if (!task) return undefined;
  const base = { at: event.at, task: task.id, title: task.title.split("\n")[0] ?? task.slug };
  if (event.type === "merge.landed") return { ...base, action: "merged" };
  if (event.type !== "approval.given") return undefined;
  const approval = ctx.store.approvals({ taskId: task.id }).find((a) => a.id === event.data["id"]);
  if (!approval) return undefined;
  return {
    ...base,
    action: approval.decision === "rejected" ? "rejected" : "approved",
    kind: approval.kind,
    step: approval.step,
    ...(approval.feedback && { feedback: approval.feedback }),
  };
}

/** Keeps the policy current and writes the audit log. */
export function organisationService(): ServiceFactory {
  return () => {
    let queue = Promise.resolve();
    let off = () => {};
    let timer: NodeJS.Timeout | undefined;
    return {
      name: "organisation",
      start: (ctx) => {
        off = ctx.store.subscribe((event) => {
          const url = ctx.policy()?.audit;
          if (!url) return;
          const record = auditRecord(ctx, event);
          if (!record) return;
          queue = queue
            .then(() => writeAudit(ctx.repoRoot, url, record))
            .catch((error) => ctx.log(`audit log not written: ${String(error)}`));
        });
        timer = setInterval(() => {
          void ctx.refreshOrganisation().catch((error) => ctx.log(String(error)));
        }, POLICY_REFRESH_MS);
        timer.unref();
      },
      stop: async () => {
        off();
        if (timer) clearInterval(timer);
        await queue;
      },
    };
  };
}
