import { mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agentsJsonFor,
  ensureLibraryPlugin,
  listDefinitions,
  resolveAgent,
  rolesOf,
  skillSource,
  libraryProblems,
  validateAgent,
} from "./library-lookup.js";

let root: string;
let home: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nw-lookup-repo-"));
  home = mkdtempSync(join(tmpdir(), "nw-lookup-home-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

const agentFile = (base: string, name: string, body: string) => {
  mkdirSync(join(base, ".claude", "agents"), { recursive: true });
  writeFileSync(
    join(base, ".claude", "agents", `${name}.md`),
    `---\nname: ${name}\ndescription: "mine"\nmodel: haiku\ntools: Read\n---\n${body}\n`,
  );
};
const skillFile = (base: string, name: string, body = "body") => {
  mkdirSync(join(base, ".claude", "skills", name), { recursive: true });
  writeFileSync(
    join(base, ".claude", "skills", name, "SKILL.md"),
    `---\nname: ${name}\ndescription: "mine"\n---\n${body}\n`,
  );
};

describe("resolveAgent", () => {
  it("falls back to the built-in library", () => {
    const agent = resolveAgent("qa", { repoRoot: root, home });
    expect(agent).toMatchObject({ name: "qa", source: "built-in" });
    expect(agent?.def.model).toBe("sonnet");
  });

  it("prefers the user's own over the built-in, and the repo's over both", () => {
    agentFile(home, "qa", "user qa");
    expect(resolveAgent("qa", { repoRoot: root, home })).toMatchObject({ source: "user" });
    agentFile(root, "qa", "repo qa");
    const agent = resolveAgent("qa", { repoRoot: root, home });
    expect(agent).toMatchObject({ source: "repo", file: join(root, ".claude", "agents", "qa.md") });
    expect(agent?.def.prompt).toBe("repo qa");
    expect(agent?.def.model).toBe("haiku");
  });

  it("a role alias finds the repo's agent filed under either name", () => {
    expect(resolveAgent("developer", { repoRoot: root, home })).toMatchObject({
      name: "backend-dev",
      source: "built-in",
    });
    agentFile(root, "backend-dev", "mine");
    expect(resolveAgent("developer", { repoRoot: root, home })).toMatchObject({
      name: "backend-dev",
      source: "repo",
    });
    agentFile(root, "developer", "exact");
    expect(resolveAgent("developer", { repoRoot: root, home })).toMatchObject({
      name: "developer",
      source: "repo",
    });
  });

  it("is undefined for a role nothing defines", () => {
    expect(resolveAgent("wizard", { repoRoot: root, home })).toBeUndefined();
  });

  it("builds the --agents JSON under the name Claude Code will use", () => {
    const agent = resolveAgent("architect", { repoRoot: root, home });
    const parsed = JSON.parse(agentsJsonFor(agent as NonNullable<typeof agent>)) as Record<
      string,
      { model: string; tools: string[] }
    >;
    expect(Object.keys(parsed)).toEqual(["architect"]);
    expect(parsed["architect"]?.model).toBe("opus");
    expect(parsed["architect"]?.tools).toContain("Skill");
  });
});

describe("skills", () => {
  it("reports where each skill comes from", () => {
    expect(skillSource("write-tests", { repoRoot: root, home })).toBe("built-in");
    skillFile(home, "write-tests");
    expect(skillSource("write-tests", { repoRoot: root, home })).toBe("user");
    skillFile(root, "write-tests");
    expect(skillSource("write-tests", { repoRoot: root, home })).toBe("repo");
    expect(skillSource("nonsense", { repoRoot: root, home })).toBeUndefined();
  });

  it("the library plugin leaves out skills the repo defines, and includes the user's own", () => {
    skillFile(root, "write-tests", "REPO VERSION");
    skillFile(home, "my-personal-skill", "personal");
    const dir = ensureLibraryPlugin({ repoRoot: root, home });
    expect(existsSync(join(dir, "skills", "write-tests"))).toBe(false);
    expect(existsSync(join(dir, "skills", "plan-and-split", "SKILL.md"))).toBe(true);
    expect(readFileSync(join(dir, "skills", "my-personal-skill", "SKILL.md"), "utf8")).toContain(
      "personal",
    );
    expect(dir).toBe(join(root, ".nestwork", "cache", "library-plugin"));
  });

  it("adds a stack pack only for a stack the repo uses", () => {
    expect(
      existsSync(join(ensureLibraryPlugin({ repoRoot: root, home }), "skills", "stack-go")),
    ).toBe(false);
    writeFileSync(join(root, "go.mod"), "module x\n");
    const dir = ensureLibraryPlugin({ repoRoot: root, home });
    expect(existsSync(join(dir, "skills", "stack-go", "SKILL.md"))).toBe(true);
    expect(existsSync(join(dir, "skills", "stack-react-next"))).toBe(false);
  });
});

describe("listings", () => {
  it("lists the repo's and the user's definitions", () => {
    agentFile(root, "qa", "x");
    agentFile(home, "mine", "y");
    expect(listDefinitions(root, "agents", home)).toEqual({ repo: ["qa"], user: ["mine"] });
  });
  it("collects the roles of a pipeline's agent steps once each", () => {
    expect(
      rolesOf([
        { kind: "agent", role: "qa" },
        { kind: "gates" },
        { kind: "agent", role: "qa" },
        { kind: "agent", role: "git" },
      ]),
    ).toEqual(["qa", "git"]);
  });
});

describe("a broken edit", () => {
  const broken = (base: string, name: string, extra = "") => {
    mkdirSync(join(base, ".claude", "agents"), { recursive: true });
    writeFileSync(
      join(base, ".claude", "agents", `${name}.md`),
      `---\nname: ${name}\n${extra}\n---\nbody\n`,
    );
  };

  it("keeps the last good version in use and reports the problem", () => {
    agentFile(root, "qa", "good version");
    const first = resolveAgent("qa", { repoRoot: root, home });
    expect(first?.def.prompt).toBe("good version");
    expect(first?.hash).toHaveLength(12);

    broken(root, "qa", "model: gpt-9");
    const after = resolveAgent("qa", { repoRoot: root, home });
    expect(after?.source).toBe("repo");
    expect(after?.def.prompt).toBe("good version");
    expect(after?.hash).toBe(first?.hash);
    expect(after?.problem).toMatch(/missing description|unknown model/);
    expect(libraryProblems({ repoRoot: root, home }).map((p) => p.file)).toEqual([
      ".claude/agents/qa.md",
    ]);
  });

  it("falls through to the next scope when a file never was valid", () => {
    broken(root, "qa", "model: nope");
    expect(resolveAgent("qa", { repoRoot: root, home })).toMatchObject({ source: "built-in" });
  });

  it("a new valid version replaces the old one and has a new hash", () => {
    agentFile(root, "reviewer", "v1");
    const v1 = resolveAgent("reviewer", { repoRoot: root, home });
    agentFile(root, "reviewer", "v2");
    const v2 = resolveAgent("reviewer", { repoRoot: root, home });
    expect(v2?.def.prompt).toBe("v2");
    expect(v2?.hash).not.toBe(v1?.hash);
    expect(libraryProblems({ repoRoot: root, home })).toEqual([]);
  });

  it("validateAgent names what is wrong", () => {
    expect(
      validateAgent({ name: "", description: "d", model: "opus", tools: ["Read"], prompt: "p" }),
    ).toMatch(/name/);
    expect(
      validateAgent({ name: "a", description: "d", model: "opus", tools: [], prompt: "p" }),
    ).toMatch(/tools/);
    expect(
      validateAgent({ name: "a", description: "d", model: "opus", tools: ["Read"], prompt: "p" }),
    ).toBeUndefined();
  });
});
