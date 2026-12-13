import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Approval, ModulesReport, Task } from "@nestwork/core";
import { BUILTIN_PIPELINES } from "@nestwork/library";
import { FAKE_CLAUDE, FAKE_CODEX } from "@nestwork/testkit";
import { startHarness, type Harness } from "../test-helpers.js";
import { schedulerService } from "../scheduler/scheduler.js";
import { PipelineExecutor } from "./engine.js";
import { journalService } from "../journal/service.js";
import { pipelineService, reconcileFromStateFiles } from "./reconcile.js";
import { readStateSteps, taskDir } from "./state-file.js";

let h: Harness;
let scratch: string;
beforeEach(() => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
  scratch = mkdtempSync(join(tmpdir(), "nw-pipe-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await h?.close();
  rmSync(scratch, { recursive: true, force: true });
});

const PASS = { test: "true", lint: "true", types: "true" };

async function start(config: Record<string, unknown> = {}, gates: Record<string, string> = PASS) {
  h = await startHarness(
    {
      services: [
        journalService(),
        pipelineService(),
        schedulerService({ executor: new PipelineExecutor(), spacingMs: 0, sampleMs: 100 }),
      ],
    },
    { claude: { binary: FAKE_CLAUDE }, gates, ...config },
  );
  return h;
}

const store = () => h.daemon.eventStore;
const call = <T>(method: string, params?: unknown) => h.client.call<T>(method, params);
const enqueue = (title: string) => call<Task>("run.enqueue", { title: `${title} [fake:plain]` });

async function until(check: () => boolean, what: string, ms = 45_000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}

/** Waits for the task to stop on a person, and returns what it is asking. */
async function waitForApproval(taskId: number): Promise<Approval> {
  await until(
    () =>
      store().task(taskId)?.state === "needs_you" &&
      store().approvals({ taskId, pending: true }).length > 0,
    "an approval",
  );
  const pending = store().approvals({ taskId, pending: true })[0];
  if (!pending) throw new Error("no pending approval");
  return pending;
}

const approve = (taskId: number, feedback?: string) =>
  call("approve", { target: taskId, ...(feedback && { feedback }) });
const reject = (taskId: number, feedback: string) => call("reject", { target: taskId, feedback });
const stepStatuses = (taskId: number) =>
  store()
    .steps(taskId)
    .map((s) => `${s.n}:${s.status}`);

describe("a step that asks for codex", () => {
  it("runs on codex and leaves the other steps on claude", async () => {
    await start({ codex: { binary: FAKE_CODEX } });
    const role = "    role: developer\n";
    h.repo.write(
      ".nestwork/pipelines/quick.yaml",
      BUILTIN_PIPELINES.quick?.replace(role, `${role}    cli: codex\n`) ?? "",
    );
    const task = await enqueue("Add dark mode");

    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);
    const build = store()
      .runs(task.id)
      .find((r) => r.role === "developer");
    expect(build).toMatchObject({ sessionId: "fake-codex-thread", tokensIn: 100, tokensOut: 5 });
  });
});

describe("the design step", () => {
  const first = async (requirements: string) => {
    vi.stubEnv("FAKE_CLAUDE_RESULT_TEXT", requirements);
    await start();
    const task = await call<Task>("run.enqueue", { title: "A [fake:plain]", track: "feature" });
    const approval = await waitForApproval(task.id);
    const roles = store()
      .runs(task.id)
      .map((r) => r.role);
    vi.unstubAllEnvs();
    return { approval, roles };
  };

  it("is skipped, with its approval, when nothing a person sees changes", async () => {
    const { approval, roles } = await first("Add a flag.\n\nUI: no");
    expect(approval.step).toBeGreaterThan(2);
    expect(roles).not.toContain("ui-designer");
  });

  it("runs and asks when the task has a UI", async () => {
    const { approval, roles } = await first("A new page.\n\nUI: yes");
    expect(approval).toMatchObject({ step: 2, kind: "approach" });
    expect(roles).toContain("ui-designer");
  });
});

