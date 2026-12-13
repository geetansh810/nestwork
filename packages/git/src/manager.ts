import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { git, gitOk } from "./exec.js";

export const WORKTREE_DIR = ".nestwork/wt";
const MAX_UNTRACKED_FILES = 50;
const MAX_UNTRACKED_BYTES = 200_000;

export const CHECKPOINT_REF_ROOT = "refs/nestwork";

/** Files that shape an agent's behaviour and may be uncommitted in the main folder. */
const COPIED_PATHS = ["CLAUDE.md", ".claude"];

const BRANCH_PREFIX = { feature: "feat", bugfix: "fix", hotfix: "hotfix", quick: "task" } as const;
export type Track = keyof typeof BRANCH_PREFIX;

export interface GitConfig {
  /** `origin/main` for a repo with a remote, or a plain local branch like `main`. */
  base: string;
  copyUncommitted: boolean;
}

export type Emit = (
  type: "git.fetched" | "git.drift" | "git.checkpoint",
  data: Record<string, unknown>,
) => void;

export interface FetchResult {
  ref: string;
  sha: string;
  /** True when the fetch failed (offline) and we used what was already local. */
  stale: boolean;
  error?: string;
}

export interface CopiedFile {
  path: string;
  /** Whether the base commit has this file; decides how it is restored. */
  inBase: boolean;
  hash: string;
}

export interface WorktreeInfo {
  slug: string;
  path: string;
  branch: string;
  baseRef: string;
  baseSha: string;
  copied: CopiedFile[];
}

export interface RestoreResult {
  restored: string[];
  /** Copied files the agent has since edited; kept, because those edits are its work. */
  kept: string[];
}

export interface DriftResult {
  drifted: boolean;
  newBase: string;
  /** Files the task touches that the base has changed since the task started. */
  files: string[];
}

/** Used only when the developer has no git identity configured. */
/** Who Nestwork's own commits are by when the developer has set no git identity. */
export const FALLBACK_IDENTITY = { name: "Nestwork", email: "nestwork@localhost" };
const IDENTITY = [
  "-c",
  `user.name=${FALLBACK_IDENTITY.name}`,
  "-c",
  `user.email=${FALLBACK_IDENTITY.email}`,
];

const hashOf = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

export class GitManager {
  constructor(
    private readonly repoRoot: string,
    private readonly config: GitConfig,
    private readonly emit: Emit = () => undefined,
  ) {}

  private get remote(): { name: string; branch: string } | undefined {
    const [name, ...rest] = this.config.base.split("/");
    return name && rest.length ? { name, branch: rest.join("/") } : undefined;
  }

  /**
   * Fetches the base and never pulls: the developer's own checkout, branch and
   * uncommitted work are not touched. Offline, the local copy of the base is used.
   */
  async fetchBase(): Promise<FetchResult> {
    const remote = this.remote;
    let error: string | undefined;
    if (remote) {
      try {
        await git(this.repoRoot, ["fetch", "--quiet", remote.name, remote.branch]);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
    }
    const ref = await this.resolveBaseRef();
    const sha = await git(this.repoRoot, ["rev-parse", ref]);
    const result: FetchResult = { ref, sha, stale: error !== undefined, ...(error && { error }) };
    this.emit("git.fetched", { ...result });
    return result;
  }

  private async resolveBaseRef(): Promise<string> {
    if (await gitOk(this.repoRoot, ["rev-parse", "--verify", "--quiet", this.config.base])) {
      return this.config.base;
    }
    const local = this.remote?.branch;
    if (local && (await gitOk(this.repoRoot, ["rev-parse", "--verify", "--quiet", local])))
      return local;
    return "HEAD";
  }

  async createWorktree(task: {
    slug: string;
    track: Track;
    /** A commit to start from in place of the base branch. */
    from?: string;
  }): Promise<WorktreeInfo> {
    const baseRef = task.from ?? (await this.resolveBaseRef());
    const baseSha = await git(this.repoRoot, ["rev-parse", baseRef]);
    const branch = `${BRANCH_PREFIX[task.track]}/${task.slug}`;
    const path = join(WORKTREE_DIR, task.slug);
    const absolute = join(this.repoRoot, path);
    mkdirSync(dirname(absolute), { recursive: true });
    await git(this.repoRoot, ["worktree", "add", "--quiet", "-b", branch, absolute, baseSha]);

    const copied = this.config.copyUncommitted ? await this.copyUncommitted(absolute, baseSha) : [];
    const info: WorktreeInfo = { slug: task.slug, path, branch, baseRef, baseSha, copied };
    this.writeMeta(info);
    return info;
  }

  getWorktree(slug: string): WorktreeInfo | undefined {
    const file = this.metaFile(slug);
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as WorktreeInfo) : undefined;
  }

