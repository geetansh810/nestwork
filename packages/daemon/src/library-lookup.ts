import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  BUILTIN_AGENTS,
  BUILTIN_SKILLS,
  MODEL_TIERS,
  detectStacks,
  parseAgent,
  parseSkill,
  resolveRole,
  STACK_PACKS,
  type AgentDef,
} from "@nestwork/library";
import { NESTWORK_DIR } from "@nestwork/core";
import { organisationDir } from "./organisation/repo.js";

export type Source = "repo" | "user" | "team" | "built-in";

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
  /** Hash of the file the definition came from, so a run can say which version it used. */
  hash?: string;
  /** Set when the file is broken and the last good version was used instead. */
  problem?: string;
}

const hashOf = (text: string) => createHash("sha1").update(text).digest("hex").slice(0, 12);

/** What is wrong with an agent definition, or undefined when it is usable. */
export function validateAgent(def: AgentDef): string | undefined {
  if (!def.name) return "missing name in the frontmatter";
  if (!def.description) return "missing description in the frontmatter";
  if (!(MODEL_TIERS as readonly string[]).includes(def.model))
    return `unknown model "${def.model}" (use opus, sonnet or haiku)`;
  if (def.tools.length === 0) return "no tools listed";
  if (!def.prompt) return "empty instructions";
  return undefined;
}

/** The last version of each file that was valid, so a broken edit never takes an agent away. */
const lastGood = new Map<string, { hash: string; def: AgentDef }>();

interface ReadAgent {
  def?: AgentDef;
  hash: string;
  error?: string;
}

export function readAgentFile(file: string): ReadAgent {
  const text = readFileSync(file, "utf8");
  const hash = hashOf(text);
  try {
    const def = parseAgent(text);
    const error = validateAgent(def);
    if (!error) {
      lastGood.set(file, { hash, def });
      return { def, hash };
    }
    return { hash, error };
  } catch (e) {
    return {
      hash,
      error: `cannot read the frontmatter: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`,
    };
  }
}

const userHome = (l: Lookup) => l.home ?? homedir();

const agentFile = (base: string, name: string) => join(base, ".claude", "agents", `${name}.md`);
/** The organisation's shared agents and skills, when its policy names a registry. */
const teamDir = (l: Lookup) => organisationDir(l.repoRoot, "registry");
const teamAgentFile = (l: Lookup, name: string) => join(teamDir(l), "agents", `${name}.md`);
const teamSkillFile = (l: Lookup, name: string) => join(teamDir(l), "skills", name, "SKILL.md");

const skillFile = (base: string, name: string) => join(base, ".claude", "skills", name, "SKILL.md");

/** The names a pipeline role may be filed under: its own, then the built-in it stands for. */
const candidates = (role: string) => [...new Set([role, resolveRole(role)])];

/**
 * Repo first, then the user's own, then the organisation's, then the built-in library, like `@ConditionalOnMissingBean`:
 * a team's definition always beats ours. Undefined when nothing has that role.
 */
export function resolveAgent(role: string, lookup: Lookup): ResolvedAgent | undefined {
  for (const name of candidates(role)) {
    for (const [source, file] of [
      ["repo", agentFile(lookup.repoRoot, name)],
      ["user", agentFile(userHome(lookup), name)],
      ["team", teamAgentFile(lookup, name)],
    ] as const) {
      if (!existsSync(file)) continue;
      const read = readAgentFile(file);
      if (read.def) return { name, source, file, def: read.def, hash: read.hash };
      // Broken edit: keep working with the last good version, or fall through to the next scope.
      const good = lastGood.get(file);
      if (good) {
        return {
          name,
          source,
          file,
          def: good.def,
          hash: good.hash,
          ...(read.error && { problem: read.error }),
        };
      }
    }
  }
  for (const name of candidates(role)) {
    const def = BUILTIN_AGENTS[name];
    if (def) return { name, source: "built-in", def, hash: hashOf(JSON.stringify(def)) };
  }
  return undefined;
}

export function skillSource(name: string, lookup: Lookup): Source | undefined {
  if (existsSync(skillFile(lookup.repoRoot, name))) return "repo";
  if (existsSync(skillFile(userHome(lookup), name))) return "user";
  if (existsSync(teamSkillFile(lookup, name))) return "team";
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
export function ensureLibraryPlugin(
  lookup: Lookup,
  { builtins = true }: { builtins?: boolean } = {},
): string {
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
  for (const [name, skill] of builtins ? Object.entries(BUILTIN_SKILLS) : []) {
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
  const teamSkills = join(teamDir(lookup), "skills");
  for (const name of existsSync(teamSkills) ? readdirSync(teamSkills) : []) {
    if (skillSource(name, lookup) !== "team") continue;
    mkdirSync(join(dir, "skills", name), { recursive: true });
    writeFileSync(
      join(dir, "skills", name, "SKILL.md"),
      readFileSync(teamSkillFile(lookup, name), "utf8"),
    );
  }
  return dir;
}

/** The `--agents` JSON for one resolved agent, whichever scope it came from. */
export function agentsJsonFor(
  agent: ResolvedAgent,
  model: string = agent.def.model,
  extraTools: readonly string[] = [],
): string {
  const { description, prompt } = agent.def;
  // An agent with no list of its own already has every tool; adding one would take the rest away.
  const tools = agent.def.tools?.length ? [...agent.def.tools, ...extraTools] : agent.def.tools;
  return JSON.stringify({ [agent.name]: { description, prompt, tools, model } });
}

export { parseSkill };

export interface LibraryProblem {
  file: string;
  error: string;
}

/** Every broken agent or skill file in the repo and the user's folders, for status and Owlly's face. */
export function libraryProblems(lookup: Lookup): LibraryProblem[] {
  const out: LibraryProblem[] = [];
  const own = listDefinitions(lookup.repoRoot, "agents", lookup.home);
  for (const [base, names] of [
    [lookup.repoRoot, own.repo],
    [userHome(lookup), own.user],
  ] as const) {
    for (const name of names) {
      const file = agentFile(base, name);
      if (existsSync(file)) {
        const { error } = readAgentFile(file);
        if (error)
          out.push({ file: file.replace(`${base}/`, base === lookup.repoRoot ? "" : "~/"), error });
      }
    }
  }
  const skills = listDefinitions(lookup.repoRoot, "skills", lookup.home);
  for (const [base, names] of [
    [lookup.repoRoot, skills.repo],
    [userHome(lookup), skills.user],
  ] as const) {
    for (const name of names) {
      const file = skillFile(base, name);
      if (!existsSync(file)) continue;
      try {
        const skill = parseSkill(readFileSync(file, "utf8"));
        if (!skill.name || !skill.description)
          out.push({
            file: file.replace(`${base}/`, base === lookup.repoRoot ? "" : "~/"),
            error: "missing name or description in the frontmatter",
          });
      } catch (e) {
        out.push({
          file: file.replace(`${base}/`, base === lookup.repoRoot ? "" : "~/"),
          error: `cannot read the frontmatter: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`,
        });
      }
    }
  }
  return out;
}