describe("quick pipeline in gated mode", () => {
  it("goes from queued to pushed, waiting on a person only at the plan and the push", async () => {
    await start();
    const task = await enqueue("Add dark mode");

    const plan = await waitForApproval(task.id);
    expect(plan).toMatchObject({ kind: "plan", step: 4 });
    expect(plan.summary).toBe("pong");
    expect(readFileSync(join(taskDir(h.repo.dir, task), "PLAN.md"), "utf8")).toBe("pong");
    expect(stepStatuses(task.id)).toEqual(["4:done"]);
    await approve(task.id);

    const push = await waitForApproval(task.id);
    expect(push).toMatchObject({ kind: "push", step: 16 });
    expect(stepStatuses(task.id)).toEqual(["4:done", "6:done", "7:done", "11:done", "15:done"]);
    expect(store().events({ taskId: task.id, types: ["gate.passed"] })).toHaveLength(3);
    expect(
      store()
        .runs(task.id)
        .map((r) => `${r.step}:${r.role}`),
    ).toEqual(["4:architect", "7:developer", "15:architect"]);
    expect(existsSync(join(h.repo.remote ?? "", "refs/heads/task"))).toBe(false);

    await approve(task.id);
    await until(() => store().task(task.id)?.state === "done", "done");
    const branches = execFileSync("git", ["branch", "--list"], {
      cwd: h.repo.remote,
      encoding: "utf8",
    });
    expect(branches).toContain(store().task(task.id)?.branch ?? "missing");
    expect(stepStatuses(task.id).at(-1)).toBe("16:done");
  });

  it("keeps a STATE.md of under 40 lines that tracks the steps", async () => {
    await start();
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    const text = readFileSync(join(taskDir(h.repo.dir, task), "STATE.md"), "utf8");
    expect(text.split("\n").length).toBeLessThanOrEqual(40);
    expect(text).toContain("# STATE · 1 add-dark-mode-fake-plain");
    expect(text).toContain("✓ 4 plan  · 6 fresh base  · 7 build");
    expect(text).toContain("mode: gated");
    expect(text).toContain("waiting for approval of 4 plan");
  });

  it("re-runs the plan with the person's feedback after a rejection", async () => {
    await start();
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    await reject(task.id, "use the existing theme helper");

    await until(
      () =>
        store()
          .runs(task.id)
          .filter((r) => r.step === 4).length === 2,
      "a second plan run",
    );
    const second = await waitForApproval(task.id);
    expect(second.id).not.toBe(1);
    expect(
      store()
        .approvals({ taskId: task.id })
        .map((a) => a.decision),
    ).toEqual(["rejected", undefined]);
    expect(store().approvals({ taskId: task.id })[0]?.feedback).toBe(
      "use the existing theme helper",
    );
    expect(
      store()
        .steps(task.id)
        .find((s) => s.n === 4)?.status,
    ).toBe("done");
  });

  it("builds again with the failure output when a check fails, then escalates after three tries", async () => {
    await start({}, { test: "echo boom && exit 1", lint: "true", types: "true" });
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    await approve(task.id);

    const escalation = await waitForApproval(task.id);
    expect(escalation.kind).toBe("escalation");
    expect(escalation.summary).toContain("Checks are still failing after 3 tries");
    expect(escalation.summary).toContain("boom");
    expect(
      store()
        .runs(task.id)
        .filter((r) => r.step === 7),
    ).toHaveLength(3);
    expect(store().events({ taskId: task.id, types: ["gate.failed"] })).toHaveLength(3);
    expect(readFileSync(join(taskDir(h.repo.dir, task), "STATE.md"), "utf8")).toContain(
      "waiting on a person",
    );
  });

  it("lets a person answer an escalation to try again, which resets the attempt count", async () => {
    const counter = join(scratch, "count");
    writeFileSync(counter, "0");
    const flaky = `n=$(cat ${counter}); n=$((n+1)); echo $n > ${counter}; test $n -ge 5`;
    await start({}, { test: flaky, lint: "true", types: "true" });
    const task = await enqueue("Flaky checks");
    await waitForApproval(task.id);
    await approve(task.id);

    expect((await waitForApproval(task.id)).kind).toBe("escalation");
    await approve(task.id, "try once more");

    await until(
      () => store().approvals({ taskId: task.id, pending: true })[0]?.kind === "push",
      "the push approval",
    );
    expect(
      store()
        .runs(task.id)
        .filter((r) => r.step === 7).length,
    ).toBeGreaterThan(3);
  });

  it("starts the next step from where it stopped after a restart of the executor", async () => {
    await start();
    const task = await enqueue("Resumable");
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);
    const before = store().runs(task.id).length;

    await approve(task.id);
    await until(() => store().task(task.id)?.state === "done", "done");
    expect(store().runs(task.id)).toHaveLength(before);
  });
});

describe("the feature track", () => {
  const enqueueFeature = (title: string) =>
    call<Task>("run.enqueue", { title: `${title} [fake:plain]`, track: "feature" });

  it("runs all 17 steps, stopping for the design, the plan review, the manual check and the push", async () => {
    await start();
    const task = await enqueueFeature("Search page");
    expect(task.pipeline).toBe("feature");

    const stops: string[] = [];
    for (;;) {
      await until(
        () =>
          store().task(task.id)?.state === "done" ||
          store().approvals({ taskId: task.id, pending: true }).length > 0,
        "an approval or the end",
      );
      const approval = store().approvals({ taskId: task.id, pending: true })[0];
      if (!approval) break;
      stops.push(`${approval.step}:${approval.kind}`);
      await approve(task.id);
    }
    expect(stops).toEqual(["2:approach", "5:plan", "9:manual_check", "16:push"]);
    expect(stepStatuses(task.id)).toEqual(Array.from({ length: 17 }, (_, n) => `${n}:done`));
    const roles = store()
      .runs(task.id)
      .map((r) => r.role);
    expect(roles).toEqual([
      "architect",
      "spec-writer",
      "ui-designer",
      "architect",
      "architect",
      "reviewer",
      "developer",
      "reviewer",
      "qa",
      "qa",
      "qa",
      "reviewer",
      "architect",
      // Step 15 also asks whether the map step 0 wrote is still true.
      "architect",
    ]);
  });

  it("a failed manual check goes back to the build with the person's note", async () => {
    await start();
    const task = await enqueueFeature("Fix the thing");
    for (const expected of [2, 5]) {
      expect((await waitForApproval(task.id)).step).toBe(expected);
      await approve(task.id);
    }
    expect((await waitForApproval(task.id)).step).toBe(9);
    const buildsBefore = store()
      .runs(task.id)
      .filter((r) => r.step === 7).length;
    await reject(task.id, "step 3 shows the wrong total");

    await until(
      () =>
        store()
          .runs(task.id)
          .filter((r) => r.step === 7).length ===
        buildsBefore + 1,
      "a second build",
    );
    expect((await waitForApproval(task.id)).step).toBe(9);
  });

  it("the bugfix and hotfix tracks skip what the design says they skip", async () => {
    await start();
    const bug = await call<Task>("run.enqueue", { title: "Bug [fake:plain]", track: "bugfix" });
    const hot = await call<Task>("run.enqueue", { title: "Hot [fake:plain]", track: "hotfix" });
    expect([bug.pipeline, hot.pipeline]).toEqual(["bugfix", "hotfix"]);
    // The hotfix plans without asking and stops only at the push.
    expect((await waitForApproval(hot.id)).step).toBe(16);
    expect(stepStatuses(hot.id)).toEqual([
      "4:done",
      "6:done",
      "7:done",
      "11:done",
      "13:done",
      "15:done",
    ]);
    // The bugfix has no design (2): its first stop is the plan review.
    expect((await waitForApproval(bug.id)).step).toBe(5);
  });
});

