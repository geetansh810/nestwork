import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTempRepo } from "@nestwork/testkit";
import { startCliHarness, type CliHarness } from "../test-harness.js";
import { CliError, type CommandResult } from "../result.js";
import { runAttach } from "./attach.js";
import {
  runApprove,
  runMode,
  runPause,
  runRedo,
  runReject,
  runResume,
  runStep,
  runUndo,
} from "./control.js";
import { runDoctor } from "./doctor.js";
import { runEject } from "./library.js";
import { formatInitReport, runInit } from "./init.js";
import { parseTaskList, runRun } from "./run.js";
import { runStatus } from "./status.js";

let h: CliHarness | undefined;
let scratch: string;
beforeEach(() => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
  scratch = mkdtempSync(join(tmpdir(), "nw-cli-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await h?.close();
  h = undefined;
  rmSync(scratch, { recursive: true, force: true });
});

const harness = async (extra: Record<string, unknown> = {}) => (h = await startCliHarness(extra));

/** Replaces what differs between runs: paths, pids, clock times, ids of runs. */
function scrub(value: unknown, repoDir?: string): string {
  let text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (repoDir) text = text.replaceAll(repoDir, "<repo>");
  return text
    .replace(/(pid[": ]+)\d+/g, "$1<pid>")
    .replace(/"(startedAt|endedAt|requestedAt|decidedAt|at|resetsAt)": \d+/g, '"$1": <time>')
    .replace(/\b\d{2}:\d{2}:\d{2}\b/g, "<hh:mm:ss>")
    .replace(/r-[0-9a-f]{8}/g, "r-<id>")
    .replace(/"(port)": \d+/g, '"$1": <port>')
    .replace(/"user": "[^"]*"/g, '"user": "<user>"')
    .replace(/@ [0-9a-f]{7}\b/g, "@ <sha>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>");
}

const snap = (result: CommandResult, repoDir?: string) => ({
  exitCode: result.exitCode,
  text: scrub(result.text, repoDir),
  json: scrub(result.data, repoDir),
});

async function until(check: () => boolean, what: string, ms = 20_000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}

const waitForApproval = (id: number) =>
  until(
    () => (h as CliHarness).daemon.eventStore.approvals({ taskId: id, pending: true }).length > 0,
    "an approval",
  );

describe("owl init", () => {
  it("text and JSON", () => {
    const repo = createTempRepo({ remote: true });
    try {
      repo.write(
        "CLAUDE.md",
        "- Test: `pnpm test`\n- Lint and types: `pnpm lint && pnpm typecheck`\n",
      );
      const report = runInit(repo.dir);
      expect({
        text: scrub(formatInitReport(report), repo.dir),
        json: scrub(report, repo.dir),
      }).toMatchSnapshot();
    } finally {
      repo.cleanup();
    }
  });
});

describe("owl run", () => {
  it("queues one task, with options", async () => {
    const { cwd } = await harness();
    const result = await runRun(cwd, "Add dark mode", {
      priority: "3",
      files: "src/theme.ts, src/app.ts",
      night: true,
    });
    expect(snap(result, cwd)).toMatchSnapshot();
  });

  it("queues every item of a task list and skips ticked ones", async () => {
    const { cwd } = await harness({ limits: { maxAgents: 1, maxCpu: 75, maxRamGb: 12 } });
    const file = join(scratch, "tasks.md");
    writeFileSync(
      file,
      "# Todo\n\n- [ ] Fix login redirect\n- [x] Already done\n- Update the readme\n  continued text\n",
    );
    const result = await runRun(cwd, undefined, { from: file });
    expect(snap(result, cwd)).toMatchSnapshot();
  });

  it("parses task lists", () => {
    expect(parseTaskList("- a\n* b\n- [ ] c\n- [x] d\nplain line\n")).toEqual(["a", "b", "c"]);
  });

  it("says what is missing", async () => {
    const { cwd } = await harness();
    await expect(runRun(cwd, undefined, {})).rejects.toThrow(/Say what to do/);
    await expect(runRun(cwd, "x", { after: ["abc"] })).rejects.toThrow(/--after/);
    await expect(runRun(cwd, undefined, { from: join(scratch, "missing.md") })).rejects.toThrow(
      /Cannot read/,
    );
  });

  it("explains when the daemon is not running", async () => {
    const repo = createTempRepo();
    try {
      await expect(runRun(repo.dir, "x", {})).rejects.toThrow(
        "The daemon is not running. Start it with: owl up",
      );
      await expect(runStatus(repo.dir)).rejects.toBeInstanceOf(CliError);
    } finally {
      repo.cleanup();
    }
  });
});

describe("owl status", () => {
  it("is calm when there is nothing to do", async () => {
    const { cwd } = await harness();
    expect(snap(await runStatus(cwd), cwd)).toMatchSnapshot();
  });

  it("lists tasks and exits 2 while something waits on a person", async () => {
    const { cwd, daemon } = await harness();
    await runRun(cwd, "Add dark mode [fake:plain]", {});
    await waitForApproval(1);
    await until(() => daemon.eventStore.task(1)?.state === "needs_you", "needs_you");
    const result = await runStatus(cwd);
    expect(result.exitCode).toBe(2);
    expect(snap(result, cwd)).toMatchSnapshot();
  });
});

describe("approvals", () => {
  it("approve, reject with feedback, and next", async () => {
    const { cwd, daemon } = await harness();
    await runRun(cwd, "Plan me [fake:plain]", {});
    await waitForApproval(1);

    const rejected = await runReject(cwd, "plan-me-fake-plain", "use the helper");
    expect(snap(rejected, cwd)).toMatchSnapshot();
    expect(daemon.eventStore.approvals()[0]?.feedback).toBe("use the helper");

    await until(
      () => daemon.eventStore.approvals({ pending: true }).length === 1,
      "the second plan",
    );
    const approved = await runApprove(cwd, "1");
    expect(snap(approved, cwd)).toMatchSnapshot();

    await until(
      () => daemon.eventStore.approvals({ pending: true })[0]?.kind === "push",
      "the push approval",
    );
    const next = await runApprove(cwd, "plan-me-fake-plain");
    expect(next.text).toContain("push step 16");
  });

  it("explains when nothing is waiting", async () => {
    const { cwd } = await harness({ limits: { maxAgents: 1, maxCpu: 75, maxRamGb: 12 } });
    await runRun(cwd, "Idle [fake:plain]", {});
    await until(() => (h as CliHarness).daemon.eventStore.approvals().length > 0 || true, "x", 50);
    await expect(runApprove(cwd, "no-such-task")).rejects.toThrow(
      'No task or agent matches "no-such-task"',
    );
  });
});

describe("mode, pause, resume, undo", () => {
  it("changes the mode", async () => {
    const { cwd } = await harness();
    const night = await runMode(cwd, "night");
    expect(snap(night, cwd)).toMatchSnapshot();
    expect((await runMode(cwd, "night")).text).toBe("Already in night mode.");
    await expect(runMode(cwd, "reckless")).rejects.toThrow(
      "Mode must be one of: step, gated, night",
    );
  });

  it("pauses and resumes a queued task", async () => {
    const { cwd } = await harness({
      pacing: { enabled: true, pauseAt: 80, nightShift: "23:00-07:00", tokenBudgetPerTask: 1 },
    });
    const task = await runRun(cwd, "Wait for it", { night: true });
    expect(task.exitCode).toBe(0);
    const paused = await runPause(cwd, "1");
    expect(snap(paused, cwd)).toMatchSnapshot();
    const resumed = await runResume(cwd, "1");
    expect(snap(resumed, cwd)).toMatchSnapshot();
  });

  it("undoes the last step back to the previous checkpoint", async () => {
    const { cwd, daemon } = await harness();
    await runRun(cwd, "Undo me [fake:plain]", {});
    await waitForApproval(1);
    await runApprove(cwd, "1");
    await until(
      () => daemon.eventStore.approvals({ pending: true })[0]?.kind === "push",
      "the push approval",
    );

    const result = await runUndo(cwd, "1");
    expect(result.exitCode).toBe(0);
    expect(snap(result, cwd)).toMatchSnapshot();
    expect(daemon.eventStore.task(1)?.state).toBe("paused");
    expect(daemon.eventStore.steps(1).find((s) => s.n === 15)?.status).toBe("not_started");
    expect(daemon.eventStore.steps(1).find((s) => s.n === 11)?.status).toBe("done");
    expect(daemon.eventStore.approvals({ pending: true })).toHaveLength(0);
  });
});

describe("owl attach", () => {
  it("prints the latest events of a task", async () => {
    const { cwd } = await harness();
    await runRun(cwd, "Watch me [fake:plain]", {});
    await waitForApproval(1);
    const result = await runAttach(cwd, "1", { follow: false });
    const { events } = result.data as { events: { type: string }[] };
    expect({
      exitCode: result.exitCode,
      text: scrub(result.text, cwd),
      types: events.map((e) => e.type),
    }).toMatchSnapshot();
  });
});

describe("owl doctor", () => {
  it("checks the toolchain and exits 0 when it is fine", async () => {
    const { cwd } = await harness();
    const result = await runDoctor(cwd);
    expect(result.exitCode).toBe(0);
    const checks = (result.data as { checks: { name: string; status: string }[] }).checks;
    expect(checks.map((c) => `${c.name}:${c.status}`)).toEqual([
      "Node:ok",
      "git:ok",
      "Repository:ok",
      "claude:ok",
      "claude login:ok",
      "Machine:ok",
      "Pipeline:ok",
      "Daemon:ok",
      "Plugins:ok",
      "Agents:ok",
    ]);
    expect(result.text.split("\n").at(-1)).toBe("All good.");
  });

  it("fails when claude is missing", async () => {
    const repo = createTempRepo();
    try {
      repo.write(".nestwork/config.yaml", "claude:\n  binary: /no/such/claude\n");
      const result = await runDoctor(repo.dir);
      expect(result.exitCode).toBe(1);
      expect(result.text).toContain("✗ claude");
    } finally {
      repo.cleanup();
    }
  });
});

describe("owl doctor roles", () => {
  it("lists each role and where it comes from, and a repo agent wins", async () => {
    const { cwd, repo } = await harness();
    repo.write(
      ".claude/agents/qa.md",
      '---\nname: qa\ndescription: "ours"\nmodel: sonnet\ntools: Read\n---\nour qa\n',
    );
    const result = await runDoctor(cwd);
    const data = result.data as { roles: { role: string; source: string }[] };
    expect(data.roles.find((r) => r.role === "qa")?.source).toBe("repo");
    expect(data.roles.find((r) => r.role === "architect")?.source).toBe("built-in");
    expect(result.text).toContain("Roles and where each comes from");
    expect(result.text).toMatch(/qa\s+repo \(\.claude\/agents\/qa\.md\)/);
  });
});

describe("owl eject", () => {
  it("copies a built-in agent into the repo, which then wins", () => {
    const repo = createTempRepo();
    try {
      const result = runEject(repo.dir, "qa");
      expect(result.text).toContain("Copied the built-in agent qa to .claude/agents/qa.md");
      expect(readFileSync(join(repo.dir, ".claude/agents/qa.md"), "utf8")).toContain("name: qa");
      expect(() => runEject(repo.dir, "qa")).toThrow(/already exists/);
      expect(runEject(repo.dir, "qa", { force: true }).exitCode).toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  it("copies a skill, follows role aliases, and refuses unknown names", () => {
    const repo = createTempRepo();
    try {
      expect(runEject(repo.dir, "write-tests", { skill: true }).data).toMatchObject({
        kind: "skill",
        file: ".claude/skills/write-tests/SKILL.md",
      });
      expect(runEject(repo.dir, "developer").data).toMatchObject({
        kind: "agent",
        name: "backend-dev",
      });
      expect(() => runEject(repo.dir, "wizard")).toThrow(
        /No built-in agent or skill named "wizard"/,
      );
    } finally {
      repo.cleanup();
    }
  });
});

describe("owl redo and owl step", () => {
  it("redo reruns from a step and says so", async () => {
    const { cwd, daemon } = await harness();
    await runRun(cwd, "Redo it [fake:plain]", {});
    await waitForApproval(1);
    const result = await runRedo(cwd, "1", "4");
    expect(result.text).toBe("Redoing redo-it-fake-plain from step 4. It is back in the queue.");
    await until(() => daemon.eventStore.approvals({ taskId: 1 }).length >= 2, "the plan again");
    await expect(runRedo(cwd, "1", "99")).rejects.toThrow("The step is a number from 0 to 16");
  });

  it("step makes a task stop after every step, and --off undoes it", async () => {
    const { cwd } = await harness();
    await runRun(cwd, "Slow [fake:plain]", {});
    expect((await runStep(cwd, "1", false)).text).toContain("now stops after every step");
    expect((await runStep(cwd, "1", true)).text).toContain("follows the daemon's usual mode again");
  });
});
