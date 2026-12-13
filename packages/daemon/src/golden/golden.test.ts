import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import { startHarness, type Harness } from "../test-helpers.js";
import { schedulerService } from "../scheduler/scheduler.js";
import { PipelineExecutor } from "../pipeline/engine.js";
import { pipelineService } from "../pipeline/reconcile.js";
import { addGolden, loadGolden } from "./files.js";
import { skillHealth } from "./health.js";
import type { GoldenSummary } from "./results.js";

let h: Harness;
beforeEach(async () => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
  h = await startHarness(
    {
      services: [
        pipelineService(),
        schedulerService({ executor: new PipelineExecutor(), spacingMs: 0, sampleMs: 100 }),
      ],
    },
    { claude: { binary: FAKE_CLAUDE }, gates: { test: "true", lint: "true", types: "true" } },
  );
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

const call = <T>(method: string, params?: unknown) => h.client.call<T>(method, params);
const summary = async (name: string) =>
  (await call<{ golden: GoldenSummary[] }>("golden.list")).golden.find((g) => g.name === name);

async function runAndWait(name: string, results: number) {
  await call("golden.run", { name });
  await vi.waitFor(
    () => expect(h.daemon.eventStore.events({ types: ["golden.result"] })).toHaveLength(results),
    45_000,
  );
}

describe("golden tasks", () => {
  it("runs from the recorded commit with nobody approving, pushes nothing and compares", async () => {
    const repo = h.repo.dir;
    addGolden(repo, "sample", { task: "Add a thing [fake:plain]", expect: ["test -f hidden.txt"] });
    mkdirSync(join(repo, ".nestwork", "golden", "sample"), { recursive: true });
    writeFileSync(join(repo, ".nestwork", "golden", "sample", "hidden.txt"), "x\n");
    const branches = () => execFileSync("git", ["branch", "-a"], { cwd: repo, encoding: "utf8" });
    const before = branches();

    await runAndWait("sample", 1);
    expect(await summary("sample")).toMatchObject({ last: { passed: true }, running: false });
    const store = h.daemon.eventStore;
    expect(store.approvals()).toEqual([]);
    expect(store.journal()).toEqual([]);
    expect(store.steps(1).map((s) => s.name)).not.toContain("push");
    expect(branches()).toBe(before);
    expect(existsSync(join(repo, ".nestwork", "wt", "golden-sample"))).toBe(false);

    // A check that no longer passes shows against the earlier result.
    const file = join(repo, ".nestwork", "golden", "sample.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace("test -f hidden.txt", "exit 1"));
    await runAndWait("sample", 2);
    const again = await summary("sample");
    expect(again).toMatchObject({ previous: { passed: true }, last: { passed: false } });
    expect(again?.last?.reason).toContain("`exit 1` failed");
  });

  it("never replaces a saved task or reads outside its folder", () => {
    addGolden(h.repo.dir, "one", { task: "t", expect: ["true"] });
    expect(() => addGolden(h.repo.dir, "one", { task: "u", expect: ["true"] })).toThrow("exists");
    expect(() => loadGolden(h.repo.dir, "../config")).toThrow("lowercase");
  });
});

describe("skill health", () => {
  it("counts the tasks where a skill was used and work went back", () => {
    const store = h.daemon.eventStore;
    for (let taskId = 1; taskId <= 5; taskId++) {
      store.append({
        type: "run.tool",
        taskId,
        data: { phase: "call", name: "Skill", input: { skill: "nestwork:write-tests" } },
      });
      if (taskId <= 3)
        store.append({ type: "gate.failed", taskId, data: { gate: "test", output: "" } });
    }
    expect(skillHealth(store)).toEqual([
      { skill: "write-tests", tasks: 5, reworked: 3, reworkedTasks: [1, 2, 3], weak: true },
    ]);
  });
});