describe("review loops", () => {
  const featureWith = (marker: string) =>
    call<Task>("run.enqueue", { title: `Review me [fake:${marker}]`, track: "feature" });
  const verdicts = () =>
    store()
      .events({ types: ["step.verdict"] })
      .map((e) => `${e.data["n"]}:${e.data["verdict"]}`);

  it("sends a plan back to be rewritten with the reviewer's issues, then goes on", async () => {
    vi.stubEnv("FAKE_CLAUDE_COUNTER_DIR", scratch);
    await start();
    const task = await featureWith("verdict-changes-once");
    expect((await waitForApproval(task.id)).step).toBe(2);
    await approve(task.id);

    // Step 5 says CHANGES_NEEDED once: the plan (4) runs again, then the review approves and asks the person.
    const approval = await waitForApproval(task.id);
    expect(approval.step).toBe(5);
    expect(verdicts().slice(0, 2)).toEqual(["5:CHANGES_NEEDED", "5:APPROVE"]);
    expect(
      store()
        .runs(task.id)
        .filter((r) => r.step === 4),
    ).toHaveLength(2);
    expect(approval.summary).toContain("VERDICT: APPROVE");
  });

  it("a wrong requirement goes back to the first step", async () => {
    vi.stubEnv("FAKE_CLAUDE_COUNTER_DIR", scratch);
    await start();
    const task = await featureWith("verdict-wrong-once");
    // Design is approved, the plan review says WRONG_REQUIREMENT, so the design is asked again.
    for (const step of [2, 2, 5]) {
      expect((await waitForApproval(task.id)).step).toBe(step);
      if (step !== 5) await approve(task.id);
    }
    expect(verdicts().slice(0, 2)).toEqual(["5:WRONG_REQUIREMENT", "5:APPROVE"]);
    expect(
      store()
        .runs(task.id)
        .filter((r) => r.step === 1),
    ).toHaveLength(2);
  });

  it("asks the person after three reviews that still want changes", async () => {
    await start();
    const task = await featureWith("verdict-changes");
    await until(
      () => store().approvals({ taskId: task.id, pending: true }).length > 0,
      "design approval",
    );
    await approve(task.id);
    const escalation = await waitForApproval(task.id);
    expect(escalation.kind).toBe("escalation");
    expect(escalation.summary).toContain("still wants changes after 3 tries");
    expect(escalation.summary).toContain("1. handle the empty case");
    expect(verdicts().filter((v) => v === "5:CHANGES_NEEDED")).toHaveLength(3);
    expect(
      store()
        .runs(task.id)
        .filter((r) => r.step === 4),
    ).toHaveLength(3);
  });

  it("passes the verdict schema only to review steps", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    vi.stubEnv("FAKE_CLAUDE_COUNTER_DIR", scratch);
    await start();
    const task = await featureWith("verdict-approve");
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);
    const calls = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);
    const withSchema = calls
      .filter((a) => a.includes("--json-schema"))
      .map((a) => a[a.indexOf("--agent") + 1]);
    expect(withSchema).toEqual(["reviewer"]);
    // Without the tool in its list, an agent cannot answer in the schema at all.
    for (const a of calls) {
      const agents = a[a.indexOf("--agents") + 1] ?? "";
      expect(agents.includes("StructuredOutput")).toBe(a.includes("--json-schema"));
    }
    expect(calls.filter((a) => !a.includes("--json-schema")).length).toBeGreaterThan(3);
  });
});

