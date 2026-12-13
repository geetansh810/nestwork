import { render } from "ink-testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { App, initialUi, uiReducer } from "./app.js";
import { demoModel } from "./demo/index.js";
import { DashboardStore, MAX_REDRAWS_PER_SECOND } from "./model/store.js";
import { offlineModel } from "./model/live.js";

const settle = () => new Promise((r) => setTimeout(r, 30));
let unmount: (() => void) | undefined;
afterEach(() => unmount?.());

function mount(store = new DashboardStore(demoModel())) {
  const app = render(
    <App store={store} size={{ columns: 120, rows: 36 }} theme={{ color: false }} reducedMotion />,
  );
  unmount = app.unmount;
  return { app, store };
}

describe("App", () => {
  it("draws the overview and moves the selection with the arrow keys", async () => {
    const { app } = mount();
    await settle();
    expect(app.lastFrame()).toContain("▎● fe-dev-1");
    app.stdin.write("\u001B[B");
    await settle();
    expect(app.lastFrame()).toContain("▎● be-dev-1");
    app.stdin.write("k");
    await settle();
    expect(app.lastFrame()).toContain("▎● fe-dev-1");
  });

  it("switches pages with the number keys and keeps the header and key bar", async () => {
    const { app } = mount();
    app.stdin.write("5");
    await settle();
    const frame = app.lastFrame() ?? "";
    expect(frame).toContain("5 cost");
    expect(frame).toContain("nestwork_  dir ~/code/shop-web");
    expect(frame).toContain("1-6  pages");
  });

  it("says the daemon is off when none answers", async () => {
    const { app } = mount(new DashboardStore(offlineModel("/work/shop")));
    await settle();
    expect(app.lastFrame()).toContain("Daemon is off. Run `owl up`.");
  });

  it("redraws with new data", async () => {
    const { app, store } = mount();
    const next = demoModel();
    next.counts.needsYou = 7;
    store.set(next);
    await settle();
    expect(app.lastFrame()).toContain("7 need you");
  });
});

describe("uiReducer", () => {
  it("keeps the selection inside the list", () => {
    let state = initialUi();
    state = uiReducer(state, { type: "move", delta: -1, count: 3 });
    expect(state.selected).toBe(0);
    state = uiReducer(state, { type: "move", delta: 5, count: 3 });
    expect(state.selected).toBe(2);
    expect(uiReducer(state, { type: "move", delta: 1, count: 0 }).selected).toBe(0);
  });
  it("ignores pages that do not exist", () => {
    expect(uiReducer(initialUi(), { type: "page", page: 9 }).page).toBe(1);
  });
  it("opens and closes the agent screen, and keeps tabs and files in range", () => {
    let state = uiReducer(initialUi(), { type: "openDetail", agent: "fe-dev-1", tab: 2 });
    expect(state.detail).toEqual({ agent: "fe-dev-1", tab: 2, file: 0, scroll: 0 });
    state = uiReducer(state, { type: "detailTab", tab: 9 });
    expect(state.detail?.tab).toBe(4);
    state = uiReducer(state, { type: "detailFile", delta: 10, count: 6 });
    expect(state.detail?.file).toBe(5);
    state = uiReducer(state, { type: "detailScroll", delta: -5 });
    expect(state.detail?.scroll).toBe(0);
    expect(uiReducer(state, { type: "closeDetail" }).detail).toBeNull();
  });
  it("remembers recent commands, newest first and without repeats", () => {
    let state = initialUi();
    for (const id of ["a", "b", "a", "c"]) state = uiReducer(state, { type: "recent", id });
    expect(state.recent).toEqual(["c", "a", "b"]);
  });
});

describe("DashboardStore throttling", () => {
  it(`batches a burst of updates into far fewer than ${MAX_REDRAWS_PER_SECOND} a second`, async () => {
    const store = new DashboardStore(demoModel());
    for (let i = 0; i < 500; i++) store.set(demoModel());
    await new Promise((r) => setTimeout(r, 100));
    expect(store.notifications).toBeLessThanOrEqual(5);
    expect(store.notifications).toBeGreaterThanOrEqual(2);
    store.dispose();
  });
});
