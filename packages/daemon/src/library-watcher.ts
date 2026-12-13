import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { watch, type FSWatcher } from "chokidar";
import { listWorktreeSlugs } from "@nestwork/git";
import type { DaemonContext, DaemonService, ServiceFactory } from "./context.js";
import { libraryProblems, readAgentFile, type LibraryProblem } from "./library-lookup.js";
import { parseSkill } from "@nestwork/library";

export const LIBRARY_DEBOUNCE_MS = 200;

type Kind = "agent" | "skill" | "claude-md";

function classify(
  path: string,
  repoRoot: string,
  home: string,
): { kind: Kind; name: string; scope: "repo" | "user" } | undefined {
  if (path === join(repoRoot, "CLAUDE.md"))
    return { kind: "claude-md", name: "CLAUDE.md", scope: "repo" };
  for (const [base, scope] of [
    [repoRoot, "repo"],
    [home, "user"],
  ] as const) {
    const rel = relative(base, path).split(sep);
    if (rel[0] !== ".claude") continue;
    if (rel[1] === "agents" && rel[2]?.endsWith(".md"))
      return { kind: "agent", name: rel[2].replace(/\.md$/, ""), scope };
    if (rel[1] === "skills" && rel[2]) return { kind: "skill", name: rel[2], scope };
  }
  return undefined;
}

/**
 * Watches the team's agents, skills and CLAUDE.md, so edits take effect on the next task without
 * a restart. A broken file keeps the last good version in use and is reported; uncommitted edits
 * reach the worktrees of tasks already running.
 */
export class LibraryService implements DaemonService {
  readonly name = "library";
  private context: DaemonContext | undefined;
  private watcher: FSWatcher | undefined;
  private pending = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private problems: LibraryProblem[] = [];

  constructor(private readonly home = homedir()) {}

  start(context: DaemonContext): void {
    this.context = context;
    const { repoRoot } = context;
    this.problems = libraryProblems({ repoRoot, home: this.home });
    const roots = [repoRoot, this.home].flatMap((base) => [
      join(base, ".claude", "agents"),
      join(base, ".claude", "skills"),
    ]);
    this.watcher = watch([...roots, join(repoRoot, "CLAUDE.md")], {
      ignoreInitial: true,
      ignorePermissionErrors: true,
    });
    this.watcher.on("all", (_event, path) => {
      this.pending.add(path);
      this.timer ??= setTimeout(() => void this.flush(), LIBRARY_DEBOUNCE_MS);
    });
  }

  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    await this.watcher?.close();
  }

  statusFields(): Record<string, unknown> {
    return { library: { problems: this.problems } };
  }

  private async flush(): Promise<void> {
    const context = this.context;
    this.timer = undefined;
    const paths = [...this.pending];
    this.pending.clear();
    if (!context) return;
    const lookup = { repoRoot: context.repoRoot, home: this.home };

    let touchesRules = false;
    for (const path of paths) {
      const info = classify(path, context.repoRoot, this.home);
      if (!info) continue;
      touchesRules = true;
      const gone = !existsSync(path);
      let error: string | undefined;
      let hash: string | undefined;
      if (!gone && info.kind === "agent") {
        const read = readAgentFile(path);
        error = read.error;
        hash = read.hash;
      } else if (!gone && info.kind === "skill") {
        const file = join(path.endsWith("SKILL.md") ? path : join(path, "SKILL.md"));
        if (existsSync(file)) {
          const skill = parseSkill(readFileSync(file, "utf8"));
          if (!skill.name || !skill.description)
            error = "missing name or description in the frontmatter";
        }
      }
      context.store.append({
        type: "library.changed",
        data: {
          kind: info.kind,
          name: info.name,
          scope: info.scope,
          change: gone ? "removed" : "changed",
          ok: error === undefined,
          ...(error && { error }),
          ...(hash && { hash }),
        },
      });
    }
    this.problems = libraryProblems(lookup);
    if (!touchesRules) return;
    // Running tasks pick up uncommitted rule edits at their next step.
    for (const slug of listWorktreeSlugs(context.repoRoot)) {
      await context.git
        .syncUncommitted(slug)
        .catch((e: unknown) => context.log(`library: could not sync ${slug}: ${String(e)}`));
    }
  }
}

export function libraryService(home?: string): ServiceFactory {
  return () => new LibraryService(home);
}