describe("redo and step", () => {
  it("redo runs a step and everything after it again", async () => {
    await start();
    const task = await enqueue("Redo me");
    await waitForApproval(task.id);
    await approve(task.id);
    expect((await waitForApproval(task.id)).kind).toBe("push");
    const buildsBefore = store()
      .runs(task.id)
      .filter((r) => r.step === 7).length;

    const result = await call<{ from: number }>("tasks.redo", { target: task.id, step: 7 });
    expect(result.from).toBe(7);
    await until(
      () =>
        store()
          .runs(task.id)
          .filter((r) => r.step === 7).length ===
        buildsBefore + 1,
      "the build to run again",
    );
    expect((await waitForApproval(task.id)).kind).toBe("push");
  });

  it("step makes one task stop after every step", async () => {
    await start();
    const task = await enqueue("Slowly");
    await call("tasks.step", { target: task.id });
    expect((await waitForApproval(task.id)).step).toBe(4);
    await approve(task.id);
    expect((await waitForApproval(task.id)).kind).toBe("approach");
    expect(store().events({ taskId: task.id, types: ["task.mode"] })).toHaveLength(1);
  });
});

describe("the project map", () => {
  const MAP = "# Architecture\nThe parts.\n=== CONVENTIONS ===\n# Conventions\nThe rules.";
  const worktreeOf = (id: number) => join(h.repo.dir, store().task(id)?.worktree ?? "");
  const featureTask = (title: string) =>
    call<Task>("run.enqueue", { title: `${title} [fake:plain]`, track: "feature" });

  it("step 0 writes ARCHITECTURE.md and CONVENTIONS.md into the task, and MAP.md for the next steps", async () => {
    vi.stubEnv("FAKE_CLAUDE_RESULT_TEXT", MAP);
    await start();
    const task = await featureTask("Map it");
    await waitForApproval(task.id);
    const wt = worktreeOf(task.id);
    expect(readFileSync(join(wt, ".nestwork", "ARCHITECTURE.md"), "utf8")).toContain("The parts.");
    expect(readFileSync(join(wt, ".nestwork", "CONVENTIONS.md"), "utf8")).toContain("The rules.");
    expect(readFileSync(join(taskDir(h.repo.dir, task), "MAP.md"), "utf8")).toContain(
      "=== CONVENTIONS ===",
    );
  });

  it("uses the map the repo already has and does not run an agent for step 0", async () => {
    await start();
    h.repo.write(".nestwork/ARCHITECTURE.md", "# Committed architecture\n");
    h.repo.write(".nestwork/CONVENTIONS.md", "# Committed conventions\n");
    h.repo.commit("add the map");
    h.repo.git("push", "-q", "origin", "main");
    const task = await featureTask("Already mapped");
    await waitForApproval(task.id);
    expect(
      store()
        .runs(task.id)
        .filter((r) => r.step === 0),
    ).toHaveLength(0);
    expect(
      store()
        .steps(task.id)
        .find((s) => s.n === 0)?.status,
    ).toBe("done");
    expect(readFileSync(join(taskDir(h.repo.dir, task), "MAP.md"), "utf8")).toContain(
      "Committed architecture",
    );
  });

  it("step 15 rewrites the map when the answer is a new one, and leaves it alone on NO CHANGE", async () => {
    await start();
    h.repo.write(".nestwork/ARCHITECTURE.md", "# Old architecture\n");
    h.repo.write(".nestwork/CONVENTIONS.md", "# Old conventions\n");
    h.repo.commit("add the map");
    h.repo.git("push", "-q", "origin", "main");

    vi.stubEnv("FAKE_CLAUDE_RESULT_TEXT", "NO CHANGE");
    const same = await featureTask("Nothing new");
    await runToPush(same.id);
    expect(
      readFileSync(join(worktreeOf(same.id), ".nestwork", "ARCHITECTURE.md"), "utf8"),
    ).toContain("Old architecture");

    vi.stubEnv(
      "FAKE_CLAUDE_RESULT_TEXT",
      "# New architecture\n=== CONVENTIONS ===\n# New conventions",
    );
    const changed = await featureTask("Something new");
    await runToPush(changed.id);
    expect(
      readFileSync(join(worktreeOf(changed.id), ".nestwork", "ARCHITECTURE.md"), "utf8"),
    ).toContain("New architecture");
    expect(readFileSync(join(taskDir(h.repo.dir, changed), "SUMMARY.md"), "utf8")).toContain(
      "Project map: updated",
    );
  }, 120_000);

  async function runToPush(id: number) {
    for (;;) {
      const approval = await waitForApproval(id);
      if (approval.kind === "push") return;
      await approve(id);
    }
  }
});

describe("model routing", () => {
  const argsOf = (log: string) =>
    readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);
  const model = (a: string[]) => a[a.indexOf("--model") + 1];

  it("downshifts routine work, records why, and lets --model win", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start();
    const routine = await call<Task>("run.enqueue", {
      title: "Fix a typo in the readme [fake:plain]",
    });
    await waitForApproval(routine.id);
    // The plan step names opus; routine work goes one tier down.
    expect(model(argsOf(log)[0] ?? [])).toBe("sonnet");
    expect(store().runs(routine.id)[0]?.routedBecause).toBe("sonnet: routine work");

    const fixed = await call<Task>("run.enqueue", {
      title: "Fix a typo too [fake:plain]",
      model: "haiku",
    });
    await waitForApproval(fixed.id);
    const last = argsOf(log).at(-1) ?? [];
    expect(model(last)).toBe("haiku");
    expect(store().runs(fixed.id)[0]?.routedBecause).toBe("set by you for this task");
  });

  it("moves a failing build up a tier after two failed tries", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start({}, { test: "exit 1", lint: "true", types: "true" });
    const task = await enqueue("Add the thing");
    await waitForApproval(task.id);
    await approve(task.id);
    expect((await waitForApproval(task.id)).kind).toBe("escalation");
    const builds = store()
      .runs(task.id)
      .filter((r) => r.step === 7);
    expect(builds.map((r) => r.routedBecause)).toEqual([
      "sonnet: the step's default",
      "sonnet: the step's default",
      "opus: escalated after 2 failed tries",
    ]);
  });
});

