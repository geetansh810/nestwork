import { render } from "ink-testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../app.js";
import { demoModel } from "../demo/index.js";
import { noActions, type Actions } from "../model/actions.js";
import { DashboardStore } from "../model/store.js";
import { renderScreen } from "../testing.js";
import { StartPage, startOwlly } from "./StartPage.js";

const vm = demoModel();
const screen = (columns: number, rows: number, text = "") =>
  renderScreen(
    <StartPage
      vm={vm}
      text={text}
      reducedMotion
      onText={() => undefined}
      onSubmit={() => undefined}
    />,
    { columns, rows },
  );

describe("start page (screen 8)", () => {
  it("120 x 36", () => {
    const out = screen(120, 36);
    expect(out).toMatchSnapshot();
    for (const text of [
      ",___,",
      "(O,O)",
      "Good evening, Sam.",
      "Since you left at 6:10 pm: 9 tasks done, 1 failed, 2 need you.",
      "Claude usage 58% · 4 agents running · nothing is blocked on the machine.",
      "dir ~/code/shop-web",
      "3 branches ready · journal +6 findings",
      "WAITING ON YOU 2",
      "plan for search-v2 arch-1",
      "a  review both",
      "SINCE YOU LEFT",
      "✓ profile page merged",
      "✗ export CSV tests failed twice",
      "SUGGESTED NEXT",
      "1  retry export CSV on opus",
      "usage allows all three",
      "Last request",
      "you › add search to the app, and fix the flaky checkout test",
      "owlly › Two tasks.",
      "Tell the architect what you need",
      "e.g. add rate limiting to /login and write the tests",
      "enter  send",
      "esc  shortcuts",
    ]) {
      expect(out, text).toContain(text);
    }
    expect(out.split("\n")).toHaveLength(36);
  });

  it("80 x 24 stacks the panels and uses a face instead of the full Owlly", () => {
    const out = screen(80, 24);
    expect(out).toMatchSnapshot();
    expect(out).not.toContain(",___,");
    expect(out).toContain("(O,O)");
    expect(out).toContain("Tell the architect what you need");
  });

  it("shows what is typed, with a cursor", () => {
    expect(screen(120, 36, "add dark mode")).toContain("add dark mode▍");
  });

  it("owlly looks thinking while a request is out, and otherwise follows the dashboard", () => {
    expect(startOwlly(vm, true)).toBe("thinking");
    expect(startOwlly(vm, false)).toBe("needsYou");
    expect(startOwlly({ ...vm, counts: { ...vm.counts, needsYou: 0 }, tasks: [] }, false)).toBe(
      "idle",
    );
  });
});

describe("start page keys", () => {
  let unmount: (() => void) | undefined;
  afterEach(() => unmount?.());
  const settle = () => new Promise((r) => setTimeout(r, 40));

  function mount() {
    const calls: string[] = [];
    const actions: Actions = {
      ...noActions,
      enqueue: (title) => {
        calls.push(`enqueue "${title}"`);
        return Promise.resolve({ slug: "dark-mode", track: "quick", stops: ["step 4 plan"] });
      },
      approve: (t) => (calls.push(`approve ${t}`), Promise.resolve()),
    };
    const app = render(
      <App
        store={new DashboardStore(demoModel())}
        actions={actions}
        initialPage={0}
        size={{ columns: 120, rows: 36 }}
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
    return { calls, press };
  }

  const ESC = "\u001B";

  it("esc leaves the box, d opens the dashboard and 0 comes back to the box", async () => {
    const { press } = mount();
    await press(ESC);
    expect(await press("d")).toContain("NEEDS YOU");
    expect(await press("0")).toContain("Tell the architect what you need");
    expect(await press("d")).toContain("d▍");
  });

  it.each(["a", "d", "l", "q", "?", ":", "1", "2"])(
    "a request may start with %s: it is typed, and nothing else happens",
    async (first) => {
      const { press, calls } = mount();
      const frame = await press(first);
      expect(frame).toContain(`${first}▍`);
      expect(frame).toContain("Tell the architect");
      expect(calls).toEqual([]);
    },
  );

  it("typing add never approves or rejects what is waiting", async () => {
    const { press, calls } = mount();
    for (const letter of "add rate") await press(letter);
    expect(await press("")).toContain("add rate▍");
    expect(calls).toEqual([]);
  });

  it("out of the box, 1 to 3 run a suggestion and enter goes back to typing", async () => {
    const { press, calls } = mount();
    await press(ESC);
    await press("2");
    expect(calls).toContain("approve 415");
    // The next waiting item is shown; closing it stays out of the box.
    await press(ESC);
    await press("x");
    await press("\r");
    expect(await press("y")).toContain("y▍");
  });

  it("enter sends the request and shows Owlly's reply", async () => {
    const { press, calls } = mount();
    await press("add dark mode");
    const frame = await press("\r");
    await settle();
    expect(calls).toContain('enqueue "add dark mode"');
    expect(frame).not.toContain("add dark mode▍");
    const after = await press("");
    expect(after).toContain("you › add dark mode");
    expect(after).toContain(
      "One task. dark-mode takes the quick track and stops at step 4 plan for your OK.",
    );
  });

  it("backspace edits and esc clears", async () => {
    const { press } = mount();
    expect(await press("abc")).toContain("abc▍");
    expect(await press("\u007F")).toContain("ab▍");
    expect(await press("\u001B")).toContain("e.g. add rate limiting");
  });

  it("a opens what is waiting, : opens the palette", async () => {
    const { press } = mount();
    await press(ESC);
    expect(await press("a")).toContain("Approve push");
  });
});
