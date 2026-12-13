import { z } from "zod";
import type { MergeStatus } from "@nestwork/core";
import type { DaemonContext, DaemonService, ServiceFactory } from "../context.js";
import { ERR, RpcFailure, appError } from "../rpc-protocol.js";
import { resolveTask } from "../methods.js";
import { MergeQueue, mergeItems } from "./queue.js";

const startSchema = z
  .object({ target: z.union([z.number().int(), z.string()]).optional() })
  .default({});

export function mergeService(): ServiceFactory {
  return (): DaemonService => {
    let context: DaemonContext | undefined;
    let queue: MergeQueue | undefined;
    const ready = () => {
      if (!context || !queue) throw new RpcFailure(ERR.internal, "the merge queue is not running");
      return { context, queue };
    };
    const status = (): MergeStatus => {
      const { context, queue } = ready();
      return { running: queue.running, items: mergeItems(context.store, queue.running) };
    };
    return {
      name: "merge",
      start: (ctx) => {
        context = ctx;
        queue = new MergeQueue(ctx);
      },
      methods: () => ({
        "merge.status": status,
        "merge.run": (params) => {
          const { context, queue } = ready();
          const input = startSchema.parse(params ?? {});
          const taskId =
            input.target === undefined ? undefined : resolveTask(context, input.target).id;
          if (queue.running) throw appError("A merge is already running");
          return { running: true, items: queue.start(taskId) };
        },
      }),
      stop: async () => {
        await queue?.idle();
      },
    };
  };
}