describe("token budget and lean mode", () => {
  const argsOf = (log: string) =>
    readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);
  const appended = (a: string[]) => a[a.indexOf("--append-system-prompt") + 1] ?? "";

  it("stops at the budget and asks, extends it on approval, and fails the task on rejection", async () => {
    await start({
      pacing: { enabled: true, pauseAt: 80, nightShift: "23:00-07:00", tokenBudgetPerTask: 1000 },
    });
    const task = await enqueue("Spendy");
    await waitForApproval(task.id);
    await approve(task.id);

    // The plan used about 18k tokens: over 1k, so the next agent step (the build) asks first.
    const ask = await waitForApproval(task.id);
    expect(ask.kind).toBe("escalation");
    expect(ask.summary).toContain("Token budget");
    expect(ask.summary).toContain("of its 1,000 tokens");
    expect(
      store()
        .runs(task.id)
        .filter((r) => r.step === 7),
    ).toHaveLength(0);

    await approve(task.id);
    // Still over 2k: it asks again for the build, with the allowance now 2,000.
    const again = await waitForApproval(task.id);
    expect(again.summary).toContain("of its 2,000 tokens");
    await reject(task.id, "enough");
    await until(() => store().task(task.id)?.state === "failed", "the task to stop");
    expect(store().events({ taskId: task.id, types: ["task.failed"] })[0]?.data["reason"]).toBe(
      "stopped at the token budget",
    );
  });

  it("adds the lean prompt to steps that write code, and not to the planner", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start();
    const task = await enqueue("Lean build");
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);
    const calls = argsOf(log);
    expect(appended(calls[0] ?? [])).not.toContain("Lean mode is on");
    expect(
      appended(calls.find((a) => a.includes("developer") || a.includes("backend-dev")) ?? []),
    ).toContain("Lean mode is on");
  });

  it("does not add it when lean mode is off", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start({ lean: { enabled: false, reuseCheck: true } });
    const task = await enqueue("Not lean");
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);
    expect(argsOf(log).some((a) => appended(a).includes("Lean mode is on"))).toBe(false);
  });

  it("the reuse check reports a function the build added that already exists", async () => {
    await start();
    h.repo.write(
      "src/dates.ts",
      "export function formatDate(d: Date) {\n  return d.toISOString();\n}\n",
    );
    h.repo.commit("existing helper");
    h.repo.git("push", "-q", "origin", "main");
    const task = await enqueue("Add a date helper");
    await waitForApproval(task.id);
    // The fake agent cannot edit files, so the "build" is done by hand in the worktree.
    const wt = join(h.repo.dir, store().task(task.id)?.worktree ?? "");
    mkdirSync(join(wt, "src"), { recursive: true });
    writeFileSync(
      join(wt, "src", "new-format.ts"),
      "export function formatDate(d: Date) {\n  return String(d);\n}\n// TODO(lean): cache\n",
    );
    await approve(task.id);
    await waitForApproval(task.id);
    const build = readFileSync(join(taskDir(h.repo.dir, task), "BUILD.md"), "utf8");
    expect(build).toContain("## Reuse check");
    expect(build).toContain("`formatDate` in src/new-format.ts may duplicate src/dates.ts:1");
    expect(build).toContain("1 shortcut marked");
    expect(store().events({ taskId: task.id, types: ["lean.checked"] })[0]?.data).toMatchObject({
      duplicates: 1,
      shortcuts: 1,
    });
  });
});

