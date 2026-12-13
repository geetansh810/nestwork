import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "@nestwork/git";
import { NESTWORK_DIR } from "@nestwork/core";

export const organisationDir = (repoRoot: string, name: "policy" | "registry" | "audit") =>
  join(repoRoot, NESTWORK_DIR, "cache", "organisation", name);

/** Brings a local clone up to date with its remote, cloning it the first time. */
export async function syncRepo(url: string, dir: string): Promise<void> {
  if (existsSync(join(dir, ".git"))) {
    const current = await git(dir, ["remote", "get-url", "origin"]);
    if (current.trim() === url) {
      await git(dir, ["fetch", "--quiet", "origin"]);
      await git(dir, ["reset", "--quiet", "--hard", "origin/HEAD"]);
      return;
    }
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dirname(dir), { recursive: true });
  await git(dirname(dir), ["clone", "--quiet", "--", url, dir]);
}
