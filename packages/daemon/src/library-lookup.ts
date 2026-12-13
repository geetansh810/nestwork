import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  BUILTIN_AGENTS,
  BUILTIN_SKILLS,
  detectStacks,
  parseAgent,
  parseSkill,
  resolveRole,
  STACK_PACKS,
  type AgentDef,
} from "@nestwork/library";
import { NESTWORK_DIR } from "@nestwork/core";

export type Source = "repo" | "user" | "built-in";

export interface Lookup {
  repoRoot: string;
  /** Where user-level agents and skills live; the developer's home by default. */
  home?: string;
}

export interface ResolvedAgent {
  /** The name Claude Code knows it by. */
  name: string;
  source: Source;
  /** The definition's file, for repo and user agents. */
  file?: string;
  def: AgentDef;
}

const userHome = (l: Lookup) => l.home ?? homedir();

const agentFile = (base: string, name: string) => join(base, ".claude", "agents", `${name}.md`);
const skillFile = (base: string, name: string) => join(base, ".claude", "skills", name, "SKILL.md");

/** The names a pipeline role may be filed under: its own, then the built-in it stands for. */
const candidates = (role: string) => [...new Set([role, resolveRole(role)])];

/**
 * Repo first, then the user's own, then the built-in library, like `@ConditionalOnMissingBean`:
 * a team's definition always beats ours. Undefined when nothing has that role.
 */
export function resolveAgent(role: string, lookup: Lookup): ResolvedAgent | undefined {
  for (const name of candidates(role)) {
    for (const [source, base] of [
      ["repo", lookup.repoRoot],
      ["user", userHome(lookup)],
    ] as const) {
      const file = agentFile(base, name);
      if (existsSync(file))
        return { name, source, file, def: parseAgent(readFileSync(file, "utf8")) };
    }
  }
  for (const name of candidates(role)) {
    const def = BUILTIN_AGENTS[name];
    if (def) return { name, source: "built-in", def };
  }
  return undefined;
}

export function skillSource(name: string, lookup: Lookup): Source | undefined {
  if (existsSync(skillFile(lookup.repoRoot, name))) return "repo";
  if (existsSync(skillFile(userHome(lookup), name))) return "user";
  return BUILTIN_SKILLS[name] ? "built-in" : undefined;
}

/** Roles a pipeline's agent steps use, in order, without repeats. */
export function rolesOf(steps: readonly { kind: string; role?: string | undefined }[]): string[] {
  return [...new Set(steps.flatMap((s) => (s.kind === "agent" && s.role ? [s.role] : [])))];
}

/** Names of the agent files in a folder, for `owl init` and `owl doctor`. */
export function listDefinitions(
  repoRoot: string,
  kind: "agents" | "skills",
  home?: string,
): { repo: string[]; user: string[] } {
  const names = (base: string) => {
    const dir = join(base, ".claude", kind);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((n) => !n.startsWith("."))
      .map((n) => n.replace(/\.md$/, ""))
      .sort();
  };
  return { repo: names(repoRoot), user: names(home ?? homedir()) };
}

/** Stack packs that match this repo's files. */
export function stacksOf(repoRoot: string) {
  return detectStacks((file) => {
    const path = join(repoRoot, file);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
  });
}

/**
 * The built-in skills this repo does not already define, as a plugin folder under
 * `.nestwork/cache/`, so nothing is written into the developer's own repo. Stack packs are
 * included only for stacks the repo uses. Returns the folder.
 */
export function ensureLibraryPlugin(lookup: Lookup): string {
  const dir = join(lookup.repoRoot, NESTWORK_DIR, "cache", "library-plugin");
  const stackSkills = new Set(STACK_PACKS.map((p) => p.skill));
  const wanted = new Set(stacksOf(lookup.repoRoot).map((p) => p.skill));
  rmSync(join(dir, "skills"), { recursive: true, force: true });
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(dir, ".claude-plugin", "plugin.json"),
    JSON.stringify({
      name: "nestwork",
      version: "0.0.0",
      description: "Nestwork's built-in skills",
    }),
  );
  for (const [name, skill] of Object.entries(BUILTIN_SKILLS)) {
    if (stackSkills.has(name) && !wanted.has(name)) continue;
    if (skillSource(name, lookup) !== "built-in") continue; // the repo's or the user's own wins
    mkdirSync(join(dir, "skills", name), { recursive: true });
    writeFileSync(join(dir, "skills", name, "SKILL.md"), skill.text);
  }
  // Runs read project settings only, so the developer's own user-level skills are handed over here.
  const own = listDefinitions(lookup.repoRoot, "skills", lookup.home);
  for (const name of own.user) {
    if (own.repo.includes(name)) continue;
    const file = skillFile(userHome(lookup), name);
    if (!existsSync(file)) continue;
    mkdirSync(join(dir, "skills", name), { recursive: true });
    writeFileSync(join(dir, "skills", name, "SKILL.md"), readFileSync(file, "utf8"));
  }
  return dir;
}

/** The `--agents` JSON for one resolved agent, whichever scope it came from. */
export function agentsJsonFor(agent: ResolvedAgent): string {
  const { description, prompt, tools, model } = agent.def;
  return JSON.stringify({ [agent.name]: { description, prompt, tools, model } });
}

export { parseSkill };
