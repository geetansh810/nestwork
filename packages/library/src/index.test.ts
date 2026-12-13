import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_AGENTS,
  BUILTIN_PIPELINES,
  BUILTIN_PROMPTS,
  BUILTIN_SKILLS,
  MODEL_TIERS,
  STACK_PACKS,
  agentsJson,
  detectStacks,
  materializePlugin,
  parseFrontmatter,
  resolveRole,
  splitTools,
} from "./index.js";

const AGENT_NAMES = [
  "architect",
  "backend-dev",
  "frontend-dev",
  "git",
  "qa",
  "reviewer",
  "spec-writer",
  "ui-designer",
];
const SKILL_NAMES = [
  "acceptance-criteria",
  "api-design",
  "commit-runbook",
  "conventional-commits",
  "journal-entry",
  "manual-test-script",
  "open-pr",
  "plan-and-split",
  "plan-review",
  "pre-commit-hygiene",
  "project-map",
  "repo-onboarding",
  "review-checklist",
  "run-and-triage",
  "safe-db-migration",
  "safe-rebase",
  "security-checklist",
  "task-summary",
  "ui-component",
  "write-tests",
];

describe("built-in agents", () => {
  it("are the eight in the product spec", () => {
    expect(Object.keys(BUILTIN_AGENTS).sort()).toEqual(AGENT_NAMES);
  });

  it.each(AGENT_NAMES)("%s has a name, description, model, tools and instructions", (name) => {
    const agent = BUILTIN_AGENTS[name];
    expect(agent?.name).toBe(name);
    expect(agent?.description.length).toBeGreaterThan(20);
    expect(MODEL_TIERS).toContain(agent?.model);
    expect(agent?.tools.length).toBeGreaterThan(0);
    expect(agent?.prompt.length).toBeGreaterThan(80);
  });

  it("the reviewer and architect cannot edit files, and only the git agent touches git history", () => {
    for (const name of ["architect", "reviewer"]) {
      const tools = BUILTIN_AGENTS[name]?.tools ?? [];
      expect(
        tools.filter((t) => ["Edit", "Write", "NotebookEdit"].includes(t)),
        name,
      ).toEqual([]);
    }
    for (const [name, agent] of Object.entries(BUILTIN_AGENTS)) {
      const mutating = agent.tools.filter((t) =>
        /git (add|commit|rebase|checkout|push|reset)/.test(t),
      );
      expect(mutating.length > 0, name).toBe(name === "git");
    }
    expect(
      Object.values(BUILTIN_AGENTS)
        .flatMap((a) => a.tools)
        .filter((t) => t.includes("push")),
    ).toEqual([]);
  });

  it("the git agent runs on haiku and the planners and reviewers on opus, as the spec says", () => {
    expect(BUILTIN_AGENTS["git"]?.model).toBe("haiku");
    expect(BUILTIN_AGENTS["architect"]?.model).toBe("opus");
    expect(BUILTIN_AGENTS["reviewer"]?.model).toBe("opus");
  });
});

describe("built-in skills", () => {
  it("are the twenty in the product spec, plus one per stack pack", () => {
    const base = Object.keys(BUILTIN_SKILLS)
      .filter((n) => !n.startsWith("stack-"))
      .sort();
    expect(base).toEqual(SKILL_NAMES);
    expect(
      Object.keys(BUILTIN_SKILLS)
        .filter((n) => n.startsWith("stack-"))
        .sort(),
    ).toEqual(STACK_PACKS.map((p) => p.skill).sort());
  });

  it.each(Object.keys(BUILTIN_SKILLS))("%s is a valid Claude Code skill file", (name) => {
    const skill = BUILTIN_SKILLS[name];
    expect(skill?.name).toBe(name);
    expect(skill?.description.length).toBeGreaterThan(10);
    expect(skill?.text.split("\n").length).toBeGreaterThan(5);
  });

  it("every skill an agent says to load exists", () => {
    for (const [name, agent] of Object.entries(BUILTIN_AGENTS)) {
      for (const [, skill] of agent.prompt.matchAll(/`([a-z-]+)`(?= skill| and| skills|[,.])/g)) {
        if (SKILL_NAMES.includes(skill ?? "") || BUILTIN_SKILLS[skill ?? ""]) continue;
        expect.soft(["Read", "Files"], `${name} mentions ${skill}`).toContain(skill);
      }
    }
  });
});

