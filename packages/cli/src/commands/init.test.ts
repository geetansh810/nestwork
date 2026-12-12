import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTempRepo, type TempRepo } from "@nestwork/testkit";
import { loadConfig } from "@nestwork/core";
import { detectGates, formatInitReport, NotAGitRepoError, runInit } from "./init.js";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

function snapshotFiles(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of [".gitignore", ".nestwork/config.yaml"]) {
    out[name] = readFileSync(join(dir, name), "utf8");
  }
  return out;
}

describe("owl init", () => {
  it("creates .nestwork, config and git-ignore lines", () => {
    repo = createTempRepo({ remote: true });
    repo.write(
      "CLAUDE.md",
      "- Test: `pnpm test`\n- Lint and types: `pnpm lint && pnpm typecheck`\n",
    );
    repo.write(".claude/agents/fe-dev.md", "x");

    const report = runInit(repo.dir);

    expect(report.created).toBe(true);
    expect(report.base).toBe("origin/main");
    expect(report.agents).toEqual(["fe-dev.md"]);
    expect(readdirSync(join(repo.dir, ".nestwork"))).toContain("config.yaml");
    expect(readFileSync(join(repo.dir, ".gitignore"), "utf8")).toContain(".nestwork/state.db*");
    const config = loadConfig(repo.dir);
    expect(config.gates).toEqual({
      test: "pnpm test",
      lint: "pnpm lint",
      types: "pnpm typecheck",
    });
  });

  it("changes nothing when run twice", () => {
    repo = createTempRepo();
    runInit(repo.dir);
    const first = snapshotFiles(repo.dir);

    const second = runInit(repo.dir);

    expect(second.created).toBe(false);
    expect(second.gitignoreAdded).toEqual([]);
    expect(snapshotFiles(repo.dir)).toEqual(first);
    expect(formatInitReport(second)).toContain("Nothing changed");
  });

  it("falls back to main without a remote", () => {
    repo = createTempRepo();
    expect(runInit(repo.dir).base).toBe("main");
  });

  it("refuses outside a git repo", () => {
    expect(() => runInit("/")).toThrow(NotAGitRepoError);
  });
});

describe("detectGates", () => {
  it("reads labelled commands", () => {
    expect(detectGates("- Test: `vitest run`")).toEqual({ test: "vitest run" });
  });
  it("ignores text without commands", () => {
    expect(detectGates("nothing here")).toEqual({});
  });
});
