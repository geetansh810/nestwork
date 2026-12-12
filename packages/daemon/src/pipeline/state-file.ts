import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NESTWORK_DIR, type Mode, type Step, type Task } from "@nestwork/core";
import type { Pipeline } from "./schema.js";

export const STATE_FILE = "STATE.md";
const MAX_STATE_LINES = 40;
const MAX_FILES_LISTED = 12;

const SYMBOL: Record<Step["status"], string> = {
  done: "✓",
  in_progress: "⟳",
  blocked: "✗",
  not_started: "·",
  skipped: "–",
};
const STATUS_OF = new Map(
  Object.entries(SYMBOL).map(([status, symbol]) => [symbol, status as Step["status"]]),
);

/** `.nestwork/tasks/412-dark-mode` */
export const taskDir = (repoRoot: string, task: Pick<Task, "id" | "slug">) =>
  join(repoRoot, NESTWORK_DIR, "tasks", `${String(task.id).padStart(3, "0")}-${task.slug}`);

export interface StateInput {
  task: Task;
  pipeline: Pipeline;
  steps: Step[];
  mode: Mode;
  files: string[];
  blockers: string[];
  next: string;
}

/** The task's STATE.md: short enough for a person, or a fresh session, to read in one go. */
export function renderState(input: StateInput): string {
  const { task, pipeline, steps, mode } = input;
  const byN = new Map(steps.map((s) => [s.n, s]));
  const stepLine = pipeline.steps
    .map((def) => `${SYMBOL[byN.get(def.n)?.status ?? "not_started"]} ${def.n} ${def.name}`)
    .join("  ");
  const files = input.files.slice(0, MAX_FILES_LISTED).join(", ");
  const more =
    input.files.length > MAX_FILES_LISTED
      ? ` (+${input.files.length - MAX_FILES_LISTED} more)`
      : "";
  return [
    `# STATE · ${task.id} ${task.slug}`,
    `track: ${task.track}   pipeline: ${pipeline.name}   mode: ${mode}`,
    `base: ${task.base || "not set"}   branch: ${task.branch || "not set"}   worktree: ${task.worktree || "not set"}`,
    `goal: ${task.title.split("\n")[0]}`,
    "",
    "## Steps",
    stepLine,
    "",
    "## Files touched",
    files ? `${files}${more}` : "none yet",
    "",
    "## Blockers",
    ...(input.blockers.length ? input.blockers : ["none"]),
    "",
    "## Next",
    input.next,
    "",
  ]
    .slice(0, MAX_STATE_LINES)
    .join("\n");
}

export function writeState(repoRoot: string, input: StateInput): void {
  const dir = taskDir(repoRoot, input.task);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, STATE_FILE), renderState(input));
}

/** Step statuses as STATE.md records them, by step number. */
export function readStateSteps(
  repoRoot: string,
  task: Pick<Task, "id" | "slug">,
): Map<number, Step["status"]> {
  const file = join(taskDir(repoRoot, task), STATE_FILE);
  const out = new Map<number, Step["status"]>();
  if (!existsSync(file)) return out;
  const text = readFileSync(file, "utf8");
  const section = /## Steps\n(.*)\n/.exec(text)?.[1] ?? "";
  for (const part of section.split(/ {2,}/)) {
    const match = /^(\S)\s+(\d+)\s/.exec(part.trim());
    const status = match?.[1] ? STATUS_OF.get(match[1]) : undefined;
    if (match?.[2] && status) out.set(Number(match[2]), status);
  }
  return out;
}
