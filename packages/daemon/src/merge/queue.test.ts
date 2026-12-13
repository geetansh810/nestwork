import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MergeStatus, Task } from "@nestwork/core";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import { startHarness, type Harness } from "../test-helpers.js";
import { PipelineExecutor } from "../pipeline/engine.js";
import { pipelineService } from "../pipeline/reconcile.js";
import { schedulerService } from "../scheduler/scheduler.js";
import { mergeService } from "./service.js";

let h: Harness;
beforeEach(() => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

const PASS = { test: "true", lint: "true", types: "true" };

async function start(gates: Record<string, string> = PASS) {
  h = await startHarness(
    {
      services: [
        mergeService(),
        pipelineService(),
        schedulerService({ executor: new PipelineExecutor(), spacingMs: 0, sampleMs: 100 }),
      ],
    },
    { claude: { binary: FAKE_CLAUDE }, gates },
  );
}

const call = <T>(method: string, params?: unknown) => h.client.call<T>(method, params);
const store = () => h.daemon.eventStore;

async function until(check: () => boolean | Promise<boolean>, what: string, ms = 45_000) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}

/** Runs a quick task through plan and push, leaving its own file on its branch. */
async function finishTask(title: string, file: string): Promise<Task> {
  const task = await call<Task>("run.enqueue", { title: `${title} [fake:plain]` });
  const pending = (kind: string) => () =>
    store().approvals({ taskId: task.id, pending: true })[0]?.kind === kind;
  await until(pending("plan"), "the plan approval");
  const worktree = `${h.repo.dir}/${store().task(task.id)?.worktree}`;
  execFileSync("sh", ["-c", `echo ${task.id} > ${file}`], { cwd: worktree });
  await call("approve", { target: task.id });
  await until(pending("push"), "the push approval");
  await call("approve", { target: task.id });
  await until(() => store().task(task.id)?.state === "done", "done");
  return store().task(task.id) as Task;
}

const merge = async (target?: string) => {
  await call("merge.run", target ? { target } : {});
  let status = await call<MergeStatus>("merge.status");
  await until(async () => {
    status = await call<MergeStatus>("merge.status");
    return !status.running;
  }, "the merge to end");
  return status;
};
const onBase = () => {
  h.repo.git("fetch", "-q", "origin", "main");
  return h.repo.git("ls-tree", "--name-only", "origin/main").split("\n");
};

describe("merge queue", () => {
  it("lands finished branches in order, rebasing the later ones", async () => {
    await start();
    await finishTask("Add alpha", "alpha.txt");
    await finishTask("Add beta", "beta.txt");
    expect((await call<MergeStatus>("merge.status")).items.map((i) => i.state)).toEqual([
      "waiting",
      "waiting",
    ]);
    expect(onBase()).not.toContain("alpha.txt");
    const head = h.repo.git("rev-parse", "HEAD");

    expect((await merge()).items).toEqual([]);
    expect(onBase()).toEqual(expect.arrayContaining(["alpha.txt", "beta.txt"]));
    expect(store().events({ types: ["merge.landed"] })).toHaveLength(2);
    // The developer's own checkout is left where it was.
    expect(h.repo.git("rev-parse", "HEAD")).toBe(head);
  });

  it("holds back a branch that conflicts, and still lands the others", async () => {
    await start();
    await finishTask("First writer", "shared.txt");
    const second = await finishTask("Second writer", "shared.txt");
    await finishTask("Bystander", "other.txt");

    const status = await merge();
    expect(status.items).toMatchObject([{ slug: second.slug, state: "blocked" }]);
    expect(status.items[0]?.detail).toContain("conflicts");
    expect(onBase()).toEqual(expect.arrayContaining(["shared.txt", "other.txt"]));
  });

  it("does not land a branch whose checks fail after the rebase", async () => {
    // Each branch passes alone; together they break the check.
    const alone = "test $(ls *.flag 2>/dev/null | wc -l) -le 1";
    await start({ test: alone, lint: "true", types: "true" });
    await finishTask("One flag", "one.flag");
    const second = await finishTask("Two flags", "two.flag");

    const status = await merge();
    expect(status.items).toMatchObject([
      { slug: second.slug, state: "blocked", detail: "checks failed after rebasing: test" },
    ]);
    expect(onBase()).toContain("one.flag");
    expect(onBase()).not.toContain("two.flag");
  });

  it("can land one task by name", async () => {
    await start();
    await finishTask("Stay behind", "a.txt");
    const chosen = await finishTask("Go now", "b.txt");
    const status = await merge(chosen.slug);
    expect(status.items).toHaveLength(1);
    expect(onBase()).toContain("b.txt");
    expect(onBase()).not.toContain("a.txt");
  });

  it("stops a push that holds a secret, until it is removed", async () => {
    await start();
    const task = await call<Task>("run.enqueue", { title: "Add a client [fake:plain]" });
    const pending = () => store().approvals({ taskId: task.id, pending: true })[0];
    await until(() => pending()?.kind === "plan", "the plan approval");
    const file = `${h.repo.dir}/${store().task(task.id)?.worktree}/client.ts`;
    // Built from parts so this test file does not trip the scan.
    writeFileSync(file, `const id = "AKIA${"ABCDEFGHIJKLMNOP"}";\n`);
    await call("approve", { target: task.id });

    await until(() => pending()?.kind === "push", "the push approval");
    expect(pending()?.summary).toContain("client.ts:1 AWS access key");
    await call("approve", { target: task.id });
    await until(() => pending()?.kind === "escalation", "the block");
    expect(pending()?.summary).toContain("Not pushed");
    expect(store().events({ types: ["git.checkpoint"] }).length).toBeGreaterThan(0);
    expect(h.repo.git("ls-remote", "--heads", "origin")).not.toContain(task.slug);

    writeFileSync(file, "const id = process.env.KEY_ID;\n");
    await call("approve", { target: task.id });
    await until(() => store().task(task.id)?.state === "done", "done");
  });

  it("holds a change to a protected path until the task is named", async () => {
    await start();
    const task = await finishTask("Change CI", "Dockerfile");
    const held = await merge();
    expect(held.items).toMatchObject([{ slug: task.slug, state: "blocked" }]);
    expect(held.items[0]?.detail).toContain(`owl merge ${task.slug}`);
    expect(onBase()).not.toContain("Dockerfile");

    expect((await merge(task.slug)).items).toEqual([]);
    expect(onBase()).toContain("Dockerfile");
  });
});
