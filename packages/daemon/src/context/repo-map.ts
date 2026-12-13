export interface TreeEntry {
  path: string;
  size: number;
}

const MAX_DIRS = 14;
const MAX_LARGEST = 10;
const MAX_ENTRY_POINTS = 8;
const MANIFESTS = new Set([
  "package.json",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "Gemfile",
  "composer.json",
  "Dockerfile",
  "docker-compose.yml",
  "Makefile",
  "CLAUDE.md",
  "README.md",
]);
const ENTRY =
  /(^|\/)(index|main|app|server|cli|__main__|manage)\.(ts|tsx|js|jsx|mjs|py|go|java|rs)$/;
const TEST = /(\.test\.|\.spec\.|(^|\/)(tests?|__tests__|spec)\/|_test\.go$|test_[^/]+\.py$)/;

const ext = (path: string) => {
  const name = path.split("/").at(-1) ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "(none)";
};

/** `git ls-tree -r -l` output to entries. */
export function parseLsTree(text: string): TreeEntry[] {
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [meta = "", path = ""] = line.split("\t");
      const size = Number(meta.trim().split(/\s+/)[3]);
      return { path, size: Number.isFinite(size) ? size : 0 };
    })
    .filter((e) => e.path);
}

const top = (path: string, depth: number) => path.split("/").slice(0, depth).join("/");

/**
 * A short, deterministic map of the repo at one commit: where things are, what languages, the
 * entry points, the manifests and the biggest files. Nothing in it changes between runs at the
 * same commit, so it sits at the start of prompts and prompt caching can reuse it.
 */
export function buildRepoMap(entries: readonly TreeEntry[], sha: string): string {
  const sorted = [...entries].sort((a, b) => a.path.localeCompare(b.path));
  const byExt = new Map<string, number>();
  const byDir = new Map<string, number>();
  for (const e of sorted) {
    byExt.set(ext(e.path), (byExt.get(ext(e.path)) ?? 0) + 1);
    if (e.path.includes("/"))
      byDir.set(
        top(e.path, e.path.startsWith("packages/") || e.path.startsWith("apps/") ? 2 : 1),
        (byDir.get(
          top(e.path, e.path.startsWith("packages/") || e.path.startsWith("apps/") ? 2 : 1),
        ) ?? 0) + 1,
      );
  }
  const languages = [...byExt]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([k, n]) => `${k} ${n}`);
  const dirs = [...byDir]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_DIRS);
  const manifests = sorted
    .filter(
      (e) =>
        !e.path.includes("/node_modules/") &&
        MANIFESTS.has(e.path.split("/").at(-1) ?? "") &&
        e.path.split("/").length <= 3,
    )
    .map((e) => e.path);
  const entryPoints = sorted
    .filter((e) => ENTRY.test(e.path) && !TEST.test(e.path))
    .slice(0, MAX_ENTRY_POINTS)
    .map((e) => e.path);
  const tests = sorted.filter((e) => TEST.test(e.path));
  const largest = [...sorted]
    .sort((a, b) => b.size - a.size || a.path.localeCompare(b.path))
    .slice(0, MAX_LARGEST);

  const lines = [
    `# Repo map (${sha.slice(0, 7)})`,
    `${sorted.length} files. Languages: ${languages.join(", ") || "none"}.`,
    "",
    "## Where things are",
  ];
  for (const [dir, n] of dirs.sort((a, b) => a[0].localeCompare(b[0])))
    lines.push(`- ${dir}/ (${n} files)`);
  if (manifests.length)
    lines.push("", "## Manifests and guides", ...manifests.map((m) => `- ${m}`));
  if (entryPoints.length) lines.push("", "## Entry points", ...entryPoints.map((m) => `- ${m}`));
  lines.push(
    "",
    "## Tests",
    tests.length
      ? `${tests.length} test files, for example ${tests
          .slice(0, 3)
          .map((t) => t.path)
          .join(", ")}.`
      : "No test files found.",
  );
  lines.push(
    "",
    "## Largest files",
    ...largest.map((e) => `- ${e.path} (${e.size.toLocaleString("en-US")} bytes)`),
  );
  return `${lines.join("\n")}\n`;
}

/** Paths from `Files: a, b` lines in a plan. */
export function planFiles(plan: string): string[] {
  const out: string[] = [];
  for (const line of plan.split("\n")) {
    const m = /^\s*\**files\s*:\**\s*(.+)$/i.exec(line);
    if (!m?.[1]) continue;
    for (const part of m[1].split(",")) {
      const path = part.trim().replace(/^[`"']|[`"'.]+$/g, "");
      if (path && !path.includes(" ") && !out.includes(path)) out.push(path);
    }
  }
  return out;
}
