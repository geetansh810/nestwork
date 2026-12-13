export interface FileChange {
  path: string;
  added: { line: number; text: string }[];
  removed: number;
  deleted: boolean;
}

/** A task's unified diff and its new files, as one list of changes per file. */
export function parseChanges(
  diff: string,
  untracked: readonly { path: string; text: string }[] = [],
): FileChange[] {
  const out: FileChange[] = [];
  let current: FileChange | undefined;
  let line = 0;
  let inHunk = false;
  for (const raw of diff.split("\n")) {
    const header = /^diff --git a\/.+ b\/(.+)$/.exec(raw);
    if (header?.[1]) {
      current = { path: header[1], added: [], removed: 0, deleted: false };
      out.push(current);
      inHunk = false;
      continue;
    }
    if (!current) continue;
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(raw);
    if (hunk?.[1]) {
      line = Number(hunk[1]);
      inHunk = true;
    } else if (!inHunk) {
      if (raw.startsWith("deleted file mode")) current.deleted = true;
    } else if (raw.startsWith("+")) {
      current.added.push({ line: line++, text: raw.slice(1) });
    } else if (raw.startsWith("-")) {
      current.removed++;
    } else if (raw.startsWith(" ")) {
      line++;
    }
  }
  for (const file of untracked) {
    out.push({
      path: file.path,
      added: file.text.split("\n").map((text, i) => ({ line: i + 1, text })),
      removed: 0,
      deleted: false,
    });
  }
  return out;
}
