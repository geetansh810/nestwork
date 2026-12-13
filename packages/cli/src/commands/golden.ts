import {
  addGolden,
  type GoldenResult,
  type GoldenSummary,
  type SkillHealth,
} from "@nestwork/daemon";
import type { Task } from "@nestwork/core";
import { withDaemon } from "../connect.js";
import { findRepoRoot } from "./init.js";
import { CliError, ok, type CommandResult } from "../result.js";

const ACTIONS = ["list", "add", "run"] as const;

export interface GoldenOptions {
  task?: string;
  track?: string;
  expect?: string[];
}

const outcome = (r: GoldenResult) =>
  `${r.passed ? "passed" : "failed"}, ${r.tokens.toLocaleString("en-US")} tokens`;

function line({ name, last, previous, running }: GoldenSummary): string {
  if (!last) return `${name}  ${running ? "running" : "not run yet"}`;
  const change =
    previous?.passed && !last.passed ? "  ← was passing" : running ? "  (running again)" : "";
  const before = previous ? `  before: ${outcome(previous)}` : "";
  const why = last.reason ? `\n    ${last.reason}` : "";
  return `${name}  ${outcome(last)}${before}${change}${why}`;
}

export async function runGolden(
  cwd: string,
  action = "list",
  name: string | undefined,
  options: GoldenOptions,
): Promise<CommandResult> {
  if (!(ACTIONS as readonly string[]).includes(action))
    throw new CliError(`Use one of: ${ACTIONS.join(", ")}`);
  if (action === "add") {
    if (!name || !options.task || !options.expect?.length)
      throw new CliError('owl golden add <name> --task "what to do" --expect "command"');
    try {
      const file = addGolden(findRepoRoot(cwd), name, {
        task: options.task,
        track: options.track,
        expect: options.expect,
      });
      return ok(`Saved ${file}\nRun it with: owl golden run ${name}`, { file });
    } catch (error) {
      throw new CliError(error instanceof Error ? error.message : "could not save it");
    }
  }
  if (action === "run") {
    const { queued } = await withDaemon(cwd, (s) =>
      s.call<{ queued: Task[] }>("golden.run", { ...(name && { name }) }),
    );
    return ok(
      [...queued.map((t) => `Queued ${t.id}  ${t.golden}`), "Results: owl golden"].join("\n"),
      { queued },
    );
  }
  const { golden } = await withDaemon(cwd, (s) =>
    s.call<{ golden: GoldenSummary[] }>("golden.list"),
  );
  return ok(
    golden.length ? golden.map(line).join("\n") : "No golden tasks yet. See owl golden add.",
    {
      golden,
    },
  );
}

export async function runHealth(cwd: string): Promise<CommandResult> {
  const { skills } = await withDaemon(cwd, (s) =>
    s.call<{ skills: SkillHealth[] }>("health.skills"),
  );
  if (skills.length === 0) return ok("No skill has been used yet.", { skills });
  const rows = skills.map(
    (s) =>
      `${s.weak ? "!" : " "} ${s.skill.padEnd(24)} ${s.reworked} of ${s.tasks} tasks reworked${
        s.weak ? `   see: owl why ${s.reworkedTasks.at(-1)}` : ""
      }`,
  );
  return ok(
    [
      ...rows,
      "",
      "Reworked: a review or check sent work back. It does not show the skill caused it.",
    ].join("\n"),
    { skills },
  );
}
