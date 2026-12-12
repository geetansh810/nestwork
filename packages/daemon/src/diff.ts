export interface DiffLine {
  /** ` ` context, `+` added, `-` removed, `@` a hunk header. */
  kind: " " | "+" | "-" | "@";
  oldNo?: number;
  newNo?: number;
  text: string;
}

export interface FileDiff {
  path: string;
  name: string;
  add: number;
  del: number;
  lines: DiffLine[];
}

export interface DiffSummary {
  files: FileDiff[];
  totalAdd: number;
  totalDel: number;
}

const MAX_LINES_PER_FILE = 400;
const MAX_FILES = 50;

const shortName = (path: string) => path.split("/").slice(-1)[0] ?? path;

/** Reads `git diff` output into files with numbered lines. */
export function parseUnifiedDiff(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let current: FileDiff | undefined;
  let oldNo = 0;
  let newNo = 0;
  for (const line of text.split("\n")) {
    const header = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (header?.[2]) {
      current = { path: header[2], name: shortName(header[2]), add: 0, del: 0, lines: [] };
      files.push(current);
      continue;
    }
    if (!current) continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (hunk) {
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      current.lines.push({ kind: "@", text: line });
      continue;
    }
    if (
      line.startsWith("+++") ||
      line.startsWith("---") ||
      line.startsWith("index ") ||
      line.startsWith("new file") ||
      line.startsWith("deleted file") ||
      line.startsWith("\\")
    )
      continue;
    const kind = line[0];
    if (kind === "+") {
      current.add++;
      current.lines.push({ kind: "+", newNo: newNo++, text: line.slice(1) });
    } else if (kind === "-") {
      current.del++;
      current.lines.push({ kind: "-", oldNo: oldNo++, text: line.slice(1) });
    } else if (kind === " ") {
      current.lines.push({ kind: " ", oldNo: oldNo++, newNo: newNo++, text: line.slice(1) });
    }
  }
  return files;
}

/** Tracked changes plus untracked files (shown as all-added), capped so a huge change stays cheap to send. */
export function summariseDiff(
  diff: string,
  untracked: { path: string; text: string }[],
): DiffSummary {
  const files = parseUnifiedDiff(diff);
  for (const file of untracked) {
    const lines = file.text.split("\n");
    if (lines.at(-1) === "") lines.pop();
    files.push({
      path: file.path,
      name: shortName(file.path),
      add: lines.length,
      del: 0,
      lines: lines.map((text, i): DiffLine => ({ kind: "+", newNo: i + 1, text })),
    });
  }
  const capped = files
    .slice(0, MAX_FILES)
    .map((f) => ({ ...f, lines: f.lines.slice(0, MAX_LINES_PER_FILE) }));
  return {
    files: capped,
    totalAdd: files.reduce((n, f) => n + f.add, 0),
    totalDel: files.reduce((n, f) => n + f.del, 0),
  };
}