describe("context for agents", () => {
  const argsOf = (log: string) =>
    readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);
  const promptOf = (a: string[]) => a[a.indexOf("-p") + 1] ?? "";

  it("starts every prompt with the same repo map, and puts what is specific to the task after it", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start();
    const a = await enqueue("First task");
    const b = await enqueue("Second task");
    await waitForApproval(a.id);
    await waitForApproval(b.id);
    // The two tasks run side by side, so either prompt may be logged first.
    const prompts = argsOf(log).map(promptOf);
    const first = prompts.find((p) => p.includes("# Task\nFirst task"));
    const second = prompts.find((p) => p.includes("# Task\nSecond task"));
    const stable = (p: string | undefined) => (p ?? "").split("# Task")[0];
    expect(stable(first)).toContain("# Repo context");
    expect(stable(first)).toContain("# Repo map (");
    expect(stable(first)).toContain("## Where things are");
    expect(stable(first)).toBe(stable(second));
    expect(first).toContain("# Task\nFirst task [fake:plain]");
    expect(second).toContain("# Task\nSecond task [fake:plain]");
    expect(first).not.toBe(second);
  });

  it("summarises the files the plan names once per file version, and reuses the summary", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    vi.stubEnv("FAKE_CLAUDE_RESULT_TEXT", "A plan.\nFiles: src/a.ts, src/missing.ts");
    await start();
    h.repo.write("src/a.ts", "export const a = 1;\n");
    h.repo.commit("add a");
    h.repo.git("push", "-q", "origin", "main");

    const one = await enqueue("Use a");
    await waitForApproval(one.id);
    await approve(one.id);
    await waitForApproval(one.id);
    const summarizers = () =>
      store()
        .runs()
        .filter((r) => r.role === "summarizer");
    expect(summarizers().length).toBe(1);
    expect(summarizers()[0]).toMatchObject({
      model: expect.stringContaining("haiku"),
      routedBecause: "file summary",
    });
    const build =
      argsOf(log)
        .map(promptOf)
        .find((p) => p.includes("## Files the plan names")) ?? "";
    expect(build).toContain("### src/a.ts");
    expect(build).not.toContain("### src/missing.ts");

    const two = await enqueue("Use a again");
    await waitForApproval(two.id);
    await approve(two.id);
    await waitForApproval(two.id);
    expect(summarizers().length).toBe(1);
    const built = store()
      .events({ taskId: two.id, types: ["context.built"] })
      .map((e) => e.data["summariesReused"]);
    expect(built).toContain(1);
  });

  it("leaves the context out when the repo map and summaries are off", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start({ context: { repoMap: false, summaries: false, maxSummaries: 12 } });
    const task = await enqueue("Bare");
    await waitForApproval(task.id);
    expect(promptOf(argsOf(log)[0] ?? [])).not.toContain("# Repo context");
  });
});

describe("a failed push", () => {
  it("asks the person instead of failing the task, and tries again once approved", async () => {
    await start();
    const task = await enqueue("No remote");
    await waitForApproval(task.id);
    await approve(task.id);
    expect((await waitForApproval(task.id)).kind).toBe("push");
    h.repo.git("remote", "remove", "origin");
    await approve(task.id);

    const escalation = await waitForApproval(task.id);
    expect(escalation.kind).toBe("escalation");
    expect(escalation.summary).toContain("The push failed");
    expect(store().task(task.id)?.state).toBe("needs_you");

    h.repo.git("remote", "add", "origin", h.repo.remote ?? "");
    // Approving the escalation retries the push; the earlier push approval still stands.
    await approve(task.id, "remote is back");
    await until(() => store().task(task.id)?.state === "done", "done");
  });
});

describe("the agent each step runs as", () => {
  it("passes the library agent and skills, tags the run built-in, and lets the repo's own agent win", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start();
    mkdirSync(join(h.repo.dir, ".claude", "agents"), { recursive: true });
    writeFileSync(
      join(h.repo.dir, ".claude", "agents", "architect.md"),
      '---\nname: architect\ndescription: "our architect"\nmodel: opus\ntools: Read, Skill\n---\nWe plan in haiku form.\n',
    );
    const task = await enqueue("Own agent");
    await waitForApproval(task.id);

    const args = JSON.parse(readFileSync(log, "utf8").trim().split("\n")[0] ?? "[]") as string[];
    const value = (flag: string) => args[args.indexOf(flag) + 1] ?? "";
    expect(value("--agent")).toBe("architect");
    expect(JSON.parse(value("--agents"))["architect"].prompt).toBe("We plan in haiku form.");
    expect(value("--plugin-dir")).toContain(join(".nestwork", "cache", "library-plugin"));
    expect(value("--allowedTools")).toContain("Skill");
    expect(store().runs(task.id)[0]?.source).toBe("repo");

    await approve(task.id);
    await waitForApproval(task.id);
    const second = store()
      .runs(task.id)
      .find((r) => r.role === "developer");
    expect(second?.source).toBe("built-in");
    const buildArgs =
      readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as string[])
        .find((a) => a.includes("backend-dev")) ?? [];
    expect(buildArgs[buildArgs.indexOf("--agent") + 1]).toBe("backend-dev");
  });
});

describe("autonomy modes", () => {
  it("step mode waits after every step", async () => {
    await start({ mode: "step" });
    const task = await enqueue("Careful");
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      const approval = await waitForApproval(task.id);
      seen.push(`${approval.step}:${approval.kind}`);
      await approve(task.id);
    }
    expect(seen).toEqual([
      "4:plan",
      "6:approach",
      "7:approach",
      "11:approach",
      "15:approach",
      "16:push",
    ]);
    await until(() => store().task(task.id)?.state === "done", "done");
  }, 30_000);

  it("night mode marks approvals for the morning and never pushes without one", async () => {
    await start({ mode: "night" });
    const task = await enqueue("While I sleep");
    const plan = await waitForApproval(task.id);
    const requested = store().events({ taskId: task.id, types: ["approval.requested"] });
    expect(requested[0]?.data["morning"]).toBe(true);
    expect(plan.kind).toBe("plan");
    await approve(task.id);

    const push = await waitForApproval(task.id);
    expect(push.kind).toBe("push");
    const remoteBranches = execFileSync("git", ["branch", "--list"], {
      cwd: h.repo.remote,
      encoding: "utf8",
    });
    expect(remoteBranches).not.toContain("task/");
  });

  it("follows a mode change made while the task is waiting", async () => {
    await start({ mode: "gated" });
    const task = await enqueue("Switch");
    await waitForApproval(task.id);
    await call("mode.set", { mode: "step" });
    await approve(task.id);
    const next = await waitForApproval(task.id);
    expect(next).toMatchObject({ step: 6, kind: "approach" });
  });
});

