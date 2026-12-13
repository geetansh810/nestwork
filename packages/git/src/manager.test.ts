import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTempRepo, type TempRepo } from "@nestwork/testkit";
import { GitManager, listWorktreeSlugs, type Emit } from "./manager.js";

let repo: TempRepo;
let emitted: { type: string; data: Record<string, unknown> }[];
let manager: GitManager;
const extraDirs: string[] = [];

const emit: Emit = (type, data) => emitted.push({ type, data });

beforeEach(() => {
  emitted = [];
  repo = createTempRepo({ remote: true });
  repo.write("src/x.ts", "export const x = 1;\n");
  repo.write("CLAUDE.md", "rules v1\n");
  repo.commit("add files");
  repo.git("push", "-q", "origin", "main");
  manager = new GitManager(repo.dir, { base: "origin/main", copyUncommitted: true }, emit);
});
afterEach(() => {
  repo.cleanup();
  for (const dir of extraDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Pushes a commit to origin from a second clone, as a teammate would. */
function pushUpstream(file: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "nw-clone-"));
  extraDirs.push(dir);
  const run = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
  execFileSync("git", ["clone", "-q", repo.remote ?? "", dir]);
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), content);
  run("add", "-A");
  run("commit", "-q", "-m", `change ${file}`);
  run("push", "-q", "origin", "main");
  return run("rev-parse", "HEAD");
}

describe("fetchBase", () => {
  it("fetches the new base without touching the developer's checkout", async () => {
    repo.write("src/x.ts", "export const x = 'dirty';\n");
    const headBefore = repo.git("rev-parse", "HEAD");
    const upstream = pushUpstream("src/y.ts", "y\n");

    const result = await manager.fetchBase();

    expect(result).toMatchObject({ ref: "origin/main", sha: upstream, stale: false });
    expect(repo.git("rev-parse", "HEAD")).toBe(headBefore);
    expect(repo.git("rev-parse", "main")).toBe(headBefore);
    expect(readFileSync(join(repo.dir, "src/x.ts"), "utf8")).toContain("dirty");
    expect(existsSync(join(repo.dir, "src/y.ts"))).toBe(false);
    expect(emitted.at(-1)).toMatchObject({ type: "git.fetched", data: { stale: false } });
  });

  it("falls back to the local base and marks it stale when offline", async () => {
    const before = repo.git("rev-parse", "origin/main");
    repo.git("remote", "set-url", "origin", join(repo.dir, "does-not-exist.git"));

    const result = await manager.fetchBase();

    expect(result).toMatchObject({ sha: before, stale: true });
    expect(result.error).toBeTruthy();
    expect(emitted.at(-1)).toMatchObject({ type: "git.fetched", data: { stale: true } });
  });

  it("works for a repo with only a local base branch", async () => {
    const local = new GitManager(repo.dir, { base: "main", copyUncommitted: true }, emit);
    expect(await local.fetchBase()).toMatchObject({ ref: "main", stale: false });
  });
});

