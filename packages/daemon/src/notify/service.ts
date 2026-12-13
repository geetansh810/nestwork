import { basename } from "node:path";
import type { Approval, NestworkEvent } from "@nestwork/core";
import { answerApproval } from "../approvals.js";
import type { DaemonContext, ServiceFactory } from "../context.js";
import { publish, readReplies, type Notification } from "./ntfy.js";
import { loadNotify, type NotifySettings } from "./settings.js";
import { readReply, signedReply } from "./sign.js";

/** Under ntfy.sh's refill of one request every 5 seconds, with room for a second repo. */
export const REPLY_POLL_MS = 15_000;
const DETAIL_CHARS = 1500;
const MS_PER_SECOND = 1000;

const firstLine = (text: string) => text.split("\n")[0] ?? text;

function describe(
  ctx: DaemonContext,
  settings: NotifySettings,
  event: NestworkEvent,
): Notification | undefined {
  const task = event.taskId === undefined ? undefined : ctx.store.task(event.taskId);
  if (!task || task.golden) return undefined;
  const title = `${basename(ctx.repoRoot)}: task ${task.id}`;
  if (event.type === "task.failed") return { title, message: `Failed: ${firstLine(task.title)}` };
  // Night approvals wait for the morning; a phone buzzing at 3am is what night mode avoids.
  if (event.type !== "approval.requested" || event.data["morning"]) return undefined;
  const id = (event.data["approval"] as { id: number }).id;
  const approval = ctx.store.approvals({ taskId: task.id, pending: true }).find((a) => a.id === id);
  if (!approval) return undefined;
  const lines = [
    `${approval.kind.replace("_", " ")} needs you: ${firstLine(task.title)}`,
    ...(settings.detail ? ["", approval.summary.slice(0, DETAIL_CHARS)] : []),
    ...(settings.buttons
      ? ["", "Reject runs the step again. To say what to change, use owl reject."]
      : []),
  ];
  const reply = (answer: "approve" | "reject") =>
    signedReply(settings.secret, ctx.repoRoot, approval, answer);
  return {
    title,
    message: lines.join("\n"),
    ...(settings.buttons && {
      buttons: [
        { label: "Approve", reply: reply("approve") },
        { label: "Reject", reply: reply("reject") },
      ],
    }),
  };
}

/** Sends what needs a person to their phone, and takes the answer back. */
export function notifyService({
  home,
  pollMs = REPLY_POLL_MS,
}: { home?: string; pollMs?: number } = {}): ServiceFactory {
  return () => {
    let off = () => {};
    let timer: NodeJS.Timeout | undefined;
    let polling = false;
    let sending = Promise.resolve();

    const settingsFor = (ctx: DaemonContext) => {
      try {
        return loadNotify(home);
      } catch (error) {
        ctx.log(`notifications are off: ${String(error)}`);
        return undefined;
      }
    };

    const poll = async (ctx: DaemonContext) => {
      const settings = settingsFor(ctx);
      const pending: Approval[] = ctx.store.approvals({ pending: true });
      if (!settings?.buttons || pending.length === 0) return;
      const since = Math.min(...pending.map((a) => a.requestedAt));
      for (const text of await readReplies(settings, Math.floor(since / MS_PER_SECOND))) {
        // Read again each time: one answer changes what is still waiting.
        const found = readReply(
          text,
          settings.secret,
          ctx.repoRoot,
          ctx.store.approvals({ pending: true }),
        );
        const task = found && ctx.store.task(found.approval.taskId);
        if (!found || !task) continue;
        answerApproval(ctx.store, task, found.approval, {
          decision: found.answer === "approve" ? "approved" : "rejected",
          by: "ntfy",
        });
        ctx.log(`${task.slug}: ${found.answer} from your phone`);
      }
    };

    return {
      name: "notify",
      start: (ctx) => {
        off = ctx.store.subscribe((event) => {
          if (event.type !== "approval.requested" && event.type !== "task.failed") return;
          const settings = settingsFor(ctx);
          const note = settings && describe(ctx, settings, event);
          if (!settings || !note) return;
          sending = sending
            .then(() => publish(settings, note))
            .catch((error) => ctx.log(`notification not sent: ${String(error)}`));
        });
        timer = setInterval(() => {
          if (polling) return;
          polling = true;
          void poll(ctx)
            .catch((error) => ctx.log(`could not read phone replies: ${String(error)}`))
            .finally(() => (polling = false));
        }, pollMs);
        timer.unref();
      },
      stop: async () => {
        off();
        if (timer) clearInterval(timer);
        await sending;
      },
    };
  };
}
