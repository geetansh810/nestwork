import { readFileSync } from "node:fs";
import type { Task } from "@nestwork/core";
import { withDaemon } from "../connect.js";
import { CliError, ok, type CommandResult } from "../result.js";

export interface RunOptions {
  track?: string;
  priority?: string;
  night?: boolean;
  after?: string[];
  files?: string;
  from?: string;
  model?: string;
}

/** Task lines of a Markdown list: `- title` or `- [ ] title`. Ticked `[x]` items are done and skipped. */
export function parseTaskList(markdown: string): string[] {
  const tasks: string[] = [];
  for (const line of markdown.split("\n")) {
    const match = /^\s*[-*]\s+(?:\[( |x|X)\]\s+)?(.+?)\s*$/.exec(line);
    if (!match || match[1]?.toLowerCase() === "x") continue;
    if (match[2]) tasks.push(match[2]);
  }
  return tasks;
}

function toParams(title: string, options: RunOptions): Record<string, unknown> {
  const dependsOn = (options.after ?? []).map(Number);
  if (dependsOn.some((id) => !Number.isInteger(id) || id < 1))
    throw new CliError("--after expects task ids like 3");
  const priority = options.priority === undefined ? undefined : Number(options.priority);
  if (priority !== undefined && !Number.isInteger(priority))
    throw new CliError("--priority expects a whole number");
  return {
    title,
    ...(options.track && { track: options.track }),
    ...(priority !== undefined && { priority }),
    ...(options.night && { night: true }),
    ...(options.model && { model: options.model }),
    ...(dependsOn.length && { dependsOn }),
    ...(options.files && {
      files: options.files
        .split(",")
        .map((f) => f.trim())
        .filter(Boolean),
    }),
  };
}

const describe = (task: Task) => `${task.id} ${task.slug} (${task.track})`;

export async function runRun(
  cwd: string,
  title: string | undefined,
  options: RunOptions,
): Promise<CommandResult> {
  let titles: string[];
  if (options.from) {
    let text: string;
    try {
      text = readFileSync(options.from, "utf8");
    } catch {
      throw new CliError(`Cannot read ${options.from}`);
    }
    titles = parseTaskList(text);
    if (titles.length === 0)
      throw new CliError(`No tasks found in ${options.from}. Use a list: "- Add dark mode".`);
  } else if (title?.trim()) {
    titles = [title.trim()];
  } else {
    throw new CliError('Say what to do: owl run "Add dark mode", or owl run --from tasks.md');
  }

  const tasks = await withDaemon(cwd, async (session) => {
    const created: Task[] = [];
    for (const t of titles)
      created.push(await session.call<Task>("run.enqueue", toParams(t, options)));
    return created;
  });
  const text =
    tasks.length === 1
      ? `Queued ${describe(tasks[0] as Task)}. It starts when there is room.`
      : `Queued ${tasks.length} tasks:\n${tasks.map((t) => `  ${describe(t)}`).join("\n")}`;
  return ok(text, { tasks });
}
