import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NESTWORK_DIR } from "@nestwork/core";

/** The line between the two documents in an agent's answer. */
export const MAP_SEPARATOR = "=== CONVENTIONS ===";
export const NO_CHANGE = "NO CHANGE";

export interface ProjectMap {
  architecture: string;
  conventions: string;
}

const files = (worktree: string) => ({
  architecture: join(worktree, NESTWORK_DIR, "ARCHITECTURE.md"),
  conventions: join(worktree, NESTWORK_DIR, "CONVENTIONS.md"),
});

/** The committed map in a worktree, or undefined when the repo has none yet. */
export function readMap(worktree: string): ProjectMap | undefined {
  const f = files(worktree);
  if (!existsSync(f.architecture) || !existsSync(f.conventions)) return undefined;
  return {
    architecture: readFileSync(f.architecture, "utf8"),
    conventions: readFileSync(f.conventions, "utf8"),
  };
}

export function writeMap(worktree: string, map: ProjectMap): void {
  const f = files(worktree);
  mkdirSync(join(worktree, NESTWORK_DIR), { recursive: true });
  writeFileSync(f.architecture, `${map.architecture.trim()}\n`);
  writeFileSync(f.conventions, `${map.conventions.trim()}\n`);
}

/** Both documents from one answer. Without the separator the whole answer is the architecture. */
export function splitMap(text: string): { map: ProjectMap; split: boolean } {
  const at = text.indexOf(MAP_SEPARATOR);
  if (at < 0) return { map: { architecture: text, conventions: "" }, split: false };
  return {
    map: { architecture: text.slice(0, at), conventions: text.slice(at + MAP_SEPARATOR.length) },
    split: true,
  };
}

export const joinMap = (map: ProjectMap): string =>
  `${map.architecture.trim()}\n\n${MAP_SEPARATOR}\n\n${map.conventions.trim()}\n`;

/** An update answer that changes nothing, or is not in the two-document form, leaves the map alone. */
export function isNoChange(text: string): boolean {
  return text.trim().toUpperCase().startsWith(NO_CHANGE) || !text.includes(MAP_SEPARATOR);
}
