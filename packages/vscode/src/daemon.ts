import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Approval, Task } from "@nestwork/core";
import { socketPath } from "../../daemon/src/paths.js";
import { RpcClient } from "../../daemon/src/rpc-client.js";

export interface Snapshot {
  mode: string;
  tasks: Task[];
  /** The unanswered question of each task that is waiting on a person. */
  approvals: Approval[];
}

/** A connection to the daemon of `folder` or of a repo above it; undefined when none answers. */
export async function connectFrom(folder: string): Promise<RpcClient | undefined> {
  let dir = realpathSync(folder);
  for (;;) {
    if (existsSync(join(dir, ".nestwork"))) {
      try {
        return await RpcClient.connect(socketPath(dir));
      } catch {
        // A worktree has its own .nestwork but no daemon; the repo above it does.
      }
    }
    if (dirname(dir) === dir) return undefined;
    dir = dirname(dir);
  }
}

export async function snapshot(client: RpcClient): Promise<Snapshot> {
  const [status, tasks] = await Promise.all([
    client.call<{ mode: string }>("status"),
    client.call<Task[]>("tasks.list"),
  ]);
  const waiting = await Promise.all(
    tasks
      .filter((t) => t.state === "needs_you")
      .map((t) => client.call<{ approvals: Approval[] }>("tasks.get", { target: t.id })),
  );
  return {
    mode: status.mode,
    tasks,
    approvals: waiting.flatMap((w) => w.approvals.filter((a) => a.decidedAt === undefined)),
  };
}
