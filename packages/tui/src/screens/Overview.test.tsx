import { describe, expect, it } from "vitest";
import { demoModel } from "../demo/index.js";
import { renderScreen } from "../testing.js";
import { Overview } from "./Overview.js";
import { orderedTasks, planOverview } from "./plan.js";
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
  it("lists each task once, what waits on you first, and previews the selected one", () => {
    const out = screen(120, 36);
    for (const text of [
      "nestwork_",
      "cpu 61%",
      "claude usage 58%",
      "tokens today 412k",
      "NEEDS YOU",
      "RUNNING",
      "PAUSED",
      "approve push",
      "21:42",
      "approve plan",
      "a approve",
      "r reject",
      "QUEUED 8",
      "waits for cpu",
      "1 overview",
      "6 settings",
    ]) {
      expect(out, text).toContain(text);
    }
    expect(out.match(/settings tabs/g)).toHaveLength(2); // its row, and the preview's title
    expect(out.indexOf("NEEDS YOU")).toBeLessThan(out.indexOf("RUNNING"));
    expect(out.split("\n")).toHaveLength(36);
  });

  it("keeps the pages and keys on the last line at every width", () => {
    for (const columns of [200, 135, 100, 80]) {
      const lines = screen(columns, 30).split("\n");
      expect(lines.at(-1), `${columns}`).toContain("1 overview");
      expect(lines.at(-1), `${columns}`).toContain("help");
      expect(Math.max(...lines.map((l) => l.length)), `${columns}`).toBeLessThanOrEqual(columns);
    }
  });

  it("under 80 columns asks for a wider terminal", () => {
    expect(screen(60, 24)).toContain("at least 80 columns");
  });
});

describe("planOverview: what gives way when rows are short", () => {
  it("shows every task and the preview at 36 rows", () => {
    const plan = planOverview(vm, 36);
    expect(plan.tasks).toHaveLength(7);
    expect(plan.hidden).toBe(0);
    expect(plan.previewLines).toBeGreaterThan(0);
  });

  it("scrolls the list so the selected task is always shown", () => {
    for (let selected = 0; selected < 7; selected++) {
      const plan = planOverview(vm, 16, selected);
      expect(plan.hidden).toBeGreaterThan(0);
      expect(plan.tasks.map((t) => t.id)).toContain(orderedTasks(vm)[selected]?.id);
    }
  });

  it("never draws more rows than there are", () => {
    for (let rows = 10; rows <= 50; rows++)
      expect(screen(120, rows).split("\n").length, `${rows} rows`).toBeLessThanOrEqual(rows);
  });
});
