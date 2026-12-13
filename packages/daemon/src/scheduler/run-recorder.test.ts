import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClaudeRunner } from "@nestwork/adapter-claude";
import { EventStore } from "@nestwork/store";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import { recordRun } from "./run-recorder.js";

let dir: string;
let store: EventStore;
beforeEach(() => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
  dir = mkdtempSync(join(tmpdir(), "nw-rec-"));
  store = EventStore.open(join(dir, "state.db"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("recordRun", () => {
  it("writes a run.denied event for every denied tool call", async () => {
    const task = store.queueTask({
      slug: "t",
      title: "t",
      track: "quick",
      pipeline: "quick",
      base: "",
      branch: "",
      worktree: "",
      dependsOn: [],
      files: [],
      priority: 0,
      night: true,
    });
    const handle = new ClaudeRunner({ binary: FAKE_CLAUDE }).start({
      cwd: dir,
      prompt: "go [fake:denied]",
    });
    await recordRun(
      store,
      {
        taskId: task.id,
        step: 7,
        agent: "dev-1",
        role: "dev",
        model: "sonnet",
        source: "built-in",
      },
      handle,
    );
    const denied = store.events({ types: ["run.denied"] });
    expect(denied).toHaveLength(1);
    expect(denied[0]?.data).toMatchObject({ name: "Write" });
    expect(denied[0]?.taskId).toBe(task.id);
  });
});
