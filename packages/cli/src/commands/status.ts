import type { Task } from "@nestwork/core";
import { withDaemon } from "../connect.js";
import { EXIT, ok, type CommandResult } from "../result.js";
import { table } from "../format.js";

interface TaskView extends Task {
  step: { n: number; name: string } | null;
  run: { agent: string; model: string } | null;
  lastRun?: { agent: string; model: string } | null;
  approval: { kind: string; summary: string } | null;
}

interface Overview {
  status: {
    pid: number;
    mode: string;
    counts: Record<string, number>;
    agents: number;
    pendingApprovals: number;
    pacer?: {
      state: string;
      usagePercent: number | null;
      usageSource: string;
      reason: string | null;
    };
    resources?: { cpuAvgPercent: number; ramUsedGb: number; ramTotalGb: number };
    blockedBy?: string | null;
  };
  tasks: TaskView[];
}

const STATE_LABEL: Record<string, string> = {
  queued: "queued",
  running: "running",
  needs_you: "needs you",
  paused: "paused",
  done: "done",
  failed: "failed",
};

export function formatStatus(overview: Overview, maxAgents?: number): string {
  const { status, tasks } = overview;
  const lines = [`Nestwork · ${status.mode} mode · daemon pid ${status.pid}`];

  const facts = [`${status.agents}${maxAgents ? `/${maxAgents}` : ""} agents`];
  if (status.resources) {
    facts.push(`cpu ${Math.round(status.resources.cpuAvgPercent)}%`);
    facts.push(
      `ram ${status.resources.ramUsedGb.toFixed(1)}/${status.resources.ramTotalGb.toFixed(0)} GB`,
    );
  }
  if (status.pacer) {
    const usage =
      status.pacer.usagePercent === null ? "usage unknown" : `usage ${status.pacer.usagePercent}%`;
    facts.push(
      status.pacer.state === "open" ? usage : `paused · usage pacing (${status.pacer.state})`,
    );
  }
  if (status.blockedBy) facts.push(`new runs held: ${status.blockedBy} cap`);
  lines.push(facts.join(" · "), "");

  if (tasks.length === 0) {
    lines.push('No tasks yet. Add one with: owl run "<what to do>"');
  } else {
    lines.push(
      table(
        ["ID", "TASK", "STATE", "STEP", "AGENT"],
        tasks.map((t) => [
          String(t.id),
          t.slug,
          STATE_LABEL[t.state] ?? t.state,
          t.step ? `${t.step.n} ${t.step.name}` : "-",
          t.run ? `${t.run.agent} · ${t.run.model}` : t.lastRun ? t.lastRun.agent : "-",
        ]),
      ),
    );
  }

  const waiting = tasks.filter((t) => t.approval);
  if (waiting.length) {
    lines.push("", `Waiting on you (${waiting.length}):`);
    for (const t of waiting) {
      lines.push(
        `  ${t.slug}: ${t.approval?.kind} approval. owl approve ${t.slug}, or owl reject ${t.slug} --feedback "..."`,
      );
    }
  }
  return lines.join("\n");
}

export async function runStatus(cwd: string): Promise<CommandResult> {
  const { overview, maxAgents } = await withDaemon(cwd, async (session) => ({
    overview: await session.call<Overview>("overview"),
    maxAgents: (await session.call<{ limits: { maxAgents: number } }>("config.get")).limits
      .maxAgents,
  }));
  const result = ok(formatStatus(overview, maxAgents), overview);
  return overview.status.pendingApprovals > 0 ? { ...result, exitCode: EXIT.waiting } : result;
}
