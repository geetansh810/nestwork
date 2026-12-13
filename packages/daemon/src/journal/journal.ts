import { execFile } from "node:child_process";
import { isAbsolute, normalize } from "node:path";
import { promisify } from "node:util";
import type { JournalEntry, JournalFile, JournalKind } from "@nestwork/core";
import type { EventStore } from "@nestwork/store";

const run = promisify(execFile);

export const MAX_ENTRY_CHARS = 400;
export const MAX_ENTRY_FILES = 8;

export interface NewEntry {
  kind: JournalKind;
  text: string;
  files?: readonly string[];
  agent: string;
  taskId?: number;
  verified?: boolean;
  proof?: string;
}

export interface JournalRepo {
  store: EventStore;
  repoRoot: string;
  /** The ref staleness is measured against, e.g. `origin/main`. */
  base: string;
}

/** Repo-relative paths only: an entry must never point outside the repo. */
export function cleanPaths(files: readonly string[]): string[] {
  const out = files
    .map((f) => f.trim().replace(/^\.\//, ""))
    .filter((f) => f && !isAbsolute(f) && !normalize(f).startsWith(".."))
    .map((f) => normalize(f));
  return [...new Set(out)].slice(0, MAX_ENTRY_FILES);
}

async function git(cwd: string, args: string[]): Promise<string> {
  try {
    return (await run("git", args, { cwd })).stdout;
  } catch {
    return "";
  }
}

/** Blob id of each path at a ref; paths the ref does not have are absent. */
async function blobsAt(cwd: string, ref: string, paths: readonly string[]) {
  const out = new Map<string, string>();
  if (paths.length === 0) return out;
  const listing = await git(cwd, ["ls-tree", "-r", ref, "--", ...paths]);
  for (const line of listing.split("\n")) {
    const match = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(line);
    if (match?.[1] && match[2]) out.set(match[2], match[1]);
  }
  return out;
}

async function snapshotFiles(
  repo: JournalRepo,
  paths: readonly string[],
  worktree: string,
): Promise<JournalFile[]> {
  const onBase = await blobsAt(repo.repoRoot, repo.base, paths);
  return Promise.all(
    paths.map(async (path) => ({
      path,
      seen: (await git(worktree, ["hash-object", "--", path])).trim(),
      base: onBase.get(path) ?? "",
    })),
  );
}

const sameText = (a: string, b: string) =>
  a.toLowerCase().replace(/\W+/g, " ").trim() === b.toLowerCase().replace(/\W+/g, " ").trim();

/** Writes an entry, or returns the one that already says the same thing. */
export async function addEntry(
  repo: JournalRepo,
  input: NewEntry,
  worktree = repo.repoRoot,
): Promise<JournalEntry | undefined> {
  const text = input.text.trim().replace(/\s+/g, " ").slice(0, MAX_ENTRY_CHARS);
  if (!text) return undefined;
  const existing = repo.store
    .journal()
    .find((e) => e.kind === input.kind && sameText(e.text, text));
  if (existing) return existing;
  return repo.store.addJournal({
    kind: input.kind,
    text,
    files: await snapshotFiles(repo, cleanPaths(input.files ?? []), worktree),
    commit: (await git(repo.repoRoot, ["rev-parse", "--short", repo.base])).trim(),
    agent: input.agent,
    ...(input.taskId !== undefined && { taskId: input.taskId }),
    createdAt: Date.now(),
    verified: input.verified ?? false,
    ...(input.proof && { proof: input.proof }),
    stale: false,
    uses: 0,
  });
}

/** Marks an entry as backed by a test or a person, against the files as they are now. */
export async function verifyEntry(
  repo: JournalRepo,
  id: number,
  proof: string,
  worktree = repo.repoRoot,
): Promise<JournalEntry | undefined> {
  const entry = repo.store.journal().find((e) => e.id === id);
  if (!entry) return undefined;
  const files = await snapshotFiles(
    repo,
    entry.files.map((f) => f.path),
    worktree,
  );
  repo.store.append({
    type: "journal.verified",
    ...(entry.taskId !== undefined && { taskId: entry.taskId }),
    data: { id, proof, files },
  });
  return repo.store.journal().find((e) => e.id === id);
}

export function removeEntry(repo: JournalRepo, id: number): boolean {
  if (!repo.store.journal().some((e) => e.id === id)) return false;
  repo.store.append({ type: "journal.removed", data: { id } });
  return true;
}

/** Flags entries whose linked code has changed on the base since they were written. */
export async function refreshStale(repo: JournalRepo): Promise<number> {
  const open = repo.store.journal().filter((e) => !e.stale && e.files.length > 0);
  if (open.length === 0) return 0;
  // A missing ref would make every file look deleted.
  if (!(await git(repo.repoRoot, ["rev-parse", "--verify", `${repo.base}^{commit}`]))) return 0;
  const now = await blobsAt(repo.repoRoot, repo.base, [
    ...new Set(open.flatMap((e) => e.files.map((f) => f.path))),
  ]);
  let flagged = 0;
  for (const entry of open) {
    const changed = entry.files.filter((f) => {
      const current = now.get(f.path) ?? "";
      return current !== f.seen && current !== f.base;
    });
    if (changed.length === 0) continue;
    repo.store.append({
      type: "journal.stale",
      data: { id: entry.id, files: changed.map((f) => f.path) },
    });
    flagged++;
  }
  return flagged;
}