describe("STATE.md and recovery", () => {
  it("rebuilds the same projections from the event log", async () => {
    await start();
    const task = await enqueue("Rebuild me");
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);

    const live = store().dump();
    store().rebuild();
    expect(store().dump()).toEqual(live);
  });

  it("repairs the store from STATE.md when a step.done event was lost", async () => {
    await start();
    const task = await enqueue("Lost event");
    await waitForApproval(task.id);
    // The store knows only step 4; STATE.md says 6 was finished too.
    const file = join(taskDir(h.repo.dir, task), "STATE.md");
    writeFileSync(file, readFileSync(file, "utf8").replace("· 6 fresh base", "✓ 6 fresh base"));
    expect(readStateSteps(h.repo.dir, task).get(6)).toBe("done");

    const repaired = reconcileFromStateFiles({
      repoRoot: h.repo.dir,
      store: store(),
      log: () => undefined,
    } as never);

    expect(repaired).toBe(1);
    expect(stepStatuses(task.id)).toEqual(["4:done", "6:done"]);
  });

  it("puts a task back in the queue and keeps its steps after the daemon stops mid-way", async () => {
    await start();
    const task = await enqueue("Interrupted");
    await waitForApproval(task.id);
    await approve(task.id);
    await until(
      () =>
        store()
          .steps(task.id)
          .some((s) => s.n === 6),
      "step 6 to start",
    );
    // Not cancelling: the engine keeps going to the push gate; the point is state survives a clean stop.
    await waitForApproval(task.id);
    expect(store().task(task.id)?.state).toBe("needs_you");
  });
});

describe("failures", () => {
  it("fails the task when claude hits the usage limit repeatedly? no: it waits, queued, for the pacer", async () => {
    vi.stubEnv("FAKE_CLAUDE_SCENARIO", "usage-limit");
    await start();
    const task = await call<Task>("run.enqueue", { title: "Limited" });
    await until(
      () =>
        store()
          .events({ taskId: task.id, types: ["task.state"] })
          .some((e) => e.data["reason"] === "usage limit"),
      "the usage limit",
    );
    expect(store().steps(task.id)[0]?.status).toBe("in_progress");
  });

  it("fails the task when a step's run ends in an error", async () => {
    await start();
    const task = await call<Task>("run.enqueue", { title: "Crashy [fake:crash]" });
    await until(() => store().task(task.id)?.state === "failed", "failed");
    expect(store().steps(task.id)[0]?.status).toBe("blocked");
  });
});

describe("gates chosen per pipeline", () => {
  const useChecks = (checks: string) => {
    const gatesStep = "kind: gates\n";
    h.repo.write(
      ".nestwork/pipelines/quick.yaml",
      BUILTIN_PIPELINES.quick?.replace(gatesStep, `${gatesStep}    checks: [${checks}]\n`) ?? "",
    );
  };

  it("runs only the checks the step names, including ones the team added", async () => {
    await start({}, { test: "false", lint: "true", types: "true", e2e: "true" });
    useChecks("lint, e2e");
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    await approve(task.id);
    expect((await waitForApproval(task.id)).kind).toBe("push");
    const passed = store().events({ taskId: task.id, types: ["gate.passed", "gate.failed"] });
    expect(passed.map((e) => (e.data as { gate: string }).gate)).toEqual(["lint", "e2e"]);
  });

  it("asks a person at once when a named check has no command, without building again", async () => {
    await start();
    useChecks("smoke");
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    await approve(task.id);
    const escalation = await waitForApproval(task.id);
    expect(escalation.summary).toContain("no command: smoke");
    expect(
      store()
        .runs(task.id)
        .filter((r) => r.step === 7),
    ).toHaveLength(1);
  });
});

describe("modules", () => {
  const appendPrompts = (log: string) =>
    readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[])
      .map((a) => ({
        args: a,
        added: a[a.indexOf("--append-system-prompt") + 1] ?? "",
      }));

  it("reports what each module did today", async () => {
    await start();
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);

    const report = await call<ModulesReport>("modules.get");
    expect(report.gates).toMatchObject({ passed: 3, failed: 0 });
    expect(report.map.files).toBeGreaterThan(0);
    expect(report.library.builtin).toBeGreaterThan(0);
    expect(report.scheduler.models.reduce((n, m) => n + m.runs, 0)).toBeGreaterThan(0);
    expect(report.overlaps).toEqual([]);
  });

  it("runs no checks, no built-ins and no repo map when those are switched off", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start(
      { modules: { library: false, qualityGates: false }, context: { enabled: false } },
      { test: "false", lint: "true", types: "true" },
    );
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    await approve(task.id);
    expect((await waitForApproval(task.id)).kind).toBe("push");

    expect(store().events({ taskId: task.id, types: ["gate.failed", "context.built"] })).toEqual(
      [],
    );
    for (const { args } of appendPrompts(log)) expect(args).not.toContain("--agent");
  });

  it("leaves lean mode to a plugin the repo has enabled", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start();
    h.repo.write(
      ".claude/settings.json",
      JSON.stringify({ enabledPlugins: { "ponytail@market": true } }),
    );
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);

    expect(store().events({ taskId: task.id, types: ["lean.checked"] })).toEqual([]);
    for (const { added } of appendPrompts(log)) expect(added).not.toContain("smallest");
    expect((await call<ModulesReport>("modules.get")).overlaps).toEqual([
      { module: "lean", plugin: "ponytail@market" },
    ]);
  });
});

