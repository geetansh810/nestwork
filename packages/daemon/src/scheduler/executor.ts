import type { Task } from "@nestwork/core";
import type { DaemonContext } from "../context.js";

/**
 * Does the work of one task once the scheduler admits it. It writes the task's
 * events (started, runs, done, failed, needs_you) and returns when the task has
 * left the running state, for any reason.
 */
export interface Executor {
  execute(task: Task, context: DaemonContext): Promise<void>;
  /** Stop the task's run with SIGINT and keep its session; the task is already marked paused. */
  pause(taskId: number): Promise<void>;
  /** The daemon is stopping: pause every run and put its task back in the queue. */
  stopAll(): Promise<void>;
}
