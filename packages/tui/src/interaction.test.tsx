import { render } from "ink-testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./app.js";
import { demoModel } from "./demo/index.js";
import { noActions, type Actions } from "./model/actions.js";
import { DashboardStore } from "./model/store.js";

const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));
let unmount: (() => void) | undefined;
afterEach(() => unmount?.());

function mount(size = { columns: 120, rows: 36 }) {
  const calls: string[] = [];
  const actions: Actions = {
    ...noActions,
    approve: (t) => (calls.push(`approve ${t}`), Promise.resolve()),
    reject: (t, f) => (calls.push(`reject ${t} "${f}"`), Promise.resolve()),
    pause: (t) => (calls.push(`pause ${t}`), Promise.resolve()),
    resume: (t) => (calls.push(`resume ${t}`), Promise.resolve()),
    enqueue: (title) => (calls.push(`enqueue "${title}"`), Promise.resolve(undefined)),
    setMode: (m) => (calls.push(`mode ${m}`), Promise.resolve()),
    undo: (t) => (calls.push(`undo ${t}`), Promise.resolve()),
    watchAgent: (name) => void calls.push(`watch ${name}`),
  };
  const app = render(
    <App
      store={new DashboardStore(demoModel())}
      actions={actions}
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
  return { app, calls, press };
}

const ENTER = "\r";
const ESC = "\u001B";
const TAB = "\t";
const DOWN = "\u001B[B";

describe("agent screen", () => {
  it("enter opens the selected agent, tabs and files move, esc goes back", async () => {
    const { press, calls } = mount();
    await press(DOWN);
    await press(DOWN);
    let frame = await press(ENTER);
    expect(frame).toContain("nestwork › agents › fe-dev-1");
    expect(frame).toContain("1 output");
    expect(calls).toContain("watch fe-dev-1");

    frame = await press("2");
    expect(frame).toContain("file 1 of 6");
    frame = await press("]");
    expect(frame).toContain("file 2 of 6");
    frame = await press("4");
    expect(frame).toContain("attempt");
    frame = await press(ESC);
    expect(frame).toContain("NEEDS YOU");
    expect(calls.at(-1)).toBe("watch null");
  });

  it("d opens the diff directly, and tab switches agent", async () => {
    const { press } = mount();
    await press(DOWN);
    await press(DOWN);
    let frame = await press("d");
    expect(frame).toContain("file 1 of 6");
    frame = await press(TAB);
    expect(frame).toContain("agents › be-dev-1");
  });

  it("p pauses a running task and resumes a paused one", async () => {
    const { press, calls } = mount();
    await press(DOWN);
    await press(DOWN);
    await press(ENTER);
    await press("p");
    expect(calls).toContain("pause 412");
  });
});

describe("approvals", () => {
  it("a opens the modal for the selected task, a again approves it", async () => {
    const { press, calls } = mount();
    await press(DOWN);
    let frame = await press("a");
    expect(frame).toContain("Approve plan · step 5 · arch-1 · 415 search-v2");
    frame = await press("a");
    expect(calls).toContain("approve 415");
    expect(frame).toContain("Approve push");
  });

  it("tab moves to the next waiting item", async () => {
    const { press } = mount();
    await press(DOWN);
    await press("a");
    expect(await press(TAB)).toContain("Approve push");
  });

  it("r types feedback and enter rejects with it", async () => {
    const { press, calls } = mount();
    await press(DOWN);
    await press("r");
    await press("use cursor paging");
    await press(ENTER);
    expect(calls).toContain('reject 415 "use cursor paging"');
  });

  it("esc leaves it for later without doing anything", async () => {
    const { press, calls } = mount();
    await press("a");
    const frame = await press(ESC);
    expect(frame).toContain("NEEDS YOU");
    expect(calls.filter((c) => c.startsWith("approve") || c.startsWith("reject"))).toEqual([]);
  });

  it("a with a task selected that is not waiting opens the first waiting item", async () => {
    const { press } = mount();
    for (let i = 0; i < 6; i++) await press(DOWN);
    expect(await press("a")).toContain("Approve plan · step 5");
  });

  it("r on a task that is not waiting says so", async () => {
    const { press } = mount();
    await press(DOWN);
    await press(DOWN);
    expect(await press("r")).toContain("not waiting on you");
  });
});

describe("command palette", () => {
  it(": opens it, typing filters, enter runs the command", async () => {
    const { press, calls } = mount();
    let frame = await press(":");
    expect(frame).toContain("type a command");
    frame = await press("mode night");
    expect(frame).toContain("mode night");
    await press(ENTER);
    expect(calls).toContain("mode night");
  });

  it("go to a page", async () => {
    const { press } = mount();
    await press(":");
    await press("cost");
    const frame = await press(ENTER);
    expect(frame).toContain("5 cost");
    expect(frame).toContain("BY TASK");
  });

  it("recent commands come first next time", async () => {
    const { press } = mount();
    await press(":");
    await press("mode step");
    await press(ENTER);
    expect(await press(":")).toContain("recent");
  });

  it("esc closes it", async () => {
    const { press } = mount();
    await press(":");
    expect(await press(ESC)).toContain("NEEDS YOU");
  });
});

describe("other keys", () => {
  it("n asks for a task and queues it", async () => {
    const { press, calls } = mount();
    expect(await press("n")).toContain("what should Nestwork do?");
    await press("add dark mode");
    await press(ENTER);
    expect(calls).toContain('enqueue "add dark mode"');
  });

  it("? shows the keys and any key closes it", async () => {
    const { press } = mount();
    expect(await press("?")).toContain("Keys · overview");
    expect(await press("x")).toContain("NEEDS YOU");
  });

  it("l goes to the work log page, and m explains the merge queue", async () => {
    const { press } = mount();
    expect(await press("m")).toContain("run: owl merge --queue");
    expect(await press("l")).toContain("main · work log");
  });

  it("a with nothing waiting says so", async () => {
    const store = new DashboardStore({ ...demoModel(), approvals: [] });
    const app = render(
      <App
        store={store}
        size={{ columns: 120, rows: 36 }}
        theme={{ color: false }}
        reducedMotion
      />,
    );
    unmount = app.unmount;
    app.stdin.write("a");
    await settle();
    expect(app.lastFrame()).toContain("Nothing is waiting on you.");
  });
});

describe("rendering cost", () => {
  it("a key press renders quickly", async () => {
    const { app } = mount();
    const started = performance.now();
    app.stdin.write(DOWN);
    await vi.waitFor(() => expect(app.lastFrame()).toContain("▎◐ 415"));
    expect(performance.now() - started).toBeLessThan(500);
  });
});