  /**
   * Brings later edits to the developer's uncommitted `CLAUDE.md` and `.claude/` files into a
   * live worktree, so a running task sees the new rules on its next step. A file the task itself
   * has edited is left alone. Returns the paths copied.
   */
  async syncUncommitted(slug: string): Promise<string[]> {
    const info = this.requireWorktree(slug);
    if (!this.config.copyUncommitted) return [];
    const absolute = join(this.repoRoot, info.path);
    const out = await git(this.repoRoot, ["status", "--porcelain", "-uall", "--", ...COPIED_PATHS]);
    const copied = new Map(info.copied.map((c) => [c.path, c]));
    const done: string[] = [];
    for (const line of out.split("\n").filter(Boolean)) {
      const path = line.slice(3);
      const source = join(this.repoRoot, path);
      if (!existsSync(source) || !statSync(source).isFile()) continue;
      const target = join(absolute, path);
      const known = copied.get(path);
      if (existsSync(target) && hashOf(target) === hashOf(source)) continue;
      if (known && existsSync(target) && hashOf(target) !== known.hash) continue;
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
      const inBase =
        known?.inBase ??
        (await gitOk(this.repoRoot, ["cat-file", "-e", `${info.baseSha}:${path}`]));
      copied.set(path, { path, inBase, hash: hashOf(target) });
      done.push(path);
    }
    if (done.length) this.writeMeta({ ...info, copied: [...copied.values()] });
    return done;
  }

