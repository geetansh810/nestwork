import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { detectRepoGates } from "./detect-gates.js";
import { rolesReport, stackNames } from "./library.js";
import { BUILTIN_PIPELINES } from "@nestwork/library";
import { ConfigSchema, CONFIG_FILE, NESTWORK_DIR, configPath, type Config } from "@nestwork/core";

export const GITIGNORE_LINES = [
  ".nestwork/state.db*",
  ".nestwork/daemon.sock",
  ".nestwork/daemon.pid",
  ".nestwork/wt/",
  ".nestwork/tasks/",
  ".nestwork/logs/",
  ".nestwork/home.json",
  ".nestwork/exports/",
  ".nestwork/cache/",
];

export interface InitReport {
  repoRoot: string;
  created: boolean;
  base: string;
  gates: Partial<Config["gates"]>;
  gatesFrom: "CLAUDE.md" | "repo";
  agents: string[];
  skills: string[];
  gitignoreAdded: string[];
  /** Roles the pipelines use that no repo or user agent defines: the built-ins fill them. */
  builtinRoles: string[];
  stacks: string[];
}

export class NotAGitRepoError extends Error {
  constructor(dir: string) {
    super(`${dir} is not inside a git repository. Run git init first.`);
    this.name = "NotAGitRepoError";
  }
}

function git(cwd: string, args: string[]): string | undefined {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

export function detectBase(repoRoot: string): string {
  const head = git(repoRoot, ["symbolic-ref", "refs/remotes/origin/HEAD"]);
  const branch = head?.replace(/^refs\/remotes\/origin\//, "");
  if (branch) return `origin/${branch}`;
  return "main";
}

/** Reads test, lint and type commands from lines like "- Test: `pnpm test`" in CLAUDE.md. */
export function detectGates(claudeMd: string): Partial<Config["gates"]> {
  const gates: Partial<Config["gates"]> = {};
  for (const line of claudeMd.split("\n")) {
    const match = /^[-*]?\s*([A-Za-z ,&]+?):\s*`([^`]+)`/.exec(line.trim());
    if (!match) continue;
    const [, rawLabel = "", command = ""] = match;
    const label = rawLabel.toLowerCase();
    if (label.includes("test")) gates.test = command;
    for (const part of command.split("&&").map((p) => p.trim())) {
      if (label.includes("lint") && /lint/.test(part)) gates.lint = part;
      if (label.includes("type") && /(typecheck|tsc)/.test(part)) gates.types = part;
    }
  }
  return gates;
}

function listEntries(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => !name.startsWith("."))
    .sort();
}

function updateGitignore(repoRoot: string): string[] {
  const file = join(repoRoot, ".gitignore");
  const current = existsSync(file) ? readFileSync(file, "utf8") : "";
  const present = new Set(current.split("\n").map((l) => l.trim()));
  const missing = GITIGNORE_LINES.filter((line) => !present.has(line));
  if (missing.length === 0) return [];
  const separator = current === "" || current.endsWith("\n") ? "" : "\n";
  writeFileSync(file, `${current}${separator}${missing.join("\n")}\n`);
  return missing;
}

export function findRepoRoot(cwd: string): string {
  const root = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (!root) throw new NotAGitRepoError(cwd);
  return root;
}

export function runInit(cwd: string): InitReport {
  const repoRoot = findRepoRoot(cwd);
  mkdirSync(join(repoRoot, NESTWORK_DIR), { recursive: true });
  const gitignoreAdded = updateGitignore(repoRoot);

  const claudeMdFile = join(repoRoot, "CLAUDE.md");
  const detected = existsSync(claudeMdFile) ? detectGates(readFileSync(claudeMdFile, "utf8")) : {};
  const file = configPath(repoRoot);
  const created = !existsSync(file);

  const read = (name: string) => {
    const path = join(repoRoot, name);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
  };
  const config = ConfigSchema.parse({
    base: detectBase(repoRoot),
    gates: { ...detectRepoGates(read), ...detected },
  });
  if (created) {
    writeFileSync(file, `# ${CONFIG_FILE}: written by owl init, edit freely\n${stringify(config)}`);
  }
  // The pipeline is committed with the repo, so the team shares one; never overwrite an edited copy.
  const pipelines = join(repoRoot, NESTWORK_DIR, "pipelines");
  mkdirSync(pipelines, { recursive: true });
  for (const [name, yaml] of Object.entries(BUILTIN_PIPELINES)) {
    const file = join(pipelines, `${name}.yaml`);
    if (!existsSync(file)) writeFileSync(file, yaml);
  }

  return {
    repoRoot,
    created,
    base: config.base,
    gates: created ? config.gates : {},
    gatesFrom: Object.keys(detected).length > 0 ? "CLAUDE.md" : "repo",
    agents: listEntries(join(repoRoot, ".claude", "agents")),
    skills: listEntries(join(repoRoot, ".claude", "skills")),
    gitignoreAdded,
    builtinRoles: rolesReport(repoRoot)
      .filter((r) => r.source === "built-in")
      .map((r) => r.role),
    stacks: stackNames(repoRoot),
  };
}

export function formatInitReport(report: InitReport): string {
  const lines = [
    report.created
      ? `Nestwork set up in ${report.repoRoot}`
      : `Already set up in ${report.repoRoot}. Nothing changed.`,
    `  base      ${report.base}`,
  ];
  if (report.created) {
    for (const [name, command] of Object.entries(report.gates)) {
      lines.push(
        command
          ? `  ${name.padEnd(9)} ${command}  (from ${report.gatesFrom}, confirm in .nestwork/config.yaml)`
          : `  ${name.padEnd(9)} none found: add one in .nestwork/config.yaml`,
      );
    }
  }
  lines.push(
    `  agents    ${report.agents.length ? report.agents.join(", ") : "none in .claude/agents"}`,
  );
  lines.push(
    `  skills    ${report.skills.length ? report.skills.join(", ") : "none in .claude/skills"}`,
  );
  if (report.builtinRoles.length) lines.push(`  built-ins fill ${report.builtinRoles.join(", ")}`);
  if (report.stacks.length)
    lines.push(`  stack     ${report.stacks.join(", ")} (skill pack added)`);
  return lines.join("\n");
}
