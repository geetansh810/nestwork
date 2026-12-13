import type { RiskReport } from "@nestwork/core";
import type { FileChange } from "./diff.js";
import { matchesAny } from "./glob.js";

const POINTS = {
  protected: 60,
  migration: 30,
  testsRemoved: 25,
  dependencies: 15,
  largeChange: 25,
  mediumChange: 12,
  manyFiles: 10,
  noTests: 10,
} as const;
const LARGE_LINES = 400;
const MEDIUM_LINES = 150;
const MANY_FILES = 10;
const UNTESTED_LINES = 40;
const MAX_SCORE = 100;

const MANIFESTS = [
  "package.json",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "go.mod",
  "Cargo.toml",
  "pyproject.toml",
  "requirements*.txt",
  "Gemfile",
];
const TESTS = ["**/*.test.*", "**/*.spec.*", "**/*_test.*", "**/test/**", "**/tests/**"];
const MIGRATIONS = ["**/migrations/**", "**/migrate/**", "**/*.sql"];
const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|rb|php|cs|swift|c|cc|cpp|h)$/;

/** A score from 0 to 100 for how much a person should look before this lands, with the reasons. */
export function riskOf(
  changes: readonly FileChange[],
  protectedGlobs: readonly string[],
  highAt: number,
): RiskReport {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };
  const touching = (globs: readonly string[]) =>
    changes.filter((c) => matchesAny(c.path, globs)).map((c) => c.path);

  const protectedFiles = touching(protectedGlobs);
  if (protectedFiles.length)
    add(POINTS.protected, `changes protected paths: ${protectedFiles.slice(0, 5).join(", ")}`);
  if (touching(MIGRATIONS).length) add(POINTS.migration, "changes the database");
  const tests = changes.filter((c) => matchesAny(c.path, TESTS));
  if (tests.some((t) => t.deleted || t.removed > t.added.length))
    add(POINTS.testsRemoved, "removes tests");
  if (touching(MANIFESTS).length) add(POINTS.dependencies, "changes dependencies or build files");

  const lines = changes.reduce((n, c) => n + c.added.length + c.removed, 0);
  if (lines > LARGE_LINES) add(POINTS.largeChange, `large change (${lines} lines)`);
  else if (lines > MEDIUM_LINES) add(POINTS.mediumChange, `${lines} lines changed`);
  if (changes.length > MANY_FILES) add(POINTS.manyFiles, `${changes.length} files`);
  const code = changes.filter((c) => CODE.test(c.path) && !matchesAny(c.path, TESTS));
  if (!tests.length && code.reduce((n, c) => n + c.added.length, 0) > UNTESTED_LINES)
    add(POINTS.noTests, "no tests changed with the code");

  const capped = Math.min(MAX_SCORE, score);
  return {
    score: capped,
    level: capped >= highAt ? "high" : capped >= highAt / 2 ? "medium" : "low",
    reasons,
    protected: protectedFiles,
  };
}
