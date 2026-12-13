import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { JournalEntry } from "@nestwork/core";
import { exportLearnings } from "./export.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nw-learn-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const entry = (id: number, patch: Partial<JournalEntry>): JournalEntry => ({
  id,
  kind: "finding",
  text: `fact ${id}`,
  files: [],
  commit: "abc",
  agent: "dev-1",
  createdAt: id,
  verified: true,
  stale: false,
  uses: 0,
  ...patch,
});

describe("exportLearnings", () => {
  it("writes verified, current notes only, and can be run again", () => {
    const entries = [
      entry(1, {}),
      entry(2, { verified: false }),
      entry(3, { stale: true }),
      entry(4, { kind: "output" }),
    ];
    const first = exportLearnings(dir, entries);
    expect(first.count).toBe(1);
    const text = readFileSync(first.file, "utf8");
    expect(text).toContain("- fact 1");
    expect(text).not.toMatch(/fact [234]/);
    expect(exportLearnings(dir, entries).count).toBe(1);
  });

  it("never replaces a file someone wrote by hand", () => {
    writeFileSync(join(dir, "LEARNINGS.md"), "# Ours\n");
    expect(() => exportLearnings(dir, [])).toThrow("was not written by owl");
  });
});
