import { render } from "ink";
import { App } from "./app.js";
import { demoActions, demoModel } from "./demo/index.js";
import { LiveSource } from "./model/live-source.js";
import { DashboardStore } from "./model/store.js";
import { offlineModel } from "./model/live.js";
import { detectAscii, detectColor, detectReducedMotion, resolveTheme } from "./theme/detect.js";
import type { ThemeName } from "./theme/theme.js";
import { enterAltScreen } from "./terminal.js";

export interface DashOptions {
  cwd: string;
  demo?: boolean;
  ascii?: boolean;
  noMascot?: boolean;
  theme?: ThemeName | "auto";
  reducedMotion?: boolean;
  initialPage?: number;
  /** Open on the start page instead of the dashboard. */
  start?: boolean;
}

/** Runs the dashboard until the person quits. */
export async function runDash(options: DashOptions): Promise<void> {
  const env = process.env;
  const argv = [
    ...(options.ascii ? ["--ascii"] : []),
    ...(options.noMascot ? ["--no-mascot"] : []),
  ];
  const detect = { env, argv };
  const theme = {
    name: resolveTheme(options.theme ?? "auto", detect),
    ascii: detectAscii(detect),
    color: detectColor(detect),
  };
  const reducedMotion = detectReducedMotion(detect, options.reducedMotion ?? false);

  const store = new DashboardStore(options.demo ? demoModel() : offlineModel(options.cwd));
  const source = options.demo ? undefined : new LiveSource(options.cwd, store);
  const out = process.stdout;
  const leave = enterAltScreen(
    out,
    `owl dash — ${store.snapshot.repo.dir.split("/").filter(Boolean).at(-1) ?? ""} — ${out.columns}×${out.rows}`,
  );
  const instance = render(
    <App
      store={store}
      theme={theme}
      reducedMotion={reducedMotion}
      actions={source ? source.actions() : demoActions(store.snapshot)}
      initialPage={options.start ? 0 : (options.initialPage ?? 1)}
    />,
    { exitOnCtrlC: true },
  );
  void source?.start();
  try {
    await instance.waitUntilExit();
  } finally {
    source?.stop();
    store.dispose();
    leave();
  }
}
