import { describe, expect, it } from "vitest";
import type { JournalEntry } from "@nestwork/core";
import { splitNotes } from "./notes.js";
import { formatEntries, rankEntries } from "./rank.js";

const entry = (id: number, patch: Partial<JournalEntry>): JournalEntry => ({
  id,
  kind: "finding",
  text: `entry ${id}`,
  files: [],
  commit: "abc",
  agent: "dev-1",
  createdAt: id,
  verified: false,
  stale: false,
  uses: 0,
  ...patch,
});

describe("splitNotes", () => {
  it("takes the notes off the end of an answer", () => {
    const answer = [
      "Built it.",
      "=== JOURNAL ===",
      "finding | src/a.ts, src/b.ts | Themes are read in a.ts",
      "- failure | - | Tests need Docker",
      "nonsense line",
      "opinion | - | not a kind",
    ].join("\n");
    expect(splitNotes(answer)).toEqual({
      text: "Built it.",
      notes: [
        { kind: "finding", files: ["src/a.ts", "src/b.ts"], text: "Themes are read in a.ts" },
        { kind: "failure", files: [], text: "Tests need Docker" },
      ],
    });
  });

  it("leaves an answer without notes alone", () => {
    expect(splitNotes("Done.")).toEqual({ text: "Done.", notes: [] });
  });
});

describe("rankEntries", () => {
  const entries = [
    entry(1, { text: "Checkout tests share one fake clock" }),
    entry(2, {
      text: "Theme is read from storage",
      files: [{ path: "src/theme.ts", seen: "", base: "" }],
    }),
    entry(3, { text: "Theme toggle must persist", verified: true }),
    entry(4, { text: "Theme colours live in tokens", stale: true }),
  ];

  it("puts shared files and verified entries first, and drops the unrelated and the stale", () => {
    const found = rankEntries(entries, { text: "Add theme toggle", files: ["src/theme.ts"] }, 5);
    expect(found.map((e) => e.id)).toEqual([2, 3]);
  });

  it("marks unverified entries as hints", () => {
    const text = formatEntries(entries.slice(1, 3));
    expect(text).toMatch(/Verified:\n- finding: Theme toggle must persist/);
    expect(text).toMatch(/Unverified hints[^\n]*\n- finding: Theme is read from storage/);
  });
});
