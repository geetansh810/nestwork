import type { Approval, Task } from "@nestwork/core";
import { MODES } from "@nestwork/core";
import { withDaemon } from "../connect.js";
import { CliError, ok, type CommandResult } from "../result.js";

interface Decision {
  approval: Approval;
  task: Task;
}

export async function runApprove(cwd: string, target: string): Promise<CommandResult> {
  const result = await withDaemon(cwd, (s) => s.call<Decision>("approve", { target }));
  const { approval, task } = result;
  return ok(
    `Approved the ${approval.kind} step ${approval.step} for ${task.slug}. It carries on.`,
    result,
  );
}

export async function runReject(
  cwd: string,
  target: string,
  feedback: string | undefined,
): Promise<CommandResult> {
  const result = await withDaemon(cwd, (s) =>
    s.call<Decision>("reject", { target, ...(feedback && { feedback }) }),
  );
  const { approval, task } = result;
  const note = feedback ? ` with your note` : "";
  return ok(
    `Rejected the ${approval.kind} step ${approval.step} for ${task.slug}${note}. It runs that step again.`,
    result,
  );
}

export async function runMode(cwd: string, mode: string): Promise<CommandResult> {
  if (!(MODES as readonly string[]).includes(mode))
    throw new CliError(`Mode must be one of: ${MODES.join(", ")}`);
  const result = await withDaemon(cwd, (s) =>
    s.call<{ mode: string; previous: string }>("mode.set", { mode }),
  );
  const text =
    result.mode === result.previous
      ? `Already in ${result.mode} mode.`
      : `Mode is now ${result.mode} (was ${result.previous}).`;
  return ok(text, result);
}

export async function runPause(cwd: string, target: string): Promise<CommandResult> {
  const task = await withDaemon(cwd, (s) => s.call<Task>("pause", { target }));
  return ok(
    `Paused ${task.slug}. A running agent stops at a clean point and keeps its session.`,
    task,
  );
}

export async function runResume(cwd: string, target: string): Promise<CommandResult> {
  const task = await withDaemon(cwd, (s) => s.call<Task>("resume", { target }));
  return ok(`Resumed ${task.slug}. It goes back in the queue.`, task);
}

export async function runUndo(cwd: string, target: string): Promise<CommandResult> {
  const result = await withDaemon(cwd, (s) =>
    s.call<{ restoredTo: number | "base"; task: Task }>("tasks.undo", { target }),
  );
  const where =
    result.restoredTo === "base" ? "the clean base" : `the state after step ${result.restoredTo}`;
  return ok(
    `Undid the last step of ${result.task.slug}. The worktree is back to ${where}. The task is paused; owl resume ${result.task.slug} runs it again.`,
    result,
  );
}

export async function runRedo(
  cwd: string,
  target: string,
  step: string | undefined,
): Promise<CommandResult> {
  const n = step === undefined ? undefined : Number(step);
  if (n !== undefined && (!Number.isInteger(n) || n < 0 || n > 16))
    throw new CliError("The step is a number from 0 to 16");
  const result = await withDaemon(cwd, (s) =>
    s.call<{ task: Task; from: number }>("tasks.redo", {
      target,
      ...(n !== undefined && { step: n }),
    }),
  );
  return ok(
    `Redoing ${result.task.slug} from step ${result.from}. It is back in the queue.`,
    result,
  );
}

/** One step at a time for this task: it stops for you after every step, whatever the daemon's mode. */
export async function runStep(cwd: string, target: string, off: boolean): Promise<CommandResult> {
  const mode = off ? "gated" : "step";
  const result = await withDaemon(cwd, (s) =>
    s.call<{ task: Task; mode: string }>("tasks.step", { target, mode }),
  );
  return ok(
    off
      ? `${result.task.slug} follows the daemon's usual mode again (gated).`
      : `${result.task.slug} now stops after every step. owl next ${result.task.slug} lets it take one.`,
    result,
  );
}
