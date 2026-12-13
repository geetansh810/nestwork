import { JOURNAL_KINDS, type JournalKind } from "@nestwork/core";

export const NOTES_MARKER = "=== JOURNAL ===";
export const MAX_NOTES_PER_RUN = 5;

export interface Note {
  kind: JournalKind;
  files: string[];
  text: string;
}

/** Splits an agent's answer from the notes it left at the end, one `kind | files | text` per line. */
export function splitNotes(answer: string): { text: string; notes: Note[] } {
  const at = answer.lastIndexOf(NOTES_MARKER);
  if (at < 0) return { text: answer, notes: [] };
  const notes: Note[] = [];
  for (const line of answer.slice(at + NOTES_MARKER.length).split("\n")) {
    const [rawKind, rawFiles, ...rest] = line.replace(/^\s*[-*]\s*/, "").split("|");
    const kind = JOURNAL_KINDS.find((k) => k === rawKind?.trim().toLowerCase());
    const text = rest.join("|").trim();
    if (!kind || !text) continue;
    const files = (rawFiles ?? "")
      .split(",")
      .map((f) => f.trim())
      .filter((f) => f && f !== "-");
    notes.push({ kind, files, text });
    if (notes.length === MAX_NOTES_PER_RUN) break;
  }
  return { text: answer.slice(0, at).trimEnd(), notes };
}
