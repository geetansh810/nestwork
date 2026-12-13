import { render } from "ink-testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "./app.js";
import { DEMO_MODULES, demoActions, demoModel } from "./demo/index.js";
import { noActions, type Actions } from "./model/actions.js";
import { DashboardStore } from "./model/store.js";

const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
let unmount: (() => void) | undefined;
afterEach(() => unmount?.());

function mount(page: number, size = { columns: 120, rows: 36 }, extra: Partial<Actions> = {}) {
  const vm = demoModel();
  const calls: string[] = [];
  const actions: Actions = {
    ...demoActions(vm),
    setConfig: (p, v) => (calls.push(`config ${p}=${JSON.stringify(v)}`), Promise.resolve()),
    setMode: (m) => (calls.push(`mode ${m}`), Promise.resolve()),
    exportCsv: (name, _h, rows) => (
      calls.push(`export ${name} ${rows.length}`),
      Promise.resolve(`${name}.csv`)
    ),
    ...extra,
  };
  const app = render(
    <App
      store={new DashboardStore(vm)}
      actions={actions}
      initialPage={page}
      size={size}
      theme={{ color: false }}
      reducedMotion
    />,
  );
  unmount = app.unmount;
  const press = async (keys: string) => {
    app.stdin.write(keys);
    await settle();
    return app.lastFrame() ?? "";
  };
  return {
    press,
    calls,
    frame: async () => (await settle(), app.lastFrame() ?? ""),
    actions: noActions,
  };
}

describe("work log (screen 9)", () => {
  it("120 x 36", async () => {
    const out = await mount(2).frame();
    expect(out).toMatchSnapshot();
    for (const t of [
      "nestwork_  dir ~/code/shop-web  ⎇ main  · work log",
      "1,932 events today · 41 tasks · 9 agents",
      "find",
      "agent: all",
      "kind: test, gate, route, git",
      "following",
      "21:42",
      "✓ vitest --changed · 18 passed",
      "◐ push feat/settings-tabs waits for you",
      "showing 14 of 213 matching",
      "ENTRY 21:42",
    ]) {
      expect(out, t).toContain(t);
    }
  });
  it("80 x 24 has no entry panel", async () => {
    const out = await mount(2, { columns: 80, rows: 24 }).frame();
    expect(out).toMatchSnapshot();
    expect(out).not.toContain("ENTRY");
  });
  it("kind filter cycles, find narrows, selection opens the entry", async () => {
    const { press } = mount(2);
    await settle();
    let out = await press("k");
    expect(out).toContain("kind: test ");
    expect(out).not.toContain("route");
    for (let i = 0; i < 3; i++) await press("k");
    expect(await press("k")).toContain("kind: test, gate, route, git");
    await press("/");
    out = await press("qa-1");
    expect(out).toContain("checkout.spec 3/20 failed");
    expect(out).not.toContain("tsc --noEmit");
    out = await press("\r");
    expect(out).toContain("ENTRY 21:39 · qa-1 · T-414");
    expect(out).toContain("npx vitest");
    expect(out).toContain("--repeat 20");
  });
  it("e exports what is shown", async () => {
    const { press, calls } = mount(2);
    await settle();
    await press("e");
    expect(calls).toContain("export work-log 14");
  });
});

describe("cost (screen 12)", () => {
  it("120 x 36", async () => {
    const out = await mount(5).frame();
    expect(out).toMatchSnapshot();
    for (const t of [
      "tokens today",
      "412k",
      "across 41 tasks",
      "saved vs all-opus",
      "claude usage",
      "58%",
      "tokens per merged task",
      "BY TASK",
      "search-v2 plan",
      "◐ waiting",
      "✓ done",
      "BY MODEL",
      "sonnet",
      "289k",
    ]) {
      expect(out, t).toContain(t);
    }
  });
  it("t switches to the week and g changes the grouping", async () => {
    const { press } = mount(5);
    await settle();
    expect(await press("t")).toContain("tokens this week");
    expect(await press("g")).toContain("BY AGENT");
  });
});

describe("settings (screen 13)", () => {
  it("120 x 36", async () => {
    const out = await mount(6).frame();
    expect(out).toMatchSnapshot();
    for (const t of [
      "LIMITS",
      "max cpu",
      "‹ 75% ›",
      "PACING",
      "usage pacing",
      "night shift",
      "MODELS",
      "SAFETY",
      "ask me",
      "LOOK",
      "LOGIN AND DATA",
      "PIPELINE",
      "FROM CLAUDE.MD",
      "GIT",
      "default 75%",
      "saved to .nestwork/config.yaml · shared with the team",
    ]) {
      expect(out, t).toContain(t);
    }
  });
  it("80 x 24 stacks the panels", async () => {
    expect(await mount(6, { columns: 80, rows: 24 }).frame()).toMatchSnapshot();
  });
  it("80 x 24 scrolls to the focused row without squeezing", async () => {
    const { press } = mount(6, { columns: 80, rows: 24 });
    await settle();
    // Up from the first row wraps to the last.
    const out = await press("\u001B[A");
    expect(out).toContain("agent commits");
    expect(out).toContain("copy uncommitted files");
    expect(out).toContain("GIT");
    expect(out).not.toContain("LIMITS");
    expect(out.split("\n").length).toBeLessThanOrEqual(24);
  });
  it("left and right change a number, saved through config.set", async () => {
    const { press, calls } = mount(6);
    await settle();
    expect(await press("\u001B[C")).toContain("80%");
    expect(calls).toContain("config limits.maxCpu=80");
    await press("\u001B[D");
    await press("\u001B[D");
    expect(calls).toContain("config limits.maxCpu=70");
  });
  it("down moves to the next row, and a toggle flips", async () => {
    const { press, calls } = mount(6);
    for (let i = 0; i < 4; i++) await press("\u001B[B");
    await press("\u001B[C");
    expect(calls).toContain("config pacing.enabled=false");
  });
  it("enter edits a text row and writes it on enter", async () => {
    const { press, calls } = mount(6);
    for (let i = 0; i < 3; i++) await press("\u001B[B");
    let out = await press("\r");
    expect(out).toContain("3001-3020▍");
    for (let i = 0; i < 9; i++) await press("\u007F");
    await press("4000-4010");
    await press("\r");
    expect(calls).toContain('config limits.ports="4000-4010"');
    out = await press("");
    expect(out).toContain("4000-4010");
  });
  it("r resets to the default, and the mode row uses mode.set", async () => {
    const { press, calls } = mount(6);
    await press("\u001B[C");
    await press("r");
    expect(calls.at(-1)).toBe("config limits.maxCpu=75");
    for (let i = 0; i < 17; i++) await press("\u001B[B");
    await press("\u001B[C");
    expect(calls.some((c) => c.startsWith("mode "))).toBe(true);
  });
});

