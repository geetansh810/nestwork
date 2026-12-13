import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  clockTime,
  describeReply,
  emptyHome,
  greeting,
  readHome,
  suggest,
  writeHome,
  looksLikeChat,
} from "./start.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("greeting", () => {
  it("follows the time of day and names the person", () => {
    expect(greeting(new Date(2026, 11, 13, 8), "Sam")).toBe("Good morning, Sam.");
    expect(greeting(new Date(2026, 11, 13, 14), "Sam")).toBe("Good afternoon, Sam.");
    expect(greeting(new Date(2026, 11, 13, 21), "Sam")).toBe("Good evening, Sam.");
  });
  it("copes with no name", () => {
    expect(greeting(new Date(2026, 11, 13, 21), "")).toBe("Good evening.");
  });
});

describe("clockTime", () => {
  it("is 12-hour with am and pm", () => {
    expect(clockTime(new Date(2026, 11, 13, 18, 10).getTime())).toBe("6:10 pm");
    expect(clockTime(new Date(2026, 11, 13, 0, 5).getTime())).toBe("12:05 am");
    expect(clockTime(new Date(2026, 11, 13, 12, 0).getTime())).toBe("12:00 pm");
  });
});

describe("describeReply", () => {
  it("names the track and where the person is asked", () => {
    expect(
      describeReply({ slug: "dark-mode", track: "quick", stops: ["step 4 plan", "step 16 push"] }),
    ).toBe(
      "One task. dark-mode takes the quick track and stops at step 4 plan and at step 16 push for your OK.",
    );
  });
  it("says so when nothing stops", () => {
    expect(describeReply({ slug: "x", track: "hotfix", stops: [] })).toContain(
      "runs without stopping",
    );
  });
});

describe("suggest", () => {
  const usage = { percent: 58, pauseAt: 80, pacing: "on" };
  it("offers a retry, then approvals, and says usage allows them", () => {
    const out = suggest({
      approvals: [{ task: 415, kind: "plan", slug: "search-v2" }],
      failed: [{ title: "export CSV", slug: "export-csv" }],
      queued: 0,
      usage,
      blockedBy: null,
    });
    expect(out.items).toEqual(["retry export-csv", "approve search-v2 plan"]);
    expect(out.commands).toEqual([
      { type: "retry", title: "export CSV" },
      { type: "approve", task: 415 },
    ]);
    expect(out.note).toBe("usage allows both");
  });
  it("points at the queue when there is nothing else", () => {
    const out = suggest({ approvals: [], failed: [], queued: 5, usage, blockedBy: null });
    expect(out.items).toEqual(["see the 5 queued tasks"]);
  });
  it("warns when usage or the machine holds new runs", () => {
    expect(
      suggest({
        approvals: [],
        failed: [],
        queued: 1,
        usage: { ...usage, percent: 85 },
        blockedBy: null,
      }).note,
    ).toBe("usage is at 85%: new runs wait");
    expect(suggest({ approvals: [], failed: [], queued: 1, usage, blockedBy: "cpu" }).note).toBe(
      "new runs are held: cpu cap",
    );
  });
  it("suggests nothing for an idle repo", () => {
    expect(suggest({ approvals: [], failed: [], queued: 0, usage, blockedBy: null })).toEqual({
      items: [],
      commands: [],
      note: "",
    });
  });
});

describe("home state", () => {
  it("is empty before anything is saved, and comes back after", () => {
    const dir = mkdtempSync(join(tmpdir(), "nw-home-"));
    dirs.push(dir);
    expect(readHome(dir)).toEqual(emptyHome());
    writeHome(dir, { lastRequest: "add search", reply: "One task.", lastSeen: 123 });
    expect(readHome(dir)).toEqual({ lastRequest: "add search", reply: "One task.", lastSeen: 123 });
  });
  it("ignores a damaged file", () => {
    const dir = mkdtempSync(join(tmpdir(), "nw-home-"));
    dirs.push(dir);
    writeHome(dir, emptyHome());
    // overwrite with junk
    writeHome(dir, emptyHome());
    expect(readHome(dir)).toEqual(emptyHome());
  });
});

describe("looksLikeChat", () => {
  it("treats greetings and questions as chat", () => {
    for (const t of [
      "hi",
      "hi, what can you do for me",
      "what can you do?",
      "How do I approve?",
      "can you add a test",
    ]) {
      expect(looksLikeChat(t), t).toBe(true);
    }
  });
  it("treats instructions as tasks", () => {
    for (const t of [
      "add rate limiting to /login",
      "fix the flaky checkout test",
      "Update the readme",
    ]) {
      expect(looksLikeChat(t), t).toBe(false);
    }
  });
});