describe("createWorktree", () => {
  it("branches from the fetched base and leaves the main folder alone", async () => {
    repo.write("notes.txt", "dirty main\n");
    const base = pushUpstream("src/y.ts", "y\n");
    await manager.fetchBase();

    const info = await manager.createWorktree({ slug: "dark-mode", track: "feature" });

    expect(info).toMatchObject({
      branch: "feat/dark-mode",
      baseSha: base,
      path: ".nestwork/wt/dark-mode",
    });
    expect(existsSync(join(repo.dir, info.path, "src/y.ts"))).toBe(true);
    expect(repo.git("branch", "--show-current")).toBe("main");
    expect(readFileSync(join(repo.dir, "notes.txt"), "utf8")).toBe("dirty main\n");
    expect(existsSync(join(repo.dir, info.path, "notes.txt"))).toBe(false);
    expect(listWorktreeSlugs(repo.dir)).toEqual(["dark-mode"]);
  });

  it("copies uncommitted CLAUDE.md and .claude files, and records them", async () => {
    repo.write("CLAUDE.md", "rules v2 (uncommitted)\n");
    repo.write(".claude/agents/new.md", "agent\n");
    const info = await manager.createWorktree({ slug: "a", track: "bugfix" });

    const wt = join(repo.dir, info.path);
    expect(readFileSync(join(wt, "CLAUDE.md"), "utf8")).toContain("v2");
    expect(existsSync(join(wt, ".claude/agents/new.md"))).toBe(true);
    expect(info.copied.map((c) => [c.path, c.inBase]).sort()).toEqual([
      [".claude/agents/new.md", false],
      ["CLAUDE.md", true],
    ]);
  });

  it("copies nothing when the config switches it off", async () => {
    repo.write("CLAUDE.md", "changed\n");
    const off = new GitManager(repo.dir, { base: "origin/main", copyUncommitted: false });
    const info = await off.createWorktree({ slug: "b", track: "quick" });
    expect(info.copied).toEqual([]);
    expect(readFileSync(join(repo.dir, info.path, "CLAUDE.md"), "utf8")).toBe("rules v1\n");
  });

  it("restores the copied files before a commit, but keeps ones the agent edited", async () => {
    repo.write("CLAUDE.md", "rules v2 (uncommitted)\n");
    repo.write(".claude/agents/new.md", "agent\n");
    repo.write(".claude/agents/edited.md", "agent\n");
    const info = await manager.createWorktree({ slug: "c", track: "feature" });
    const wt = join(repo.dir, info.path);
    writeFileSync(join(wt, ".claude/agents/edited.md"), "agent, changed by the task\n");

    const result = await manager.restoreCopiedFiles("c");

    expect(result.restored.sort()).toEqual([".claude/agents/new.md", "CLAUDE.md"]);
    expect(result.kept).toEqual([".claude/agents/edited.md"]);
    expect(readFileSync(join(wt, "CLAUDE.md"), "utf8")).toBe("rules v1\n");
    expect(existsSync(join(wt, ".claude/agents/new.md"))).toBe(false);
    expect(readFileSync(join(wt, ".claude/agents/edited.md"), "utf8")).toContain(
      "changed by the task",
    );
  });

  it("removes a worktree", async () => {
    const info = await manager.createWorktree({ slug: "gone", track: "quick" });
    await manager.removeWorktree("gone");
    expect(existsSync(join(repo.dir, info.path))).toBe(false);
    expect(listWorktreeSlugs(repo.dir)).toEqual([]);
  });
});

describe("checkpoints", () => {
  const headOf = (path: string) =>
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: path, encoding: "utf8" }).trim();

  it("saves the worktree under refs/nestwork without moving the branch", async () => {
    const info = await manager.createWorktree({ slug: "cp", track: "feature" });
    const wt = join(repo.dir, info.path);
    writeFileSync(join(wt, "a.txt"), "one\n");

    const commit = await manager.checkpoint("cp", 1);

    expect(repo.git("rev-parse", "refs/nestwork/cp/1")).toBe(commit);
    expect(headOf(wt)).toBe(info.baseSha);
    expect(repo.git("show", `${commit}:a.txt`)).toBe("one");
    expect(emitted.at(-1)).toMatchObject({ type: "git.checkpoint" });
  });

  it("undo goes back one checkpoint, then to the base", async () => {
    const info = await manager.createWorktree({ slug: "cp", track: "feature" });
    const wt = join(repo.dir, info.path);

    writeFileSync(join(wt, "a.txt"), "one\n");
    await manager.checkpoint("cp", 1);
    writeFileSync(join(wt, "a.txt"), "two\n");
    writeFileSync(join(wt, "b.txt"), "new\n");
    await manager.checkpoint("cp", 2);

    expect(await manager.undo("cp")).toEqual({ restoredTo: 1 });
    expect(readFileSync(join(wt, "a.txt"), "utf8")).toBe("one\n");
    expect(existsSync(join(wt, "b.txt"))).toBe(false);
    expect((await manager.checkpoints("cp")).map((c) => c.n)).toEqual([1]);
    expect(headOf(wt)).toBe(info.baseSha);

    expect(await manager.undo("cp")).toEqual({ restoredTo: "base" });
    expect(existsSync(join(wt, "a.txt"))).toBe(false);
    await expect(manager.undo("cp")).rejects.toThrow(/No checkpoint/);
  });
});