  /** Puts base versions of the copied `CLAUDE.md` and `.claude/` files back, so they never reach a commit. */
  async restoreCopiedFiles(slug: string): Promise<RestoreResult> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    const result: RestoreResult = { restored: [], kept: [] };
    for (const file of info.copied) {
      const target = join(absolute, file.path);
      if (existsSync(target) && hashOf(target) !== file.hash) {
        result.kept.push(file.path);
        continue;
      }
      if (file.inBase) await git(absolute, ["checkout", info.baseSha, "--", file.path]);
      else rmSync(target, { force: true });
      result.restored.push(file.path);
    }
    this.writeMeta({ ...info, copied: info.copied.filter((f) => result.kept.includes(f.path)) });
    return result;
  }

  /** For a branch whose work is thrown away, after its worktree is gone. */
  async deleteBranch(slug: string, track: Track): Promise<void> {
    await git(this.repoRoot, ["branch", "--quiet", "-D", `${BRANCH_PREFIX[track]}/${slug}`]);
  }

  async removeWorktree(slug: string): Promise<void> {
    const info = this.getWorktree(slug);
    if (!info) return;
    await git(this.repoRoot, ["worktree", "remove", "--force", join(this.repoRoot, info.path)]);
    rmSync(this.metaFile(slug), { force: true });
  }

  /**
   * Saves the worktree as `refs/nestwork/<task>/<n>` without touching the branch or
   * the index, so the task's real history stays clean. Untracked files are included.
   */
  async checkpoint(slug: string, n: number): Promise<string> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    const indexFile = join(
      await git(absolute, ["rev-parse", "--absolute-git-dir"]),
      "nestwork-index",
    );
    const env = { GIT_INDEX_FILE: indexFile };
    try {
      await git(absolute, ["read-tree", "HEAD"], { env });
      await git(absolute, ["add", "-A"], { env });
      const tree = await git(absolute, ["write-tree"], { env });
      const commit = await git(
        absolute,
        [
          "-c",
          "user.name=Nestwork",
          "-c",
          "user.email=nestwork@localhost",
          "commit-tree",
          tree,
          "-p",
          "HEAD",
          "-m",
          `checkpoint ${n}`,
        ],
        { env },
      );
      await git(this.repoRoot, ["update-ref", this.checkpointRef(slug, n), commit]);
      this.emit("git.checkpoint", { slug, n, commit });
      return commit;
    } finally {
      rmSync(indexFile, { force: true });
    }
  }

  async checkpoints(slug: string): Promise<{ n: number; commit: string }[]> {
    const out = await git(this.repoRoot, [
      "for-each-ref",
      "--format=%(refname) %(objectname)",
      `${CHECKPOINT_REF_ROOT}/${slug}/`,
    ]);
    return out
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [ref = "", commit = ""] = line.split(" ");
        return { n: Number(ref.split("/").pop()), commit };
      })
      .sort((a, b) => a.n - b.n);
  }

  /**
   * Undoes the latest step: the worktree goes back to the checkpoint before the
   * latest one, or to the pristine base when only one exists. The latest checkpoint is dropped.
   */
  async undo(slug: string): Promise<{ restoredTo: number | "base" }> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    const all = await this.checkpoints(slug);
    const latest = all.at(-1);
    if (!latest) throw new Error(`No checkpoint to undo for ${slug}`);
    const previous = all.at(-2);

    if (previous) {
      await git(absolute, ["reset", "--hard", "--quiet", `${previous.commit}^`]);
      await git(absolute, ["clean", "-fdq"]);
      await git(absolute, ["checkout", previous.commit, "--", "."]);
      await git(absolute, ["reset", "--quiet"]);
    } else {
      await git(absolute, ["reset", "--hard", "--quiet", info.baseSha]);
      await git(absolute, ["clean", "-fdq"]);
    }
    await git(this.repoRoot, ["update-ref", "-d", this.checkpointRef(slug, latest.n)]);
    return { restoredTo: previous ? previous.n : "base" };
  }

  /**
   * Brings the task's branch onto the latest base before the build step. With
   * no work yet this just moves the branch; otherwise it rebases. A conflict is
   * aborted and reported, never left half done.
   */
  async refreshBase(
    slug: string,
  ): Promise<{ moved: boolean; conflict: boolean; baseSha: string; stale: boolean }> {
    const info = this.requireWorktree(slug);
    const fetched = await this.fetchBase();
    if (fetched.sha === info.baseSha)
      return { moved: false, conflict: false, baseSha: info.baseSha, stale: fetched.stale };

    const absolute = join(this.repoRoot, info.path);
    try {
      await git(absolute, [...IDENTITY, "rebase", "--autostash", "--quiet", fetched.sha]);
    } catch {
      await gitOk(absolute, ["rebase", "--abort"]);
      return { moved: false, conflict: true, baseSha: info.baseSha, stale: fetched.stale };
    }
    this.writeMeta({ ...info, baseRef: fetched.ref, baseSha: fetched.sha });
    return { moved: true, conflict: false, baseSha: fetched.sha, stale: fetched.stale };
  }

  /** The task's changes against its base as unified diff text, and the untracked files with their text. */
  async diffAgainstBase(
    slug: string,
  ): Promise<{ diff: string; untracked: { path: string; text: string }[] }> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    const diff = await git(absolute, ["diff", "-U3", "--no-color", "--no-ext-diff", info.baseSha]);
    const names = (await git(absolute, ["ls-files", "--others", "--exclude-standard"]))
      .split("\n")
      .filter(Boolean);
    const untracked: { path: string; text: string }[] = [];
    for (const path of names.slice(0, MAX_UNTRACKED_FILES)) {
      const file = join(absolute, path);
      if (statSync(file).size > MAX_UNTRACKED_BYTES) continue;
      untracked.push({ path, text: readFileSync(file, "utf8") });
    }
    return { diff, untracked };
  }

  /** Files the task has changed or added so far, relative to its base. */
  async changedFiles(slug: string): Promise<string[]> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    const tracked = await git(absolute, ["diff", "--name-only", info.baseSha]);
    const untracked = await git(absolute, ["ls-files", "--others", "--exclude-standard"]);
    return [...new Set([...tracked.split("\n"), ...untracked.split("\n")].filter(Boolean))].sort();
  }

  /**
   * Commits everything the task changed. The copied `CLAUDE.md` and `.claude/`
   * files are put back first so they never reach a commit. Returns undefined
   * when there is nothing to commit.
   */
  async commitAll(slug: string, message: string): Promise<string | undefined> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    await this.restoreCopiedFiles(slug);
    await git(absolute, ["add", "-A"]);
    if (!(await git(absolute, ["status", "--porcelain"]))) return undefined;
    await git(absolute, [...(await this.identity(absolute)), "commit", "--quiet", "-m", message]);
    return git(absolute, ["rev-parse", "HEAD"]);
  }

  /** Pushes the task's branch to origin. Never forces. */
  async push(slug: string): Promise<{ branch: string; remote: string }> {
    const info = this.requireWorktree(slug);
    const remote = this.remote?.name ?? "origin";
    await git(join(this.repoRoot, info.path), ["push", "--quiet", "-u", remote, info.branch]);
    return { branch: info.branch, remote };
  }

  /** Commits the task's branch has that its base does not. */
  async aheadCount(slug: string): Promise<number> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    return Number(await git(absolute, ["rev-list", "--count", `${info.baseSha}..HEAD`]));
  }

  /**
   * Fast-forwards the base branch to the task's branch, on the remote when there is one. Never
   * forces: a base that moved in the meantime refuses, and the caller rebases again. The
   * developer's checkout is never changed; if the local base branch is checked out, the answer
   * is the command for them to run.
   */
  async landBranch(
    slug: string,
  ): Promise<{ landed: true; sha: string } | { landed: false; reason: string; moved?: boolean }> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    const sha = await git(absolute, ["rev-parse", "HEAD"]);
    const remote = this.remote;
    if (remote) {
      try {
        await git(absolute, ["push", "--quiet", remote.name, `HEAD:refs/heads/${remote.branch}`]);
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        return {
          landed: false,
          reason: `the push was refused: ${text.split("\n").find((l) => /rejected|error|fatal/i.test(l)) ?? text.split("\n")[0]}`,
          moved: /non-fast-forward|fetch first/i.test(text),
        };
      }
      return { landed: true, sha };
    }
    const base = this.config.base;
    const checkedOut = await git(this.repoRoot, ["branch", "--show-current"]);
    if (checkedOut === base) {
      return {
        landed: false,
        reason: `${base} is checked out here. Run: git merge --ff-only ${info.branch}`,
      };
    }
    const old = await git(this.repoRoot, ["rev-parse", `refs/heads/${base}`]);
    if (!(await gitOk(absolute, ["merge-base", "--is-ancestor", old, sha]))) {
      return { landed: false, reason: `${base} moved while landing`, moved: true };
    }
    await git(this.repoRoot, ["update-ref", `refs/heads/${base}`, sha, old]);
    return { landed: true, sha };
  }

  private async identity(cwd: string): Promise<string[]> {
    const name = await gitOk(cwd, ["config", "user.name"]);
    const email = await gitOk(cwd, ["config", "user.email"]);
    return name && email ? [] : IDENTITY;
  }

  /**
   * Reports tasks whose files the base has changed since they started. A task
   * touches its planned files plus whatever it has changed so far.
   */
  async drift(slug: string, plannedFiles: string[] = []): Promise<DriftResult> {
    const info = this.requireWorktree(slug);
    const absolute = join(this.repoRoot, info.path);
    const ref = await this.resolveBaseRef();
    const newBase = await git(this.repoRoot, ["rev-parse", ref]);
    if (newBase === info.baseSha) return { drifted: false, newBase, files: [] };

    const upstream = new Set(
      (await git(this.repoRoot, ["diff", "--name-only", info.baseSha, newBase]))
        .split("\n")
        .filter(Boolean),
    );
    const mine = new Set(plannedFiles);
    for (const line of (await git(absolute, ["status", "--porcelain", "-uall"])).split("\n")) {
      if (line.length > 3) mine.add(line.slice(3));
    }
    for (const file of (await git(absolute, ["diff", "--name-only", info.baseSha, "HEAD"])).split(
      "\n",
    )) {
      if (file) mine.add(file);
    }
    const files = [...mine].filter((file) => upstream.has(file)).sort();
    const result = { drifted: files.length > 0, newBase, files };
    if (result.drifted) this.emit("git.drift", { slug, ...result });
    return result;
  }

  /**
   * Re-fetches on a timer and reports drift for each running task whenever the
   * base moves. Returns a function that stops the timer.
   */
  watchBase(
    intervalMs: number,
    tasks: () => { slug: string; files: string[] }[],
    onError: (error: unknown) => void = () => undefined,
  ): () => void {
    let last: string | undefined;
    const tick = async () => {
      try {
        const { sha } = await this.fetchBase();
        if (last !== undefined && sha !== last) {
          for (const task of tasks()) {
            if (this.getWorktree(task.slug)) await this.drift(task.slug, task.files);
          }
        }
        last = sha;
      } catch (error) {
        onError(error);
      }
    };
    const timer = setInterval(() => void tick(), intervalMs);
    timer.unref();
    return () => clearInterval(timer);
  }

  private checkpointRef(slug: string, n: number): string {
    return `${CHECKPOINT_REF_ROOT}/${slug}/${n}`;
  }

  private metaFile(slug: string): string {
    return join(this.repoRoot, WORKTREE_DIR, `${slug}.json`);
  }

  private writeMeta(info: WorktreeInfo): void {
    writeFileSync(this.metaFile(info.slug), JSON.stringify(info, null, 2));
  }

  private requireWorktree(slug: string): WorktreeInfo {
    const info = this.getWorktree(slug);
    if (!info) throw new Error(`No worktree for ${slug}`);
    return info;
  }

  /** Copies uncommitted `CLAUDE.md` and `.claude/` files from the main folder into the worktree. */
  private async copyUncommitted(worktree: string, baseSha: string): Promise<CopiedFile[]> {
    const out = await git(this.repoRoot, ["status", "--porcelain", "-uall", "--", ...COPIED_PATHS]);
    const copied: CopiedFile[] = [];
    for (const line of out.split("\n").filter(Boolean)) {
      const path = line.slice(3);
      const source = join(this.repoRoot, path);
      if (!existsSync(source) || !statSync(source).isFile()) continue;
      const target = join(worktree, path);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
      const inBase = await gitOk(this.repoRoot, ["cat-file", "-e", `${baseSha}:${path}`]);
      copied.push({ path, inBase, hash: hashOf(target) });
    }
    return copied;
  }
}

export function listWorktreeSlugs(repoRoot: string): string[] {
  const dir = join(repoRoot, WORKTREE_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length));
}
