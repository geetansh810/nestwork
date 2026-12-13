import { afterEach, describe, expect, it } from "vitest";
import { startHarness, type Harness } from "../../daemon/src/test-helpers.js";
import { connectFrom, snapshot } from "./daemon.js";
import { describeRow, groups, statusText } from "./model.js";

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

describe("the VS Code panel's view of a daemon", () => {
  it("finds the daemon, groups the tasks and offers what each allows", async () => {
    h = await startHarness();
    const task = await h.client.call<{ id: number }>("run.enqueue", { title: "Add dark mode" });
    await h.client.call("pause", { target: task.id });

    const client = await connectFrom(h.repo.dir);
    if (!client) throw new Error("no daemon found");
    const data = await snapshot(client);
    client.close();

    expect(groups(data)).toMatchObject([
      { label: "Paused (1)", rows: [{ label: "Add dark mode", kind: "paused" }] },
    ]);
    expect(statusText(data)).toContain("0 running · 0 need you");
  });

  it("shows a waiting task with its question", () => {
    const approval = {
      id: 1,
      taskId: 1,
      step: 4,
      kind: "plan" as const,
      summary: "Two files change.",
      requestedAt: 0,
    };
    const [group] = groups({
      mode: "gated",
      approvals: [approval],
      tasks: [
        {
          id: 1,
          slug: "a",
          title: "A",
          track: "quick",
          pipeline: "quick",
          state: "needs_you",
          currentStep: 4,
          base: "main",
          branch: "",
          worktree: "",
          dependsOn: [],
          files: [],
          priority: 0,
          night: false,
        },
      ],
    });
    const row = group?.rows[0];
    expect(row).toMatchObject({ kind: "approval", description: "#1 · approve the plan" });
    expect(row && describeRow(row)).toContain("Two files change.");
  });
});
