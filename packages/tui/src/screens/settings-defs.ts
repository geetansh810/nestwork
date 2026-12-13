import { ConfigSchema } from "@nestwork/core";

export type SettingKind =
  | { t: "number"; step: number; min: number; max: number; unit?: string; scale?: number }
  | { t: "toggle" }
  | { t: "enum"; options: string[] }
  | { t: "text" }
  | { t: "readonly"; value: string; tone?: "needsYou" };

export interface Setting {
  label: string;
  /** Dotted path in config.yaml; none for rows that are shown but not yet settable. */
  path?: string;
  kind: SettingKind;
  /** The sentence in the help line. */
  help: string;
}

export interface SettingsPanel {
  title: string;
  note?: string;
  settings: Setting[];
}

/** The nine panels of screen 13. Rows with no config key yet are shown but cannot be changed. */
export const SETTINGS_PANELS: SettingsPanel[] = [
  {
    title: "limits",
    settings: [
      {
        label: "max cpu",
        path: "limits.maxCpu",
        kind: { t: "number", step: 5, min: 5, max: 100, unit: "%" },
        help: "New agents wait in the queue once the machine passes this. Running agents are never killed.",
      },
      {
        label: "max ram",
        path: "limits.maxRamGb",
        kind: { t: "number", step: 1, min: 1, max: 512, unit: "G" },
        help: "New agents wait once memory in use passes this. Running agents are never killed.",
      },
      {
        label: "max agents at once",
        path: "limits.maxAgents",
        kind: { t: "number", step: 1, min: 1, max: 64 },
        help: "The most agents running together, whatever the machine could take.",
      },
      {
        label: "ports",
        path: "limits.ports",
        kind: { t: "text" },
        help: "The range each task's dev server and database draw from, like 3001-3020.",
      },
    ],
  },
  {
    title: "pacing",
    settings: [
      {
        label: "usage pacing",
        path: "pacing.enabled",
        kind: { t: "toggle" },
        help: "Slow down before the Claude plan runs out, using the usage Claude reports.",
      },
      {
        label: "pause new runs at",
        path: "pacing.pauseAt",
        kind: { t: "number", step: 5, min: 5, max: 100, unit: "% of window" },
        help: "New runs wait once reported usage reaches this share of the plan window.",
      },
      {
        label: "night shift",
        path: "pacing.nightShift",
        kind: { t: "text" },
        help: "Tasks marked for the night start only inside this window, like 23:00-07:00 (local time).",
      },
      {
        label: "token budget per task",
        path: "pacing.tokenBudgetPerTask",
        kind: { t: "number", step: 5000, min: 5000, max: 5_000_000, scale: 1000, unit: "k" },
        help: "A task that passes this is flagged before it spends more.",
      },
    ],
  },
  {
    title: "models",
    settings: [
      {
        label: "routing",
        path: "routing.mode",
        kind: { t: "enum", options: ["auto", "fixed"] },
        help: "auto: each step uses the cheapest model likely to do it, moving up after failures. fixed: every step uses the model its pipeline names.",
      },
      {
        label: "escalate after",
        path: "routing.escalateAfter",
        kind: { t: "number", step: 1, min: 1, max: 10, unit: " failed tries" },
        help: "Failed tries of a step before it moves up a model, with the failure attached.",
      },
      {
        label: "never above",
        path: "routing.neverAbove",
        kind: { t: "enum", options: ["haiku", "sonnet", "opus"] },
        help: "The strongest model routing may use.",
      },
      {
        label: "learn after",
        path: "routing.learnAfterRuns",
        kind: { t: "number", step: 1, min: 2, max: 100, unit: " runs" },
        help: "Runs of a role and model before this repo's own results steer the choice.",
      },
    ],
  },
  {
    title: "safety",
    settings: [
      {
        label: "push and merge",
        kind: { t: "readonly", value: "ask me", tone: "needsYou" },
        help: "Nothing is pushed without your approval. In night mode it waits for the morning.",
      },
      {
        label: "protected paths",
        path: "safety.protected",
        kind: { t: "text" },
        help: "Comma-separated globs. Changes to these hold a branch for you; night runs cannot edit them.",
      },
      {
        label: "agent network",
        kind: { t: "readonly", value: "off" },
        help: "Night runs have no web tools, and git is limited to reading.",
      },
      {
        label: "night shift sandbox",
        kind: { t: "readonly", value: "limits" },
        help: "Night runs use a strict allow-list. A container arrives in phase 3.",
      },
    ],
  },
  {
    title: "look",
    settings: [
      {
        label: "theme",
        path: "look.theme",
        kind: { t: "enum", options: ["dark", "light"] },
        help: "Colours for the dashboard. `owl dash --theme contrast` has a high-contrast one.",
      },
      { label: "Owlly", path: "look.mascot", kind: { t: "toggle" }, help: "Show the owl." },
      {
        label: "reduced motion",
        path: "look.reducedMotion",
        kind: { t: "toggle" },
        help: "Owlly's face still changes with the state; nothing animates.",
      },
      {
        label: "colour",
        kind: { t: "readonly", value: "auto · NO_COLOR respected" },
        help: "Colour depth follows the terminal. Every status also has a symbol.",
      },
    ],
  },
  {
    title: "login and data",
    settings: [
      {
        label: "claude command",
        path: "claude.binary",
        kind: { t: "text" },
        help: "The `claude` Nestwork drives. It uses your own sign-in; Nestwork never touches credentials.",
      },
      {
        label: "api key fallback",
        kind: { t: "readonly", value: "not set" },
        help: "Only used when you are not signed in to a plan.",
      },
      {
        label: "work log kept",
        kind: { t: "readonly", value: "30 days" },
        help: "Raw run logs under .nestwork/logs are kept this long.",
      },
      {
        label: "telemetry",
        kind: { t: "readonly", value: "off" },
        help: "Nestwork sends nothing anywhere.",
      },
    ],
  },
  {
    title: "pipeline",
    note: "how much runs alone",
    settings: [
      {
        label: "autonomy mode",
        path: "mode",
        kind: { t: "enum", options: ["step", "gated", "night"] },
        help: "step: ask after every step. gated: ask at the plan and the push. night: ask in the morning.",
      },
      {
        label: "long commands",
        path: "longCommands",
        kind: { t: "enum", options: ["run", "hand-over"] },
        help: "Run slow commands yourself (hand-over) or let Nestwork run them.",
      },
      {
        label: "pipelines",
        kind: { t: "readonly", value: ".nestwork/pipelines/" },
        help: "Edit these files to change the steps.",
      },
    ],
  },
  {
    title: "from CLAUDE.md",
    note: "used by gates",
    settings: [
      {
        label: "test",
        path: "gates.test",
        kind: { t: "text" },
        help: "The command that runs the tests. A step passes only when it exits 0.",
      },
      {
        label: "lint",
        path: "gates.lint",
        kind: { t: "text" },
        help: "The command that checks style.",
      },
      {
        label: "types",
        path: "gates.types",
        kind: { t: "text" },
        help: "The command that checks types.",
      },
    ],
  },
  {
    title: "git",
    note: "start from the latest code",
    settings: [
      {
        label: "base branch",
        path: "base",
        kind: { t: "text" },
        help: "Tasks branch from this, like origin/main.",
      },
      {
        label: "fetch before each task",
        path: "git.fetchBeforeTask",
        kind: { t: "toggle" },
        help: "Fetch the base first, so tasks never start from stale code. Nothing is pulled.",
      },
      {
        label: "re-fetch every",
        path: "git.refetchMinutes",
        kind: { t: "number", step: 1, min: 1, max: 120, unit: " min" },
        help: "How often to look for changes to files running tasks touch.",
      },
      {
        label: "copy uncommitted files",
        path: "git.copyUncommitted",
        kind: { t: "toggle" },
        help: "Copy edits to CLAUDE.md and .claude/ into each worktree, and put them back before any commit.",
      },
      {
        label: "agent commits",
        path: "git.agentCommits",
        kind: { t: "toggle" },
        help: "Nestwork commits each finished task before asking to push.",
      },
    ],
  },
];

