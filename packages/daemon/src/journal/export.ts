import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JournalEntry, JournalKind } from "@nestwork/core";

export const LEARNINGS_FILE = "LEARNINGS.md";
const MARKER = "<!-- written by owl journal export -->";

const SECTIONS: { kind: JournalKind; title: string }[] = [
  { kind: "finding", title: "How the code works" },
  { kind: "failure", title: "What broke before" },
  { kind: "decision", title: "Decisions" },
];

/** Only what a test or a person backs, and only while the code it describes is unchanged. */
export function formatLearnings(entries: readonly JournalEntry[]): {
  text: string;
  count: number;
} {
  const kept = entries.filter((e) => e.verified && !e.stale);
  let count = 0;
  const sections = SECTIONS.flatMap(({ kind, title }) => {
    const own = kept.filter((e) => e.kind === kind);
    count += own.length;
    if (own.length === 0) return [];
    const lines = own.map(
      (e) =>
        `- ${e.text}${e.files.length ? ` (${e.files.map((f) => `\`${f.path}\``).join(", ")})` : ""}`,
    );
    return [`## ${title}\n\n${lines.join("\n")}`];
  });
  return {
    text: `# Learnings\n\n${MARKER}\n\nVerified notes from agent runs in this repo. Regenerating replaces this file.\n\n${sections.join("\n\n")}\n`,
    count,
  };
}

/** Writes the file for the team to review and commit. A hand-written one is never replaced. */
export function exportLearnings(
  repoRoot: string,
  entries: readonly JournalEntry[],
): { file: string; count: number } {
  const file = join(repoRoot, LEARNINGS_FILE);
  if (existsSync(file) && !readFileSync(file, "utf8").includes(MARKER)) {
    throw new Error(
      `${LEARNINGS_FILE} exists and was not written by owl. Move it, then export again.`,
    );
  }
  const { text, count } = formatLearnings(entries);
  writeFileSync(file, text);
  return { file, count };
}
