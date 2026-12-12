import { describe, expect, it } from "vitest";
import { demoModel } from "../demo/index.js";
import { renderScreen } from "../testing.js";
import { Overview } from "./Overview.js";
import { planOverview } from "./plan.js";
import { Shell } from "./Shell.js";

const vm = demoModel();
const screen = (columns: number, rows: number) =>
  renderScreen(
    <Shell vm={vm} page={1}>
      <Overview vm={vm} selected={0} />
    </Shell>,
    { columns, rows },
  );

describe("overview snapshots from the sample state", () => {
  it.each([
    [120, 36],
    [120, 24],
    [200, 36],
    [80, 26],
    [80, 24],
    [60, 24],
  ])("%i columns x %i rows", (columns, rows) => {
    expect(screen(columns, rows)).toMatchSnapshot();
  });
});

describe("overview content", () => {
  it("shows every design element at 120x36", () => {
    const out = screen(120, 36);
    for (const text of [
      "cpu",
      "61%",
      "/ cap 75",
      "9.8G",
      "claude usage",
      "58%",
      "pacing on",
      "412k",
      "-38% saved",
      "TASKS · PIPELINE 7",
      "410 settings-tabs",
      "git-1 · ◐ needs you",
      "be-dev-2 · ‖ paused · next try on opus",
      "AGENTS 7",
      "NEEDS YOU 2",
      "arch-1 · approve plan",
      "QUEUE 8",
      "waits for cpu",
      "+ 5 more",
      "MERGE QUEUE",
      "feat/settings-tabs",
      "WORK LOG",
    ]) {
      expect(out, text).toContain(text);
    }
    expect(out.split("\n")).toHaveLength(36);
  });

  it("80 columns has a step column and the agent's output, and no tasks panel", () => {
    const out = screen(80, 26);
    expect(out).toContain("step 11");
    expect(out).toContain("18 passed");
    expect(out).not.toContain("TASKS");
    expect(out.split("\n")).toHaveLength(26);
  });

  it("under 80 columns asks for a wider terminal", () => {
    expect(screen(60, 24)).toContain("at least 80 columns");
  });
});

describe("planOverview: what shrinks first when rows are short", () => {
  it("shows every task at 36 rows", () => {
    expect(planOverview(vm, 36)).toMatchObject({ taskRows: 7, taskMore: 0, logLines: 4 });
  });

  it("cuts tasks first, to no fewer than 3 plus a more line", () => {
    const plan = planOverview(vm, 28);
    expect(plan.taskRows).toBeLessThan(7);
    expect(plan.taskRows).toBeGreaterThanOrEqual(3);
    expect(plan.taskMore).toBe(7 - plan.taskRows);
  });

  it("then drops work-log lines, and never hides needs-you", () => {
    const short = planOverview(vm, 24);
    expect(short.taskRows).toBe(3);
    expect(short.logLines).toBeLessThan(4);
    const out = screen(120, 24);
    expect(out).toContain("arch-1 · approve plan");
    expect(out).toContain("git-1 · approve push");
  });
});