export const getPath = (object: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined,
      object,
    );

export const DEFAULTS: Record<string, unknown> = ConfigSchema.parse({}) as unknown as Record<
  string,
  unknown
>;

export function formatSetting(setting: Setting, value: unknown): string {
  const kind = setting.kind;
  if (kind.t === "readonly") return kind.value;
  if (value === undefined || value === null) return "-";
  if (Array.isArray(value)) return `${value.length} paths`;
  if (kind.t === "toggle") return value ? "on" : "off";
  if (kind.t === "number")
    return `${typeof value === "number" && kind.scale ? value / kind.scale : value}${kind.unit ?? ""}`;
  return String(value);
}

/** Every row that can be changed, in reading order: what up and down move through. */
export function editableSettings(): { panel: number; setting: Setting }[] {
  return SETTINGS_PANELS.flatMap((panel, i) =>
    panel.settings.map((setting) => ({ panel: i, setting })).filter((x) => x.setting.path),
  );
}

/** The value after pressing left (-1) or right (+1) on a row. */
export function nudge(setting: Setting, value: unknown, direction: -1 | 1): unknown {
  const kind = setting.kind;
  if (kind.t === "toggle") return !value;
  if (kind.t === "enum") {
    const at = Math.max(0, kind.options.indexOf(String(value)));
    return kind.options[(at + direction + kind.options.length) % kind.options.length];
  }
  if (kind.t === "number")
    return Math.max(kind.min, Math.min(kind.max, Number(value) + direction * kind.step));
  return value;
}

/** What typed text means for a row, or undefined when it is not valid. */
export function parseEdit(setting: Setting, text: string): unknown {
  const kind = setting.kind;
  if (kind.t === "text") return text.trim() || undefined;
  if (kind.t === "number") {
    const n = Number(text.replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(n) || text.trim() === "") return undefined;
    const value = kind.scale ? n * kind.scale : n;
    return value >= kind.min && value <= kind.max ? value : undefined;
  }
  return undefined;
}
