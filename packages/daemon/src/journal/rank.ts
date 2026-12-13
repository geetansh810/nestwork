import type { JournalEntry } from "@nestwork/core";

const VERIFIED_SCORE = 4;
const FILE_SCORE = 8;
const WORD_SCORE = 2;
const MAX_WORD_SCORE = 8;
/** What broke and what was decided matter more to the next agent than what was produced. */
const KIND_SCORE: Record<JournalEntry["kind"], number> = {
  failure: 2,
  decision: 2,
  finding: 1,
  output: 0,
};
const MIN_WORD_LENGTH = 4;
const COMMON = new Set(["with", "from", "that", "this", "into", "when", "add", "file", "files"]);

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= MIN_WORD_LENGTH && !COMMON.has(w)),
  );

/**
 * The entries most likely to help with this piece of work, best first. An entry that shares no
 * file and no word with it is left out, and so is a stale one: old results must not crowd out
 * the task.
 */
export function rankEntries(
  entries: readonly JournalEntry[],
  query: { text: string; files: readonly string[] },
  limit: number,
): JournalEntry[] {
  const wanted = words(`${query.text} ${query.files.join(" ")}`);
  const files = new Set(query.files);
  return entries
    .filter((e) => !e.stale)
    .map((entry) => {
      const shared = entry.files.filter((f) => files.has(f.path)).length * FILE_SCORE;
      const said = words(`${entry.text} ${entry.files.map((f) => f.path).join(" ")}`);
      const common = Math.min(
        MAX_WORD_SCORE,
        [...said].filter((w) => wanted.has(w)).length * WORD_SCORE,
      );
      const relevance = shared + common;
      const trust = (entry.verified ? VERIFIED_SCORE : 0) + KIND_SCORE[entry.kind];
      return { entry, relevance, score: relevance + trust };
    })
    .filter((r) => r.relevance > 0)
    .sort((a, b) => b.score - a.score || b.entry.createdAt - a.entry.createdAt)
    .slice(0, limit)
    .map((r) => r.entry);
}

const line = (e: JournalEntry) =>
  `- ${e.kind}: ${e.text}${e.files.length ? ` (${e.files.map((f) => f.path).join(", ")})` : ""}`;

/** Entries as prompt text. Unverified ones are offered as hints, never as facts. */
export function formatEntries(entries: readonly JournalEntry[]): string {
  const verified = entries.filter((e) => e.verified);
  const hints = entries.filter((e) => !e.verified);
  return [
    ...(verified.length ? ["Verified:", ...verified.map(line)] : []),
    ...(hints.length
      ? ["Unverified hints, check before relying on them:", ...hints.map(line)]
      : []),
  ].join("\n");
}
