import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { CONTENT } from "./generated.js";

export const MODEL_TIERS = ["opus", "sonnet", "haiku"] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

export interface AgentDef {
  name: string;
  description: string;
  model: ModelTier;
  tools: string[];
  /** The router may not go below or above these tiers for this agent ("QA: never Opus"). */
  floor?: ModelTier;
  ceiling?: ModelTier;
  /** Always use `model`; the router never changes it. */
  lock?: boolean;
  /** The agent's instructions: the body of its Markdown file. */
  prompt: string;
}

export interface SkillDef {
  name: string;
  description: string;
  /** The whole SKILL.md, as Claude Code reads it. */
  text: string;
}

/** Splits `---` frontmatter from the body. */
export function parseFrontmatter(text: string): { data: Record<string, unknown>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!match) return { data: {}, body: text };
  return {
    data: (parse(match[1] ?? "") ?? {}) as Record<string, unknown>,
    body: (match[2] ?? "").trim(),
  };
}

/** `Read, Bash(git diff*)` to a list, keeping commas inside parentheses. */
export function splitTools(text: string): string[] {
  return text
    .split(/,\s*(?![^(]*\))/)
    .map((t) => t.trim())
    .filter(Boolean);
}

const isTier = (v: unknown): v is ModelTier =>
  typeof v === "string" && (MODEL_TIERS as readonly string[]).includes(v);

export function parseAgent(text: string): AgentDef {
  const { data, body } = parseFrontmatter(text);
  return {
    name: String(data["name"] ?? ""),
    description: String(data["description"] ?? ""),
    model: String(data["model"] ?? "sonnet") as ModelTier,
    tools: splitTools(String(data["tools"] ?? "")),
    ...(isTier(data["floor"]) && { floor: data["floor"] }),
    ...(isTier(data["ceiling"]) && { ceiling: data["ceiling"] }),
    ...(data["lock"] === true && { lock: true }),
    prompt: body,
  };
}

export function parseSkill(text: string): SkillDef {
  const { data } = parseFrontmatter(text);
  return { name: String(data["name"] ?? ""), description: String(data["description"] ?? ""), text };
}

/** The eight built-in agents, by name. The repo's and the user's own definitions win over these (P2.02). */
export const BUILTIN_AGENTS: Readonly<Record<string, AgentDef>> = Object.fromEntries(
  Object.entries(CONTENT.agents).map(([name, text]) => [name, parseAgent(text)]),
);

/** The twenty built-in skills plus one per stack pack, by name. */
export const BUILTIN_SKILLS: Readonly<Record<string, SkillDef>> = Object.fromEntries([
  ...Object.entries(CONTENT.skills).map(([name, text]) => [name, parseSkill(text)] as const),
  ...Object.values(CONTENT.stacks).map((s) => {
    const skill = parseSkill(s.skill);
    return [skill.name, skill] as const;
  }),
]);

/** Pipeline roles that are not an agent's own name. Until the plan assigns frontend or backend work, `developer` is the backend developer. */
export const ROLE_ALIASES: Readonly<Record<string, string>> = {
  developer: "backend-dev",
  dev: "backend-dev",
};

export const resolveRole = (role: string): string => ROLE_ALIASES[role] ?? role;

/** Built-in pipelines by name. A repo's `.nestwork/pipelines/<name>.yaml` takes precedence. */
export const BUILTIN_PIPELINES: Readonly<Record<string, string>> = CONTENT.pipelines;

/** Built-in step prompts by file name. A repo's `.nestwork/prompts/<file>` takes precedence. */
export const BUILTIN_PROMPTS: Readonly<Record<string, string>> = CONTENT.prompts;

export const QUICK_PIPELINE_YAML = CONTENT.pipelines["quick"];

export interface StackPack {
  id: string;
  name: string;
  skill: string;
  detect: { file: string; contains?: string }[];
}

export const STACK_PACKS: readonly StackPack[] = Object.values(CONTENT.stacks).map(
  (s) => parse(s.yaml) as StackPack,
);

/**
 * Stacks the repo uses. `read` returns a file's text, or undefined when the file is missing.
 * A pack matches when any one of its rules matches.
 */
export function detectStacks(read: (file: string) => string | undefined): StackPack[] {
  return STACK_PACKS.filter((pack) =>
    pack.detect.some((rule) => {
      const text = read(rule.file);
      return (
        text !== undefined &&
        (!rule.contains || text.toLowerCase().includes(rule.contains.toLowerCase()))
      );
    }),
  );
}

/** The JSON for `claude --agents`: the named built-in agents, under the names a pipeline calls them. */
export function agentsJson(roles: readonly string[]): string {
  const out: Record<
    string,
    { description: string; prompt: string; tools: string[]; model: ModelTier }
  > = {};
  for (const role of roles) {
    const agent = BUILTIN_AGENTS[resolveRole(role)];
    if (agent)
      out[role] = {
        description: agent.description,
        prompt: agent.prompt,
        tools: agent.tools,
        model: agent.model,
      };
  }
  return JSON.stringify(out);
}

/**
 * Writes the named skills as a Claude Code plugin folder, for `claude --plugin-dir`, so nothing is
 * written into the developer's own repo. Returns the folder.
 */
export function materializePlugin(dir: string, skills: readonly string[]): string {
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(dir, ".claude-plugin", "plugin.json"),
    JSON.stringify(
      { name: "nestwork-library", version: "0.0.0", description: "Nestwork's built-in skills" },
      null,
      2,
    ),
  );
  for (const name of skills) {
    const skill = BUILTIN_SKILLS[name];
    if (!skill) continue;
    mkdirSync(join(dir, "skills", name), { recursive: true });
    writeFileSync(join(dir, "skills", name, "SKILL.md"), skill.text);
  }
  return dir;
}

/** The raw Markdown of each built-in agent, for `owl eject`. */
export const AGENT_FILES: Readonly<Record<string, string>> = CONTENT.agents;
