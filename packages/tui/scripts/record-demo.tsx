// Plays the sample story through the real dashboard and writes each screen to a JSON file,
// which scripts/demo-gif/render.py turns into the GIF in the README.
import { render } from "ink";
import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import { App } from "../src/app.js";
import { demoActions, demoModel } from "../src/demo/index.js";
import { DashboardStore } from "../src/model/store.js";
import type { ViewModel } from "../src/model/types.js";

const SIZE = { columns: 110, rows: 32 };
const SETTLE_MS = 120;
const TYPE_MS = 70;
const KEYS = { enter: "\r", esc: "\u001B", down: "\u001B[B" };

class Output extends EventEmitter {
  columns = SIZE.columns;
  rows = SIZE.rows;
  isTTY = true;
  last = "";
  write = (data: string) => {
    this.last = data;
    return true;
  };
}

class Input extends EventEmitter {
  isTTY = true;
  data: string | null = null;
  send(data: string) {
    this.data = data;
    this.emit("readable");
    this.emit("data", data);
  }
  read = () => {
    const { data } = this;
    this.data = null;
    return data;
  };
  setEncoding() {}
  setRawMode() {}
  resume() {}
  pause() {}
  ref() {}
  unref() {}
}

/** The demo data never changes by itself, so the approval's effect is applied by hand. */
function approved(vm: ViewModel, task: number): ViewModel {
  return {
    ...vm,
    counts: { ...vm.counts, running: vm.counts.running + 1, needsYou: vm.counts.needsYou - 1 },
    tasks: vm.tasks.map((t) =>
      t.id === task ? { ...t, state: "running", step: 7, stepName: "build", at: "21:43" } : t,
    ),
    agents: vm.agents.map((a) =>
      a.task === task ? { ...a, state: "running", text: "search v2" } : a,
    ),
    needsYou: vm.needsYou.filter((n) => n.task !== task),
    approvals: vm.approvals.filter((a) => a.task !== task),
  };
}

const store = new DashboardStore(demoModel());
const stdout = new Output();
const stdin = new Input();
const app = render(
  <App
    store={store}
    actions={{
      ...demoActions(demoModel()),
      approve: (task) => (store.set(approved(demoModel(), task)), Promise.resolve()),
    }}
    size={SIZE}
    theme={{ color: true }}
    reducedMotion
    initialPage={0}
  />,
  {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    debug: true,
    exitOnCtrlC: false,
    patchConsole: false,
  },
);

const frames: { ansi: string; ms: number; caption: string }[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let caption = "";
const shot = async (ms: number) => {
  await wait(SETTLE_MS);
  frames.push({ ansi: stdout.last, ms, caption });
};
const press = async (key: string, ms: number) => {
  stdin.send(key);
  await shot(ms);
};

caption = "Type `owl`, then tell it what you want done";
await shot(1800);
// Must not start with a, d, 1 to 3 or ?: on an empty box those are shortcuts.
for (const letter of "rate limit the login page") await press(letter, TYPE_MS);
await shot(900);
await press(KEYS.enter, 2800);

caption = "Every task and agent in one list, with what needs you on top";
await press("d", 2600);
await press(KEYS.down, 2000);

caption = "Read the plan before any code is written";
await press("a", 3400);
caption = "Approve it, and the agents carry on";
await press("a", 1200);
await press(KEYS.esc, 2400);

caption = "Open any agent to watch its output and its diff";
await press(KEYS.enter, 2600);
await press("2", 3200);
await press(KEYS.esc, 400);

caption = "See where your tokens went";
await press("5", 3400);

app.unmount();
writeFileSync(process.argv[2] ?? "frames.json", JSON.stringify({ size: SIZE, frames }));
process.exit(0);