describe("syncUncommitted", () => {
  it("brings later edits to CLAUDE.md and .claude files into a live worktree, but not over the task's own edits", async () => {
    const info = await manager.createWorktree({ slug: "sy", track: "feature" });
    const wt = join(repo.dir, info.path);
    expect(await manager.syncUncommitted("sy")).toEqual([]);

    repo.write("CLAUDE.md", "rules v3 (edited while the task runs)\n");
    repo.write(".claude/agents/late.md", "late agent\n");
    expect((await manager.syncUncommitted("sy")).sort()).toEqual([
      ".claude/agents/late.md",
      "CLAUDE.md",
    ]);
    expect(readFileSync(join(wt, "CLAUDE.md"), "utf8")).toContain("v3");
    expect(existsSync(join(wt, ".claude/agents/late.md"))).toBe(true);

    writeFileSync(join(wt, "CLAUDE.md"), "the task changed this itself\n");
    repo.write("CLAUDE.md", "rules v4\n");
    expect(await manager.syncUncommitted("sy")).toEqual([]);
    expect(readFileSync(join(wt, "CLAUDE.md"), "utf8")).toContain("the task changed");
  });
});

describe("diffAgainstBase", () => {
  it("returns changes against the base and untracked files", async () => {
    const info = await manager.createWorktree({ slug: "df", track: "feature" });
    const wt = join(repo.dir, info.path);
    writeFileSync(join(wt, "src/x.ts"), "export const x = 'changed';\n");
    writeFileSync(join(wt, "fresh.txt"), "hello\n");
    const { diff, untracked } = await manager.diffAgainstBase("df");
    expect(diff).toContain("+export const x = 'changed';");
    expect(diff).toContain("-export const x = 1;");
    expect(untracked).toEqual([{ path: "fresh.txt", text: "hello\n" }]);
  });
});

describe("drift", () => {
  it("reports the files a task touches that the base has since changed", async () => {
    await manager.createWorktree({ slug: "d", track: "feature" });
    pushUpstream("src/x.ts", "export const x = 2;\n");
    await manager.fetchBase();

    const result = await manager.drift("d", ["src/x.ts"]);

    expect(result.drifted).toBe(true);
    expect(result.files).toEqual(["src/x.ts"]);
    expect(emitted.at(-1)).toMatchObject({ type: "git.drift", data: { slug: "d" } });
  });

  it("counts files changed in the worktree as touched", async () => {
    const info = await manager.createWorktree({ slug: "e", track: "feature" });
    writeFileSync(join(repo.dir, info.path, "src/x.ts"), "export const x = 'mine';\n");
    pushUpstream("src/x.ts", "export const x = 2;\n");
    await manager.fetchBase();
    expect((await manager.drift("e")).files).toEqual(["src/x.ts"]);
  });

  it("ignores upstream changes to files the task does not touch", async () => {
    await manager.createWorktree({ slug: "f", track: "feature" });
    pushUpstream("docs/other.md", "other\n");
    await manager.fetchBase();
    expect(await manager.drift("f", ["src/x.ts"])).toMatchObject({ drifted: false, files: [] });
  });

  it("re-fetches on a timer and reports drift when the base moves", async () => {
    await manager.createWorktree({ slug: "g", track: "feature" });
    const stop = manager.watchBase(40, () => [{ slug: "g", files: ["src/x.ts"] }]);
    try {
      await new Promise((r) => setTimeout(r, 120));
      pushUpstream("src/x.ts", "export const x = 3;\n");
      const deadline = Date.now() + 5000;
      while (!emitted.some((e) => e.type === "git.drift") && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 40));
      }
    } finally {
      stop();
    }
    expect(emitted.some((e) => e.type === "git.drift")).toBe(true);
  });
});
