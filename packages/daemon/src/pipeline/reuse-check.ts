export interface Definition {
  name: string;
  file: string;
}

const MIN_NAME_LENGTH = 5;

// One pattern per language family; each captures the defined name.
const PATTERNS: RegExp[] = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/,
  /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/,
  /^\s*(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/,
  /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/,
];

/** Functions and classes a diff adds, by name and file. Short and generic names are skipped. */
export function findAddedDefinitions(diff: string): Definition[] {
  const out: Definition[] = [];
  let file = "";
  for (const line of diff.split("\n")) {
    const header = /^diff --git a\/.+ b\/(.+)$/.exec(line);
    if (header?.[1]) {
      file = header[1];
      continue;
    }
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    for (const pattern of PATTERNS) {
      const name = pattern.exec(line.slice(1))?.[1];
      if (
        name &&
        name.length >= MIN_NAME_LENGTH &&
        !out.some((d) => d.name === name && d.file === file)
      ) {
        out.push({ name, file });
        break;
      }
    }
  }
  return out;
}

/** Added lines that mark a shortcut for later. */
export function countShortcuts(diff: string): number {
  return diff
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++") && l.includes("TODO(lean)")).length;
}

export interface Duplicate {
  name: string;
  /** Where the new one is. */
  file: string;
  /** Where one already exists. */
  existing: string;
}

/** Turns what `git grep` found into duplicates, ignoring the new definition's own file. */
export function duplicatesFrom(definition: Definition, grepLines: readonly string[]): Duplicate[] {
  return grepLines
    .map((l) => l.split(":").slice(0, 2).join(":"))
    .filter((hit) => !hit.startsWith(`${definition.file}:`))
    .slice(0, 1)
    .map((existing) => ({ name: definition.name, file: definition.file, existing }));
}

export function describeReuse(duplicates: readonly Duplicate[], shortcuts: number): string {
  const lines = ["## Reuse check"];
  if (duplicates.length === 0)
    lines.push("No new function or class duplicates a name already defined elsewhere.");
  for (const d of duplicates)
    lines.push(
      `- \`${d.name}\` in ${d.file} may duplicate ${d.existing}. Check whether the existing one can be reused.`,
    );
  if (shortcuts)
    lines.push(`- ${shortcuts} shortcut${shortcuts === 1 ? "" : "s"} marked \`TODO(lean)\`.`);
  return lines.join("\n");
}
