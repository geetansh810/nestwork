import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EventStore } from "@nestwork/store";
import { createTempRepo, type TempRepo } from "@nestwork/testkit";
import {
  addEntry,
  cleanPaths,
  refreshStale,
  removeEntry,
  verifyEntry,
  type JournalRepo,
} from "./journal.js";

let repo: TempRepo;
let dir: string;
let journal: JournalRepo;
beforeEach(() => {
  repo = createTempRepo();
  repo.write("src/auth.ts", "one\n");
  repo.commit("auth");
  dir = mkdtempSync(join(tmpdir(), "nw-journal-"));
  journal = { store: EventStore.open(join(dir, "state.db")), repoRoot: repo.dir, base: "main" };
});
afterEach(() => {
  journal.store.close();
  repo.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

const finding = { kind: "finding" as const, text: "Tokens are checked in auth.ts", agent: "dev-1" };

describe("journal", () => {
  it("keeps one copy of an entry said twice", async () => {
    await addEntry(journal, finding);
    await addEntry(journal, { ...finding, text: "  tokens are checked in AUTH.ts. " });
    expect(journal.store.journal()).toHaveLength(1);
  });

  it("goes stale when the linked code changes on the base, and fresh again once verified", async () => {
    const entry = await addEntry(journal, { ...finding, files: ["src/auth.ts"] });
    expect(await refreshStale(journal)).toBe(0);

    repo.write("src/auth.ts", "two\n");
    repo.commit("change auth");
    expect(await refreshStale(journal)).toBe(1);
    expect(journal.store.journal()[0]?.stale).toBe(true);

    await verifyEntry(journal, entry?.id ?? 0, "approved by you");
    expect(journal.store.journal()[0]).toMatchObject({ stale: false, verified: true });
    expect(await refreshStale(journal)).toBe(0);
  });

  it("is not stale while a task's own change to the file is still on its way to the base", async () => {
    repo.write("src/auth.ts", "edited by the agent, not committed\n");
    await addEntry(journal, { ...finding, files: ["src/auth.ts"] });
    expect(await refreshStale(journal)).toBe(0);

    repo.commit("the task lands");
    expect(await refreshStale(journal)).toBe(0);
  });

  it("survives a replay, and never reuses the id of a removed entry", async () => {
    const first = await addEntry(journal, finding);
    removeEntry(journal, first?.id ?? 0);
    const second = await addEntry(journal, { ...finding, text: "Another fact" });
    expect(second?.id).toBe(2);
    const before = journal.store.dump();
    journal.store.rebuild();
    expect(journal.store.dump()).toEqual(before);
  });

  it("only links files inside the repo", () => {
    expect(cleanPaths(["./a.ts", "/etc/passwd", "../x", "b/../../y", "a.ts"])).toEqual(["a.ts"]);
  });
});