describe("stack packs", () => {
  const files = (map: Record<string, string>) => (f: string) => map[f];
  it("detects the stacks of typical repos", () => {
    expect(
      detectStacks(files({ "package.json": '{"dependencies":{"next":"1","react":"1"}}' })).map(
        (p) => p.id,
      ),
    ).toContain("react-next");
    expect(
      detectStacks(files({ "package.json": '{"dependencies":{"express":"4"}}' })).map((p) => p.id),
    ).toEqual(["node-express"]);
    expect(
      detectStacks(files({ "pom.xml": "<artifactId>spring-boot-starter</artifactId>" })).map(
        (p) => p.id,
      ),
    ).toEqual(["spring-boot"]);
    expect(detectStacks(files({ "go.mod": "module x" })).map((p) => p.id)).toEqual(["go"]);
    expect(detectStacks(files({ "manage.py": "#!/usr/bin/env python" })).map((p) => p.id)).toEqual([
      "python",
    ]);
  });
  it("detects nothing in an empty repo", () => {
    expect(detectStacks(() => undefined)).toEqual([]);
  });
});

describe("pipelines and prompts", () => {
  it("ship quick, feature, bugfix and hotfix", () => {
    expect(Object.keys(BUILTIN_PIPELINES).sort()).toEqual(["bugfix", "feature", "hotfix", "quick"]);
  });
  it("name a prompt file that exists for every agent step", () => {
    for (const [name, yaml] of Object.entries(BUILTIN_PIPELINES)) {
      for (const [, file] of yaml.matchAll(/promptFile: (\S+)/g)) {
        expect(BUILTIN_PROMPTS[file ?? ""], `${name}: ${file}`).toBeTruthy();
      }
    }
  });
  it("use only roles the library has", () => {
    for (const [name, yaml] of Object.entries(BUILTIN_PIPELINES)) {
      for (const [, role] of yaml.matchAll(/^\s+role: (\S+)/gm)) {
        if (name === "quick" && ["architect", "dev", "writer"].includes(role ?? "")) continue;
        expect(BUILTIN_AGENTS[resolveRole(role ?? "")], `${name}: ${role}`).toBeDefined();
      }
    }
  });
});

describe("agentsJson", () => {
  it("builds the --agents object under the pipeline's role names", () => {
    const parsed = JSON.parse(agentsJson(["architect", "developer"])) as Record<
      string,
      { model: string; tools: string[]; prompt: string }
    >;
    expect(Object.keys(parsed)).toEqual(["architect", "developer"]);
    expect(parsed["developer"]?.prompt).toContain("server side");
    expect(parsed["architect"]?.model).toBe("opus");
  });
  it("skips roles it does not have", () => {
    expect(agentsJson(["nobody"])).toBe("{}");
  });
});

describe("materializePlugin", () => {
  it("writes the skills as a plugin folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "nw-plugin-"));
    try {
      materializePlugin(dir, ["write-tests", "stack-go"]);
      expect(readFileSync(join(dir, "skills", "write-tests", "SKILL.md"), "utf8")).toContain(
        "name: write-tests",
      );
      expect(
        JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8")).name,
      ).toBe("nestwork-library");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("parsing helpers", () => {
  it("splits tools without cutting commas inside parentheses", () => {
    expect(splitTools("Read, Bash(git diff*), Edit")).toEqual(["Read", "Bash(git diff*)", "Edit"]);
  });
  it("reads frontmatter and body", () => {
    expect(parseFrontmatter("---\na: 1\n---\nhello\n")).toEqual({ data: { a: 1 }, body: "hello" });
    expect(parseFrontmatter("no frontmatter").body).toBe("no frontmatter");
  });
});
