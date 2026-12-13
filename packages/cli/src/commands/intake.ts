import type { Task } from "@nestwork/core";
import { withDaemon } from "../connect.js";
import { ok, type CommandResult } from "../result.js";

export interface IntakeOptions {
  label?: string;
  track?: string;
  dryRun?: boolean;
}

interface IntakeAnswer {
  queued: Task[];
  skipped: number[];
  found: { number: number; title: string; author: string }[];
}

export async function runIntake(cwd: string, options: IntakeOptions): Promise<CommandResult> {
  const answer = await withDaemon(cwd, (s) =>
    s.call<IntakeAnswer>("intake.github", {
      ...(options.label && { label: options.label }),
      ...(options.track && { track: options.track }),
      dryRun: Boolean(options.dryRun),
    }),
  );
  const lines = options.dryRun
    ? answer.found.map((i) => `#${i.number}  ${i.title}  (${i.author})`)
    : answer.queued.map((t) => `Queued ${t.id}  ${t.title}`);
  if (answer.skipped.length)
    lines.push(`Already queued: ${answer.skipped.map((n) => `#${n}`).join(", ")}`);
  if (lines.length === 0) lines.push("No open issues carry that label.");
  return ok(lines.join("\n"), answer);
}
