import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export interface TempRepo {
  dir: string;
  /** Bare repo acting as `origin`, when requested. */
  remote?: string;
  git(...args: string[]): string;
  write(file: string, content: string): void;
  commit(message: string): void;
  cleanup(): void;
}

export interface TempRepoOptions {
  /** Create a bare `origin` and push `main` to it. */
  remote?: boolean;
}

const IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];

function run(cwd: string, args: string[]): string {
  return execFileSync("git", [...IDENTITY, ...args], { cwd, encoding: "utf8" }).trim();
}

export function createTempRepo(options: TempRepoOptions = {}): TempRepo {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "nestwork-")));
  const dir = join(root, "repo");
  mkdirSync(dir);
  run(dir, ["init", "-q", "-b", "main"]);

  const repo: TempRepo = {
    dir,
    git: (...args) => run(dir, args),
    write(file, content) {
      const target = join(dir, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    },
    commit(message) {
      run(dir, ["add", "-A"]);
      run(dir, ["commit", "-q", "-m", message]);
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };

  repo.write("README.md", "# temp\n");
  repo.commit("initial");

  if (options.remote) {
    const remote = join(root, "origin.git");
    run(root, ["init", "-q", "--bare", "-b", "main", remote]);
    run(dir, ["remote", "add", "origin", remote]);
    run(dir, ["push", "-q", "-u", "origin", "main"]);
    run(dir, ["remote", "set-head", "origin", "main"]);
    repo.remote = remote;
  }
  return repo;
}
