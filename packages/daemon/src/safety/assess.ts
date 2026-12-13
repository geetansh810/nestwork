import type { SafetyReport, Task } from "@nestwork/core";
import type { DaemonContext } from "../context.js";
import { parseChanges } from "./diff.js";
import { riskOf } from "./risk.js";
import { scanSecrets } from "./secrets.js";

/** Reads a task's changes and records what a person should know before they leave the machine. */
export async function assessTask(ctx: DaemonContext, task: Task): Promise<SafetyReport> {
  const { safety } = ctx.config();
  const { diff, untracked } = await ctx.git.diffAgainstBase(task.slug);
  const changes = parseChanges(diff, untracked);
  const report: SafetyReport = {
    ...riskOf(changes, safety.protected, safety.highRiskAt),
    secrets: safety.secretScan ? scanSecrets(changes) : [],
  };
  ctx.store.append({ type: "safety.checked", taskId: task.id, data: { ...report } });
  return report;
}

export function describeSafety(report: SafetyReport): string {
  const lines = [
    `Risk: ${report.level} (${report.score}/100)${report.reasons.length ? `: ${report.reasons.join("; ")}` : ""}`,
  ];
  if (report.secrets.length) lines.push("", describeSecrets(report));
  return lines.join("\n");
}

export const describeSecrets = (report: SafetyReport) =>
  [
    "Possible secrets in the changes:",
    ...report.secrets.map((s) => `- ${s.file}:${s.line} ${s.rule}`),
  ].join("\n");