describe("replay and why", () => {
  it("r shows the run behind a row, scrolls, and esc closes it", async () => {
    const lines = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`);
    const vm = demoModel();
    const rows = vm.workLog.map((r) => ({ ...r, ref: { runId: "r1" } }));
    const asked: string[] = [];
    const { press } = mount(2, undefined, {
      loadLog: () => Promise.resolve({ rows, total: rows.length }),
      loadTranscript: (kind, ref) => {
        asked.push(`${kind} ${ref.runId}`);
        return Promise.resolve({ title: "dev-1 · step 7", lines });
      },
    });
    await press("");
    let out = await press("r");
    expect(asked).toEqual(["replay r1"]);
    expect(out).toContain("line 1");
    expect(out).toContain("of 60");
    out = await press("j");
    expect(out).not.toContain("line 1\n");
    await press("\u001B");
    await new Promise((r) => setTimeout(r, 100));
    expect(await press("")).not.toContain("of 60");
    await press("w");
    expect(asked).toEqual(["replay r1", "why r1"]);
  });
});

describe("modules (screen 10)", () => {
  it("120 x 36", async () => {
    const out = await mount(3).frame();
    expect(out).toMatchSnapshot();
    for (const t of [
      "· modules",
      "8 of 8 on · config .nestwork/config.yaml",
      "Lean mode",
      "today: 14 duplicates flagged · 5 shortcuts noted",
      "1,284 files indexed · 212 summaries reused today",
      "today: 23 passed · 2 failed · 1 sent to you",
      "8 agents: 5 from repo, 3 built-in · 14 skills",
      "today: +6 entries · 3 verified · 1 flagged stale",
      "overlapping plugins: none found",
    ]) {
      expect(out).toContain(t);
    }
  });

  it("space turns a module off and on, and enter shows what it does", async () => {
    const { press, calls } = mount(3);
    await press("");
    let out = await press(" ");
    expect(calls).toContain("config lean.enabled=false");
    expect(out).toContain("7 of 8 on");
    out = await press("\r");
    expect(out).toContain("config: lean.enabled");
    await press(" ");
    expect(calls.at(-1)).toBe("config lean.enabled=true");
  });

  it("says a module with no switch cannot be turned off", async () => {
    const { press, calls } = mount(3);
    await press("\u001B[C");
    expect(await press(" ")).toContain("Cost band has no switch.");
    expect(calls).toEqual([]);
  });

  it("turns off a module an installed plugin already covers", async () => {
    const out = await mount(3, undefined, {
      loadModules: () =>
        Promise.resolve({
          ...DEMO_MODULES,
          overlaps: [{ module: "lean", plugin: "ponytail@market" }],
        }),
    }).frame();
    expect(out).toContain("off · ponytail");
    expect(out).toContain("overlapping plugins: ponytail@market");
  });
});

describe("journal (screen 11)", () => {
  it("120 x 36", async () => {
    const out = await mount(4).frame();
    for (const t of [
      "· journal",
      "10 entries · 7 verified · 2 unverified · 1 stale",
      "all kinds",
      "Auth tokens are checked in AuthFilter",
      "FINDING · verified",
      "used by 7 later runs",
      "export to LEARNINGS.md",
      "code changed since, check again",
    ]) {
      expect(out).toContain(t);
    }
  });

  it("filters, verifies, removes on the second x, and exports", async () => {
    const done: string[] = [];
    const { press } = mount(4, undefined, {
      verifyNote: (id) => (done.push(`verify ${id}`), Promise.resolve()),
      removeNote: (id) => (done.push(`remove ${id}`), Promise.resolve()),
      exportJournal: () => (done.push("export"), Promise.resolve("LEARNINGS.md")),
    });
    await press("");
    let out = await press("t");
    expect(out).not.toContain("plan.md for search-v2");
    await press("v");
    out = await press("x");
    expect(out).toContain("Press x again");
    expect(done).toEqual(["verify 1"]);
    await press("x");
    await press("e");
    expect(done).toEqual(["verify 1", "remove 1", "export"]);
  });

  it("finds by text", async () => {
    const { press } = mount(4);
    await press("");
    await press("/");
    const out = await press("canvas");
    expect(out).toContain("Vitest needs");
    expect(out).not.toContain("Auth tokens");
  });
});
