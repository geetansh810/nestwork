import type { RunHandle } from "@nestwork/adapter-claude";
import { startCodex } from "@nestwork/adapter-codex";
import { startGemini } from "@nestwork/adapter-gemini";
import { MODEL_TIERS, type Config, type PermissionProfile } from "@nestwork/core";
import type { GitManager } from "@nestwork/git";
import { GATES_RULE } from "./night-limits.js";
import type { StepDef } from "./schema.js";
import { writesCode } from "./schema.js";

export type OtherCli = "codex" | "gemini";

const MAX_DIFF_CHARS = 40_000;

const VERDICT_LINE =
  "There is no structured answer to fill in. List what must change, most important first, then end with one line: `Verdict: APPROVE`, `Verdict: CHANGES_NEEDED` or `Verdict: WRONG_REQUIREMENT`.";

/**
 * Codex and Gemini have a sandbox, not a list of allowed tools. They only take a step where
 * that is enough; everything else goes to claude, with the reason shown on the run.
 */
export function chooseCli(
  def: StepDef,
  run: { restricted: boolean; profile: PermissionProfile; config: Config },
): { cli: OtherCli | undefined; refused?: string } {
  if (!def.cli || def.cli === "claude") return { cli: undefined };
  const refuse = (why: string) => ({ cli: undefined, refused: `not ${def.cli}: ${why}` });
  if (run.restricted)
    return refuse("this run gets tool limits (night, issue or golden) only claude can apply");
  if (writesCode(def) && run.profile !== "full")
    return refuse(`the ${run.profile} profile limits what may be edited`);
  if (!writesCode(def) && def.allowedTools.includes(GATES_RULE))
    return refuse("the step runs the repo's checks, which a read-only sandbox would block");
  if (run.config.routing.allowed.length < MODEL_TIERS.length)
    return refuse("only some models are allowed here");
  return { cli: def.cli };
}

/** The step's own model name, unless it is one of claude's, which the others do not know. */
export const otherModel = (cli: OtherCli, def: StepDef, config: Config): string | undefined =>
  def.model && !(MODEL_TIERS as readonly string[]).includes(def.model)
    ? def.model
    : config[cli].model;

export interface OtherRun {
  cli: OtherCli;
  def: StepDef;
  config: Config;
  cwd: string;
  /** Role, step instructions and task, in that order: these CLIs take one prompt. */
  parts: (string | undefined)[];
  readOnly: boolean;
  env: Record<string, string>;
  logDir: string;
  runId: string;
  onUnknown: (reason: string) => void;
}

export function startOtherCli(run: OtherRun): RunHandle {
  const { binary, extraArgs } = run.config[run.cli];
  const model = otherModel(run.cli, run.def, run.config);
  const options = {
    cwd: run.cwd,
    prompt: [...run.parts, run.def.review ? VERDICT_LINE : undefined].filter(Boolean).join("\n\n"),
    ...(model && { model }),
    readOnly: run.readOnly,
    env: run.env,
    logDir: run.logDir,
    runId: run.runId,
  };
  const start = run.cli === "codex" ? startCodex : startGemini;
  return start(options, { binary, extraArgs, onUnknown: run.onUnknown });
}

/** Gemini cannot run commands here, so a step that reads the change through git gets it in the prompt. */
export async function diffForGemini(
  cli: OtherCli,
  def: StepDef,
  git: GitManager,
  slug: string,
): Promise<string | undefined> {
  if (cli !== "gemini" || !def.allowedTools.some((t) => t.startsWith("Bash(git diff")))
    return undefined;
  const { diff, untracked } = await git.diffAgainstBase(slug);
  const text = [diff, ...untracked.map((f) => `New file ${f.path}:\n${f.text}`)].join("\n\n");
  const cut = text.length > MAX_DIFF_CHARS ? "\n(cut off; read the files for the rest)" : "";
  return `## The change\n\n${text.slice(0, MAX_DIFF_CHARS)}${cut}`;
}
