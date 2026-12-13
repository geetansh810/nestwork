import type { MergeItem, MergeStatus } from "@nestwork/core";
import { withDaemon } from "../connect.js";
import { CliError, ok, type CommandResult } from "../result.js";

const POLL_MS = 300;

const LABEL: Record<MergeItem["state"], string> = {
  waiting: "waiting",
  rebasing: "rebasing",
  checking: "running checks",
  landed: "landed",
  blocked: "blocked",
};

const describe = (item: MergeItem) =>
  `${item.branch}  ${LABEL[item.state]}${item.detail ? `: ${item.detail}` : ""}`;

/**
 * `owl merge` shows the queue. Landing changes the base branch, so it happens only when asked
 * for: `--queue` for everything in order, or one task by name.
 */
export async function runMerge(
  cwd: string,
  target: string | undefined,
  options: { queue?: boolean },
  progress: (line: string) => void = () => {},
): Promise<CommandResult> {
  if (target && options.queue) throw new CliError("Name a task or pass --queue, not both.");
  if (!target && !options.queue) {
    const status = await withDaemon(cwd, (s) => s.call<MergeStatus>("merge.status"));
    const text = status.items.length
      ? [...status.items.map(describe), "", "owl merge --queue lands them in this order."].join(
          "\n",
        )
      : "Nothing is waiting to merge.";
    return ok(text, status);
  }

  const result = await withDaemon(cwd, async (s) => {
    const started = await s.call<MergeStatus>("merge.run", { ...(target && { target }) });
    const seen = new Map<number, string>();
    let status = started;
    while (status.running) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      status = await s.call<MergeStatus>("merge.status");
      for (const item of status.items) {
        const line = describe(item);
        if (item.state !== "waiting" && seen.get(item.taskId) !== line) progress(line);
        seen.set(item.taskId, line);
      }
    }
    return { asked: started.items, left: status.items };
  });

  if (result.asked.length === 0) return ok("Nothing is waiting to merge.", result);
  const left = new Map(result.left.map((i) => [i.taskId, i]));
  const lines = result.asked.map((item) => {
    const after = left.get(item.taskId);
    return after ? describe(after) : `${item.branch}  landed`;
  });
  return ok(lines.join("\n"), result);
}
