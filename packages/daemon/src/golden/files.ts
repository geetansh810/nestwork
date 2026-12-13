import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { NESTWORK_DIR, TRACKS } from "@nestwork/core";

export const GOLDEN_DIR = "golden";
const NAME = /^[a-z0-9][a-z0-9-]*$/;

const GoldenSchema = z
  .object({
    task: z.string().min(1),
    track: z.enum(TRACKS).default("quick"),
    /** The commit every run starts from, so results can be compared. */
    base: z.string().regex(/^[0-9a-f]{7,40}$/, "a commit id"),
    /** Commands that must pass in the finished worktree. */
    expect: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type Golden = z.output<typeof GoldenSchema> & { name: string };

const dirOf = (repoRoot: string) => join(repoRoot, NESTWORK_DIR, GOLDEN_DIR);
const fileOf = (repoRoot: string, name: string) => join(dirOf(repoRoot), `${name}.yaml`);

function checkName(name: string): void {
  if (!NAME.test(name)) throw new Error("A golden task's name is lowercase letters, digits and -");
}

export function loadGolden(repoRoot: string, name: string): Golden {
  checkName(name);
  const file = fileOf(repoRoot, name);
  if (!existsSync(file)) throw new Error(`No golden task "${name}" in .nestwork/${GOLDEN_DIR}/`);
  const result = GoldenSchema.safeParse(parse(readFileSync(file, "utf8")));
  if (result.success) return { ...result.data, name };
  const issue = result.error.issues[0];
  throw new Error(`${name}.yaml: ${issue?.path.join(".")}: ${issue?.message}`);
}

export function goldenNames(repoRoot: string): string[] {
  const dir = dirOf(repoRoot);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => f.slice(0, -".yaml".length))
    .sort();
}

/** A new golden task starting from the current commit. Never replaces one. */
export function addGolden(
  repoRoot: string,
  name: string,
  golden: { task: string; track?: string | undefined; expect: string[] },
): string {
  checkName(name);
  const file = fileOf(repoRoot, name);
  if (existsSync(file)) throw new Error(`${name} already exists. Edit or delete ${file}`);
  const base = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  const value = GoldenSchema.parse({ ...golden, base });
  mkdirSync(dirOf(repoRoot), { recursive: true });
  writeFileSync(file, stringify(value));
  return file;
}

/**
 * Files in `golden/<name>/` are laid over the worktree before the checks: tests the agent
 * never saw, so it cannot write to them.
 */
export function addHiddenFiles(repoRoot: string, name: string, worktree: string): void {
  const dir = join(dirOf(repoRoot), name);
  if (existsSync(dir)) cpSync(dir, worktree, { recursive: true });
}
