import { logKind, type NestworkEvent } from "@nestwork/core";
import { withDaemon, type Session } from "../connect.js";
import { ok, type CommandResult } from "../result.js";

const RECENT_EVENTS = 20;

/** One line of what happened, for following a task live. */
export function describeEvent(event: NestworkEvent): string {
  const d = event.data;
  const time = new Date(event.at).toISOString().slice(11, 19);
  const detail = (() => {
    switch (event.type) {
      case "run.tool":
        return d["phase"] === "call"
          ? `tool ${String(d["name"])}`
          : d["phase"] === "denied"
            ? `denied ${String(d["name"])}`
            : `result${d["isError"] ? " (error)" : ""}`;
      case "run.message":
        return (
          String(d["text"] ?? "")
            .split("\n")[0]
            ?.slice(0, 100) ?? ""
        );
      case "step.started":
        return `step ${(d["step"] as { n: number; name: string }).n} ${(d["step"] as { name: string }).name}`;
      case "step.done":
        return `step ${String(d["n"])} done`;
      case "gate.passed":
      case "gate.failed":
        return String(d["gate"]);
      case "approval.requested":
        return `waiting on you: ${(d["approval"] as { kind: string }).kind}`;
      default:
        return "";
    }
  })();
  return `${time}  ${logKind(event.type).padEnd(5)} ${event.type}${detail ? `  ${detail}` : ""}`;
}

interface Logged {
  events: NestworkEvent[];
}

export async function runAttach(
  cwd: string,
  target: string,
  options: { follow?: boolean },
): Promise<CommandResult> {
  return withDaemon(cwd, async (session: Session) => {
    const detail = await session.call<{ task: { id: number; slug: string } }>("tasks.get", {
      target,
    });
    const { task } = detail;
    const log = await session.call<Logged>("log.query", { taskId: task.id, limit: 1000 });
    const recent = log.events.slice(-RECENT_EVENTS);
    const lines = recent.map(describeEvent);
    if (options.follow === false)
      return ok(lines.join("\n") || `No events yet for ${task.slug}.`, { task, events: recent });

    process.stdout.write(`${lines.join("\n")}\n`);
    const lastSeq = recent.at(-1)?.seq ?? 0;
    session.on("event", (params) => {
      const event = params as NestworkEvent;
      if (event.taskId === task.id) process.stdout.write(`${describeEvent(event)}\n`);
    });
    await session.call("events.subscribe", { afterSeq: lastSeq });
    await new Promise<void>((resolve) => process.once("SIGINT", resolve));
    return ok("", { task });
  });
}
