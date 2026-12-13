import type { Config } from "@nestwork/core";

type Gates = Partial<Config["gates"]>;
type Read = (file: string) => string | undefined;

function nodeGates(read: Read): Gates | undefined {
  const manifest = read("package.json");
  if (manifest === undefined) return undefined;
  let scripts: Record<string, string> = {};
  try {
    scripts = (JSON.parse(manifest) as { scripts?: Record<string, string> }).scripts ?? {};
  } catch {
    return undefined;
  }
  const manager =
    read("pnpm-lock.yaml") !== undefined
      ? "pnpm"
      : read("yarn.lock") !== undefined
        ? "yarn"
        : "npm";
  const run = (name: string) => (scripts[name] ? `${manager} run ${name}` : "");
  const types = run("typecheck") || (read("tsconfig.json") ? "npx --no-install tsc --noEmit" : "");
  return { test: run("test"), lint: run("lint"), types };
}

/**
 * The check commands a repo's own build files point to. An empty string means the repo has
 * nothing for that gate: guessing a command would fail every task on it.
 */
export function detectRepoGates(read: Read): Gates {
  const node = nodeGates(read);
  if (node) return node;
  if (read("go.mod") !== undefined)
    return { test: "go test ./...", lint: "go vet ./...", types: "" };
  if (read("Cargo.toml") !== undefined)
    return { test: "cargo test", lint: "", types: "cargo check" };
  if (read("pom.xml") !== undefined) return { test: "mvn -q test", lint: "", types: "" };
  const python = `${read("pyproject.toml") ?? ""}${read("requirements.txt") ?? ""}`;
  if (python.includes("pytest")) return { test: "pytest", lint: "", types: "" };
  return { test: "", lint: "", types: "" };
}
