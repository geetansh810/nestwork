import { describe, expect, it } from "vitest";
import { demoModel } from "../demo/index.js";
import { renderScreen } from "../testing.js";
import { ApprovalModal } from "./ApprovalModal.js";
import { DETAIL_KEYS, Detail, outputScrollMax, type DetailState } from "./Detail.js";
import { Help, NewTask, OVERVIEW_HELP } from "./Overlays.js";
import { Palette, buildPaletteItems, matchItems } from "./Palette.js";
import { KeyBar } from "../components/Chrome.js";
import { Box } from "ink";

const vm = demoModel();
const diffState: DetailState = { agent: "fe-dev-1", tab: 2, file: 0, scroll: 0 };

const detail = (columns: number, rows: number, state = diffState) =>
  renderScreen(
    <Box flexDirection="column">
      <Detail vm={vm} state={state} />
      <KeyBar keys={DETAIL_KEYS} face="idle" />
    </Box>,
    { columns, rows },
  );

describe("agent detail (screen 2)", () => {
  it("120 x 36, diff tab", () => {
    const out = detail(120, 36);
    expect(out).toMatchSnapshot();
    for (const text of [
      "nestwork › agents › fe-dev-1 ● running",
      "frontend · sonnet (routed: feature work) · attempt 1 · 42k tokens · 12m",
      "task 412 dark-mode · feature",
      "step 7 build · next: 8 code review by arch-1 · mode gated",
      "CONTEXT",
      "2 diff",
      "+212 -14 · 6 files",
      "file 1 of 6",
      "const { theme, setTheme } = useTheme();",
      "FILES",
      "CHECKS",
      "vitest --changed 18 passed",
      "+ 3 more",
    ]) {
      expect(out, text).toContain(text);
    }
  });

  it("80 x 24 hides the agent list and shows the context on one line", () => {
    const out = detail(80, 24);
    expect(out).toMatchSnapshot();
    expect(out).not.toContain("AGENTS");
  });

  it("output, journal and usage tabs", () => {
    expect(detail(120, 30, { ...diffState, tab: 1 })).toContain("› ✓ 18 passed");
    expect(detail(120, 30, { ...diffState, tab: 3 })).toContain(
      "failure: Theme reset after logout",
    );
    expect(detail(120, 30, { ...diffState, tab: 4 })).toContain("sonnet");
  });

  it("the next file and its position", () => {
    const out = detail(120, 36, { ...diffState, file: 1 });
    expect(out).toContain("file 2 of 6");
    expect(out).toContain("theme/index.ts");
  });
});

describe("approval modal (screen 3)", () => {
  const approval = (n: number) => {
    const found = vm.approvals[n];
    if (!found) throw new Error(`no approval ${n} in the sample state`);
    return found;
  };
  const modal = (
    columns: number,
    rows: number,
    n = 0,
    extra: Partial<Parameters<typeof ApprovalModal>[0]> = {},
  ) =>
    renderScreen(
      <ApprovalModal
        approval={approval(n)}
        total={2}
        feedback="use cursor paging, not offsets"
        typing={false}
        onFeedback={() => undefined}
        onSubmitFeedback={() => undefined}
        {...extra}
      />,
      { columns, rows },
    );

  it("plan at 120 x 36", () => {
    const out = modal(120, 36);
    expect(out).toMatchSnapshot();
    for (const text of [
      "◐ Approve plan · step 5 · arch-1 · 415 search-v2",
      "1 of 2 waiting",
      "feature track · gated · opus · 27k tokens · 4m · 9 files in 3 modules",
      "1 Add a search index table and migration (backend)",
      "On approval, Owlly will",
      "› step 6: start from the latest origin/dev",
      "feedback for the agent (used if you reject)",
      "use cursor paging, not offsets",
      "a  approve",
      "r  reject with feedback",
      "tab  next",
      "esc  later",
    ]) {
      expect(out, text).toContain(text);
    }
  });

  it("push kind uses its own title", () => {
    expect(modal(120, 36, 1)).toContain("Approve push · step 16 · git-1 · 410 settings-tabs");
  });

  it("clips a long plan to the rows it has", () => {
    const out = modal(100, 24);
    expect(out.split("\n").length).toBeLessThanOrEqual(24);
    expect(out).toContain("Approve plan");
    expect(out).toContain("esc  later");
  });

  it("view full shows the file's text instead of the numbered summary", () => {
    const out = modal(120, 36, 0, { fullText: "# Plan\nline one\nline two" });
    expect(out).toContain("line two");
  });
});

describe("command palette (screen 4)", () => {
  const items = buildPaletteItems(vm, ["mode-night"]);

  it("groups actions, recent and go to when the query is empty", () => {
    const out = renderScreen(
      <Palette items={items} query="" selected={0} onQuery={() => undefined} />,
      { columns: 120, rows: 36 },
    );
    expect(out).toMatchSnapshot();
    expect(out).toContain("approve plan search-v2");
  });

  it("finds commands by fuzzy match and lists matches best first", () => {
    const matches = matchItems(items, "appr");
    expect(matches[0]?.item.label).toMatch(/^approve /);
    expect(matches.every((m) => m.item.label.includes("a"))).toBe(true);
    expect(matchItems(items, "mode nig")[0]?.item.label).toBe("mode night");
    expect(matchItems(items, "zzzzqq")).toEqual([]);
  });

  it("reaches every action: approve, reject, pause, resume, undo, open, mode, pages, new task, help, quit", () => {
    const types = new Set(items.map((i) => i.command.type));
    for (const t of [
      "approve",
      "rejectOpen",
      "pause",
      "resume",
      "undo",
      "open",
      "mode",
      "page",
      "newTask",
      "help",
      "quit",
    ]) {
      expect(types.has(t as never), t).toBe(true);
    }
  });

  it("shows the typed query and says when nothing matches", () => {
    const out = renderScreen(
      <Palette items={items} query="zzzzqq" selected={0} onQuery={() => undefined} />,
      { columns: 120, rows: 24 },
    );
    expect(out).toContain("Nothing matches.");
  });
});

describe("overlays", () => {
  it("help lists the keys of the current screen", () => {
    const out = renderScreen(<Help screen="dashboard" keys={OVERVIEW_HELP} />, {
      columns: 100,
      rows: 30,
    });
    expect(out).toContain("Keys · dashboard");
    expect(out).toContain("command palette");
    expect(out).toMatchSnapshot();
  });
  it("new task asks what to do", () => {
    const out = renderScreen(
      <NewTask text="" onChange={() => undefined} onSubmit={() => undefined} />,
      { columns: 100, rows: 24 },
    );
    expect(out).toContain("what should Nestwork do?");
  });
});

describe("long output on the agent screen", () => {
  const long = `first line of the answer\n\t${"and a very long one ".repeat(30)}\nTHE END`;
  const vm = demoModel();
  if (vm.detail) vm.detail.output = [{ text: long }];
  const at = (scroll: number) =>
    renderScreen(<Detail vm={vm} state={{ ...diffState, tab: 1, scroll }} />, {
      columns: 100,
      rows: 16,
    });

  it("wraps inside the terminal and shows the end", () => {
    const lines = at(0).split("\n");
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(100);
    expect(lines.length).toBeLessThanOrEqual(15);
    expect(at(0)).toContain("THE END");
    expect(at(0)).not.toContain("first line");
  });

  it("scrolls back to the start", () => {
    const max = vm.detail ? outputScrollMax(vm.detail, 100, 16) : 0;
    expect(max).toBeGreaterThan(0);
    expect(at(max)).toContain("first line");
  });
});
