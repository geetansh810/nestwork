import { render } from "ink-testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "./app.js";
import { demoModel } from "./demo/index.js";
import { DashboardStore } from "./model/store.js";
import type { AgentVm, ViewModel } from "./model/types.js";

const KEY_TO_SCREEN_BUDGET_MS = 100;
const AGENTS = 15;
let unmount: (() => void) | undefined;
afterEach(() => unmount?.());

function crowded(): ViewModel {
  const vm = demoModel();
  const agents: AgentVm[] = Array.from({ length: AGENTS }, (_, i) => ({
    name: `dev-${i + 1}`,
    role: "dev",
    model: "sonnet",
    task: 400 + i,
    text: `streaming ${i}`,
    state: "running",
    tokens: 1000 * i,
    minutes: i,
    source: "built-in",
  }));
  return { ...vm, agents, counts: { ...vm.counts, running: AGENTS } };
}

describe("key to screen with 15 agents streaming", () => {
  it("a key press reaches the screen in under 100 ms while updates arrive", async () => {
    const store = new DashboardStore(crowded());
    const app = render(
      <App
        store={store}
        size={{ columns: 120, rows: 36 }}
        theme={{ color: false }}
        reducedMotion
      />,
    );
    unmount = app.unmount;
    await new Promise((r) => setTimeout(r, 50));

    // Fifteen agents each updating about 10 times a second.
    const feed = setInterval(() => {
      const vm = crowded();
      vm.agents = vm.agents.map((a) => ({
        ...a,
        tokens: a.tokens + Math.floor(Math.random() * 100),
      }));
      store.set(vm);
    }, 7);

    const times: number[] = [];
    for (let i = 0; i < 10; i++) {
      const start = performance.now();
      app.stdin.write("\u001B[B");
      while (
        !app.lastFrame()?.includes(`▎● dev-${Math.min(i + 2, AGENTS)}`) &&
        performance.now() - start < 2000
      ) {
        await new Promise((r) => setTimeout(r, 2));
      }
      times.push(performance.now() - start);
    }
    clearInterval(feed);
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] ?? Infinity;
    expect(median).toBeLessThan(KEY_TO_SCREEN_BUDGET_MS);
  });
});
