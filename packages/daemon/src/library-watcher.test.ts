import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { libraryService, LIBRARY_DEBOUNCE_MS } from "./library-watcher.js";
import { startHarness, type Harness } from "./test-helpers.js";

let h: Harness | undefined;
let home: string | undefined;
afterEach(async () => {
  await h?.close();
  if (home) rmSync(home, { recursive: true, force: true });
  h = undefined;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(check: () => boolean, what: string) {
  const deadline = Date.now() + 10_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await wait(40);
  }
}

describe("live sync", () => {
  it("reports an edited agent, a broken one with the last good kept, and the fix", async () => {
    home = mkdtempSync(join(tmpdir(), "nw-home-"));
    h = await startHarness({ services: [libraryService(home)] });
    const agents = join(h.repo.dir, ".claude", "agents");
    mkdirSync(agents, { recursive: true });
    await wait(300); // let the watcher settle
    const events = () => h?.daemon.eventStore.events({ types: ["library.changed"] }) ?? [];
    const write = (text: string) => writeFileSync(join(agents, "qa.md"), text);

    write('---\nname: qa\ndescription: "ours"\nmodel: sonnet\ntools: Read\n---\nversion one\n');
    await until(() => events().length >= 1, "the first change");
    expect(events().at(-1)?.data).toMatchObject({
      kind: "agent",
      name: "qa",
      scope: "repo",
      ok: true,
    });
    expect(
      (await h.client.call<{ library: { problems: unknown[] } }>("status")).library.problems,
    ).toEqual([]);

    write("---\nname: qa\nmodel: nope\n---\nbroken\n");
    await until(() => events().some((e) => e.data["ok"] === false), "the broken edit");
    const status = await h.client.call<{
      library: { problems: { file: string; error: string }[] };
    }>("status");
    expect(status.library.problems).toHaveLength(1);
    expect(status.library.problems[0]?.file).toBe(".claude/agents/qa.md");

    write('---\nname: qa\ndescription: "ours"\nmodel: sonnet\ntools: Read\n---\nversion two\n');
    await until(() => events().filter((e) => e.data["ok"] === true).length >= 2, "the fix");
    await wait(LIBRARY_DEBOUNCE_MS + 100);
    expect(
      (await h.client.call<{ library: { problems: unknown[] } }>("status")).library.problems,
    ).toEqual([]);
  });

  it("notices CLAUDE.md edits", async () => {
    home = mkdtempSync(join(tmpdir(), "nw-home-"));
    h = await startHarness({ services: [libraryService(home)] });
    await wait(300);
    writeFileSync(join(h.repo.dir, "CLAUDE.md"), "new rules\n");
    await until(
      () => (h?.daemon.eventStore.events({ types: ["library.changed"] }).length ?? 0) > 0,
      "the change",
    );
    expect(h.daemon.eventStore.events({ types: ["library.changed"] })[0]?.data).toMatchObject({
      kind: "claude-md",
    });
  });
});
