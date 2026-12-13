import { allowedModel } from "@nestwork/core";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ClaudeRunner } from "@nestwork/adapter-claude";
import { NESTWORK_DIR, type Task } from "@nestwork/core";
import { git } from "@nestwork/git";
import type { DaemonContext } from "../context.js";
import { logsDir } from "../paths.js";
import { readMap } from "../pipeline/project-map.js";
import { newRunId, recordRun } from "../scheduler/run-recorder.js";
import { buildRepoMap, parseLsTree, planFiles } from "./repo-map.js";

const MAX_FILE_CHARS = 20_000;
const SUMMARY_MODEL = "haiku";
const MAX_MAP_LINES = 150;

const cacheDir = (repoRoot: string, kind: "repomap" | "summaries") =>
  join(repoRoot, NESTWORK_DIR, "cache", kind);

const clipLines = (text: string, max: number) => text.trim().split("\n").slice(0, max).join("\n");

/** The repo map for one commit, written once and reused by every run at that commit. */
export async function repoMapFor(repoRoot: string, worktree: string, sha: string): Promise<string> {
  const file = join(cacheDir(repoRoot, "repomap"), `${sha}.md`);
  if (existsSync(file)) return readFileSync(file, "utf8");
  const text = buildRepoMap(parseLsTree(await git(worktree, ["ls-tree", "-r", "-l", sha])), sha);
  mkdirSync(cacheDir(repoRoot, "repomap"), { recursive: true });
  writeFileSync(file, text);
  return text;
}

/**
 * A short summary of one file, made once per version of the file (its blob hash) by a cheap
 * model and kept in `.nestwork/cache/summaries/`. Undefined when the file is missing or the
 * summary could not be made.
 */
export async function summaryFor(
  ctx: DaemonContext,
  task: Task,
  worktree: string,
  path: string,
  step: number,
): Promise<{ text: string; cached: boolean } | undefined> {
  let blob: string;
  try {
    blob = await git(worktree, ["rev-parse", `HEAD:${path}`]);
  } catch {
    return undefined; // not tracked at this commit: a file the task will create, or a typo in the plan
  }
  const file = join(cacheDir(ctx.repoRoot, "summaries"), `${blob}.md`);
  if (existsSync(file)) return { text: readFileSync(file, "utf8"), cached: true };

  const content = readFileSync(join(worktree, path), "utf8").slice(0, MAX_FILE_CHARS);
  const config = ctx.config();
  const runId = newRunId();
  const model = allowedModel(SUMMARY_MODEL, config.routing.allowed);
  const handle = new ClaudeRunner({
    binary: config.claude.binary,
    extraArgs: config.claude.extraArgs,
  }).start({
    cwd: worktree,
    prompt: `Summarise this file for a developer who has not seen it. At most 4 lines: what it is for, its main exports or entry points, and anything surprising.\n\nFile: ${path}\n\n${content}`,
    appendPrompt: "Answer with the summary only.",
    model,
    allowedTools: [],
    permissionMode: "dontAsk",
    permissionPrompts: "none",
    settingSources: "project",
    logDir: logsDir(ctx.repoRoot),
    runId,
  });
  const outcome = await recordRun(
    ctx.store,
    {
      taskId: task.id,
      step,
      agent: `summarizer-${task.id}`,
      role: "summarizer",
      model,
      source: "built-in",
      routedBecause: "file summary",
    },
    handle,
    runId,
  );
  const text = String(outcome.result?.["resultText"] ?? "").trim();
  if (outcome.exit.crashed || outcome.result?.["isError"] === true || !text) return undefined;
  mkdirSync(cacheDir(ctx.repoRoot, "summaries"), { recursive: true });
  writeFileSync(file, `${text}\n`);
  return { text: `${text}\n`, cached: false };
}

export interface ContextInput {
  ctx: DaemonContext;
  task: Task;
  worktree: string;
  /** The step number, for the work log. */
  step: number;
  /** Whether this step reads the plan, so the files it names are worth summarising. */
  readsPlan: boolean;
  taskDir: string;
}

/**
 * The start of an agent's prompt: the repo map and the project map first, which are the same for
 * every run at this commit (so prompt caching can reuse them), then summaries of the files the
 * plan names, which differ by task. Empty when the repo has nothing to say or the feature is off.
 */
export async function buildContextPrefix(input: ContextInput): Promise<string> {
  const { ctx, task, worktree } = input;
  const config = ctx.config().context;
  if (!config.enabled || (!config.repoMap && !config.summaries)) return "";
  const info = ctx.git.getWorktree(task.slug);
  if (!info) return "";

  const parts: string[] = ["# Repo context"];
  let files: number | undefined;
  if (config.repoMap) {
    const repoMap = await repoMapFor(ctx.repoRoot, worktree, info.baseSha);
    const counted = /^(\d+) files\./m.exec(repoMap)?.[1];
    if (counted) files = Number(counted);
    parts.push(repoMap);
    const map = readMap(worktree);
    if (map) {
      parts.push(
        "## Project map",
        clipLines(map.architecture, MAX_MAP_LINES),
        "## Conventions",
        clipLines(map.conventions, MAX_MAP_LINES),
      );
    }
  }

  let made = 0;
  let reused = 0;
  const planFile = join(input.taskDir, "PLAN.md");
  if (config.summaries && input.readsPlan && existsSync(planFile)) {
    const summaries: string[] = [];
    for (const path of planFiles(readFileSync(planFile, "utf8"))
      .sort()
      .slice(0, config.maxSummaries)) {
      const summary = await summaryFor(ctx, task, worktree, path, input.step);
      if (!summary) continue;
      if (summary.cached) reused++;
      else made++;
      summaries.push(`### ${path}\n${summary.text.trim()}`);
    }
    if (summaries.length) parts.push("## Files the plan names", ...summaries);
  }
  ctx.store.append({
    type: "context.built",
    taskId: task.id,
    data: {
      sha: info.baseSha,
      step: input.step,
      summariesMade: made,
      summariesReused: reused,
      ...(files !== undefined && { files }),
    },
  });
  return `${parts.join("\n\n")}\n`;
}