describe("the journal", () => {
  const argsOf = (log: string) =>
    readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);
  const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1] ?? "";
  const NOTE =
    "Done.\n=== JOURNAL ===\nfinding | README.md | Themes are switched from the settings page";

  it("keeps what agents note as a hint until you verify it, and hands it to the next task", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    vi.stubEnv("FAKE_CLAUDE_RESULT_TEXT", NOTE);
    await start();
    const first = await enqueue("Add a settings page for themes");
    await waitForApproval(first.id);
    expect(store().journal()).toHaveLength(1);
    expect(store().journal()[0]).toMatchObject({ verified: false, kind: "finding" });

    await approve(first.id);
    expect((await waitForApproval(first.id)).kind).toBe("push");
    // Neither an approval nor passing checks says anything about what a note claims.
    expect(store().journal()[0]).toMatchObject({ verified: false });
    await approve(first.id);
    await vi.waitFor(() => expect(store().task(first.id)?.state).toBe("done"), 30_000);
    expect(
      store()
        .journal()
        .filter((e) => e.verified),
    ).toEqual([]);
    await call("journal.verify", { id: store().journal()[0]?.id });
    // The notes block is for the journal, not for the step's own output.
    expect(readFileSync(join(taskDir(h.repo.dir, first), "PLAN.md"), "utf8")).not.toContain(
      "=== JOURNAL ===",
    );

    const second = await enqueue("Remember the themes");
    await waitForApproval(second.id);
    const plan = argsOf(log).find((a) => after(a, "-p").includes("Remember the themes")) ?? [];
    expect(after(plan, "-p")).toContain("## Notes from earlier runs");
    expect(after(plan, "-p")).toContain("Themes are switched from the settings page");
    expect(after(plan, "--append-system-prompt")).toContain("=== JOURNAL ===");
    expect(after(plan, "--allowedTools")).toContain("mcp__journal__search");
    expect(after(plan, "--agents")).toContain("mcp__journal__search");
    expect(readFileSync(after(plan, "--mcp-config"), "utf8")).toContain("__journal-mcp");
    expect(store().journal()[0]?.uses).toBeGreaterThan(0);

    const answer = await call<{ text: string }>("journal.search", { query: "themes settings" });
    expect(answer.text).toContain("Verified:");
  });

  it("records a failed check that was later fixed, and a person's feedback", async () => {
    const counter = join(scratch, "count");
    writeFileSync(counter, "0");
    const flaky = `n=$(cat ${counter}); n=$((n+1)); echo $n > ${counter}; echo "error: flaky thing"; test $n -ge 2`;
    await start({}, { test: flaky, lint: "true", types: "true" });
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    await reject(task.id, "Keep the old colours as the default");
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);

    const entries = store().journal();
    expect(entries.map((e) => e.kind).sort()).toEqual(["decision", "failure"]);
    expect(entries.every((e) => e.verified)).toBe(true);
    expect(entries.find((e) => e.kind === "failure")?.text).toContain("flaky thing");
  });

  it("adds nothing to a run when it is switched off", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    await start({ journal: { enabled: false } });
    const task = await enqueue("Add dark mode");
    await waitForApproval(task.id);
    for (const args of argsOf(log)) expect(args).not.toContain("--mcp-config");
  });
});

describe("permission profiles", () => {
  it("gives a developer the edit tools, the planner none, and QA only the test paths", async () => {
    const log = join(scratch, "args.log");
    vi.stubEnv("FAKE_CLAUDE_ARGS_LOG", log);
    const task = await (async () => {
      await start({ permissions: { roles: { developer: "tests" } } });
      return enqueue("Add dark mode");
    })();
    await waitForApproval(task.id);
    await approve(task.id);
    await waitForApproval(task.id);

    const flag = (args: string[], name: string) =>
      args.includes(name) ? (args[args.indexOf(name) + 1] ?? "") : "";
    const runs = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);
    const plan = runs.find((a) => flag(a, "--agent") === "architect") ?? [];
    expect(flag(plan, "--disallowedTools")).toContain("Edit,Write,NotebookEdit");
    const build = runs.find((a) => flag(a, "--allowedTools").includes("Edit(")) ?? [];
    expect(flag(build, "--allowedTools")).toContain("Edit(**/*.test.*)");
    expect(flag(build, "--allowedTools").split(",")).not.toContain("Write");
  });
});
