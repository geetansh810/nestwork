import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_FILES, BUILTIN_PIPELINES, BUILTIN_SKILLS, resolveRole } from "@nestwork/library";
import { loadPipeline, resolveAgent, rolesOf, stacksOf, type Source } from "@nestwork/daemon";
import { CliError, ok, type CommandResult } from "../result.js";
import { findRepoRoot } from "./init.js";

export interface RoleSource {
  role: string;
  source: Source | "missing";
  file?: string;
}

/** Every role the repo's pipelines use, and which scope each will come from. */
export function rolesReport(repoRoot: string, home?: string): RoleSource[] {
  const seen = new Set<string>();
  const out: RoleSource[] = [];
  for (const name of Object.keys(BUILTIN_PIPELINES)) {
    let pipeline;
    try {
      pipeline = loadPipeline(repoRoot, name);
    } catch {
      continue;
    }
    for (const role of rolesOf(pipeline.steps)) {
      if (seen.has(role)) continue;
      seen.add(role);
      const found = resolveAgent(role, { repoRoot, ...(home && { home }) });
      out.push(
        found
          ? { role, source: found.source, ...(found.file && { file: found.file }) }
          : { role, source: "missing" },
      );
    }
  }
  return out.sort((a, b) => a.role.localeCompare(b.role));
}

export const stackNames = (repoRoot: string): string[] => stacksOf(repoRoot).map((p) => p.name);

export function formatRoles(roles: RoleSource[], repoRoot: string): string {
  const width = Math.max(...roles.map((r) => r.role.length), 4);
  return roles
    .map(
      (r) =>
        `  ${r.role.padEnd(width)}  ${r.source}${r.file ? ` (${r.file.replace(`${repoRoot}/`, "")})` : ""}`,
    )
    .join("\n");
}

export interface EjectOptions {
  skill?: boolean;
  force?: boolean;
}

/** Copies a built-in agent (or skill) into the repo's `.claude/` folder; from then on the repo's version wins. */
export function runEject(cwd: string, name: string, options: EjectOptions = {}): CommandResult {
  const repoRoot = findRepoRoot(cwd);
  const agentName = resolveRole(name);
  const agentText = options.skill ? undefined : AGENT_FILES[agentName];
  const skill = agentText ? undefined : BUILTIN_SKILLS[name];
  if (!agentText && !skill) {
    throw new CliError(`No built-in agent or skill named "${name}". Try: owl doctor`);
  }
  const target = agentText
    ? join(repoRoot, ".claude", "agents", `${agentName}.md`)
    : join(repoRoot, ".claude", "skills", name, "SKILL.md");
  if (existsSync(target) && !options.force) {
    throw new CliError(
      `${target.replace(`${repoRoot}/`, "")} already exists, so the repo's version is already in use. Use --force to overwrite it.`,
    );
  }
  mkdirSync(join(target, ".."), { recursive: true });
  writeFileSync(target, agentText ?? skill?.text ?? "");
  const rel = target.replace(`${repoRoot}/`, "");
  const kind = agentText ? "agent" : "skill";
  return ok(
    `Copied the built-in ${kind} ${agentText ? agentName : name} to ${rel}. Edit it; the repo's version now wins. Commit it so the team shares it.`,
    { kind, name: agentText ? agentName : name, file: rel },
  );
}
