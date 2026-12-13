import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task, Transcript } from "@nestwork/core";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import { PipelineExecutor } from "./pipeline/engine.js";
import { pipelineService } from "./pipeline/reconcile.js";
import { schedulerService } from "./scheduler/scheduler.js";
import { startHarness, type Harness } from "./test-helpers.js";

let h: Harness;
beforeEach(() => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

describe("replay and why", () => {
  it("tells what a run did, and what it was given", async () => {
    h = await startHarness(
      {
        services: [
          pipelineService(),
          schedulerService({ executor: new PipelineExecutor(), spacingMs: 0, sampleMs: 100 }),
        ],
      },
      { claude: { binary: FAKE_CLAUDE } },
    );
    const task = await h.client.call<Task>("run.enqueue", { title: "Add a toggle [fake:tool]" });
    const deadline = Date.now() + 45_000;
    while (h.daemon.eventStore.approvals({ pending: true }).length === 0) {
      if (Date.now() > deadline) throw new Error("timed out waiting for the plan approval");
      await new Promise((r) => setTimeout(r, 40));
    }

    const replay = await h.client.call<Transcript>("run.replay", { target: task.slug });
    expect(replay.title).toContain("architect-1");
    expect(replay.lines.some((l) => l.startsWith("> "))).toBe(true);
    expect(replay.lines.at(-1)).toMatch(/^Ended:/);

    const why = await h.client.call<Transcript>("run.why", { target: task.id, step: 4 });
    const text = why.lines.join("\n");
    expect(text).toContain("Model: ");
    expect(text).toContain("because:");
    expect(text).toContain("Denied tools: Edit, Write, NotebookEdit");
    expect(text).toContain("## Prompt");

    await expect(h.client.call("run.replay", { target: task.id, step: 16 })).rejects.toThrow(
      "No agent run",
    );
  });
});
