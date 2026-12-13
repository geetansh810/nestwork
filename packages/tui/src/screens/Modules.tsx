import { Box } from "ink";
import type { ModulesReport } from "@nestwork/core";
import { Panel } from "../components/Panel.js";
import { StatusGlyph, T, type Tone } from "../components/primitives.js";
import { fmtTokens } from "../format.js";
import { useLayout } from "../layout.js";
import { useTheme } from "../theme/theme.js";
import { getPath } from "./settings-defs.js";

/** Below this width the cards become one line each. */
export const MODULES_WIDE_COLUMNS = 100;

interface Part {
  text: string;
  tone?: Tone;
}

interface ModuleDef {
  id: string;
  name: string;
  what: string;
  detail: string;
  /** The config switch; a module without one is always on. */
  path?: string;
  today: (report: ModulesReport, eventsToday: number) => Part[];
}

const count = (n: number) => n.toLocaleString("en-US");

export const MODULES: readonly ModuleDef[] = [
  {
    id: "lean",
    name: "Lean mode",
    what: "smallest correct change; reuse before writing",
    detail:
      "Steps that write code are told to reuse before writing. After a build, new functions that already exist elsewhere are flagged.",
    path: "lean.enabled",
    today: (r) => [
      { text: `today: ${count(r.lean.duplicates)} duplicates flagged` },
      { text: `${count(r.lean.shortcuts)} shortcuts noted` },
    ],
  },
  {
    id: "cost",
    name: "Cost band",
    what: "tokens, cost and time per task",
    detail: "Totals per task, model and agent on page 5.",
    today: (r) => [
      { text: `today: ${fmtTokens(r.cost.tokens)} tokens` },
      ...(r.cost.savedPercent === null
        ? []
        : [{ text: `-${r.cost.savedPercent}% vs all-opus`, tone: "ok" as const }]),
    ],
  },
  {
    id: "journal",
    name: "Journal + handoff notes",
    what: "findings that survive compaction and handoffs",
    detail: "Findings from each run, checked and handed to the next agent.",
    path: "journal.enabled",
    today: (r) => [
      { text: `today: +${count(r.journal.added)} entries` },
      { text: `${count(r.journal.verified)} verified` },
      { text: `${count(r.journal.stale)} flagged stale` },
    ],
  },
  {
    id: "map",
    name: "Repo map + file summaries",
    what: "one shared index; agents don't re-read the repo",
    detail:
      "Each prompt starts with a map of the repo and summaries of the files the plan names, made once per file version.",
    path: "context.enabled",
    today: (r) => [
      {
        text: r.map.files === null ? "not indexed yet" : `${count(r.map.files)} files indexed`,
      },
      { text: `${count(r.map.reused)} summaries reused today` },
    ],
  },
  {
    id: "log",
    name: "Work log",
    what: "every agent action, searchable",
    detail: "Every state change is an event. This is how Nestwork keeps state, so it stays on.",
    today: (_r, events) => [{ text: `today: ${count(events)} events` }],
  },
  {
    id: "gates",
    name: "Quality gates",
    what: "tests, lint, types, secret scan, risk score",
    detail:
      "The pipeline's checks steps run the commands under gates in config.yaml. Off means work is not checked.",
    path: "modules.qualityGates",
    today: (r) => [
      { text: `today: ${count(r.gates.passed)} passed` },
      { text: `${count(r.gates.failed)} failed`, ...(r.gates.failed && { tone: "error" }) },
      {
        text: `${count(r.gates.escalated)} sent to you`,
        ...(r.gates.escalated && { tone: "needsYou" }),
      },
    ],
  },
  {
    id: "library",
    name: "Agent + skill library",
    what: "built-ins fill roles the repo doesn't define",
    detail:
      "Your repo's agents and skills win, then your own, then the built-ins. Off leaves out the built-ins.",
    path: "modules.library",
    today: (r) => {
      const { repo, user, builtin, skills } = r.library;
      const sources = [
        repo && `${repo} from repo`,
        user && `${user} yours`,
        builtin && `${builtin} built-in`,
      ].filter(Boolean);
      return [
        { text: `${repo + user + builtin} agents: ${sources.join(", ")}` },
        { text: `${skills} skills` },
      ];
    },
  },
  {
    id: "scheduler",
    name: "Scheduler, routing, night shift",
    what: "runs agents within machine and plan limits",
    detail:
      "Caps stop new runs from starting and never stop running ones. Routing and limits are set on page 6.",
    today: (r) => [
      ...(r.scheduler.models.length
        ? r.scheduler.models.map((m, i) => ({
            text: `${i === 0 ? "today: " : ""}${m.name} ${m.runs}`,
          }))
        : [{ text: "today: no runs yet" }]),
      ...(r.scheduler.pausedForUsage
        ? [{ text: `${r.scheduler.pausedForUsage} paused for usage`, tone: "needsYou" as const }]
        : []),
    ],
  },
];

export interface ModuleStatus {
  on: boolean;
  label: string;
}

export function moduleStatus(
  module: ModuleDef,
  value: (path: string) => unknown,
  report: ModulesReport | undefined,
): ModuleStatus {
  const overlap = report?.overlaps.find((o) => o.module === module.id);
  if (overlap) return { on: false, label: `off · ${overlap.plugin.split("@")[0]}` };
  if (!module.path) return { on: true, label: "always on" };
  const on = value(module.path) !== false;
  return { on, label: on ? "on" : "off" };
}

export const modulesOn = (
  value: (path: string) => unknown,
  report: ModulesReport | undefined,
): number => MODULES.filter((m) => moduleStatus(m, value, report).on).length;

function Status({ status }: { status: ModuleStatus }) {
  return (
    <Box flexShrink={0} marginLeft={1}>
      <StatusGlyph state={status.on ? "running" : "queued"} />
      <T role={status.on ? "ok" : "muted"}>{` ${status.label}`}</T>
    </Box>
  );
}

function Today({ parts }: { parts: Part[] }) {
  const theme = useTheme();
  return (
    <T wrap="truncate-end">
      {parts.map((part, i) => (
        <T key={i} {...(part.tone && { role: part.tone })}>
          {`${i > 0 ? ` ${theme.symbol("separator")} ` : ""}${part.text}`}
        </T>
      ))}
    </T>
  );
}

/** Screen 10: one card per module, with its switch and what it did today. */
export function Modules({
  config,
  local,
  report,
  selected,
  details,
  eventsToday,
}: {
  config: Record<string, unknown>;
  local: Record<string, unknown>;
  report: ModulesReport | undefined;
  selected: number;
  details: boolean;
  eventsToday: number;
}) {
  const { width } = useLayout();
  const theme = useTheme();
  const wide = width >= MODULES_WIDE_COLUMNS - 2;
  const each = Math.floor((width - 1) / 2);
  const value = (path: string) => (path in local ? local[path] : getPath(config, path));
  const focus = MODULES[selected];
  const overlaps = report?.overlaps ?? [];

  return (
    <Box flexDirection="column" width={width}>
      {wide ? (
        <Box flexWrap="wrap" columnGap={1}>
          {MODULES.map((m, i) => (
            <Panel key={m.id} title="" width={each} focused={i === selected}>
              <Box justifyContent="space-between">
                <T role="textStrong" bold wrap="truncate-end">
                  {m.name}
                </T>
                <Status status={moduleStatus(m, value, report)} />
              </Box>
              <T role="muted" wrap="truncate-end">
                {m.what}
              </T>
              <Today parts={report ? m.today(report, eventsToday) : [{ text: "loading" }]} />
            </Panel>
          ))}
        </Box>
      ) : (
        MODULES.map((m, i) => (
          <Box key={m.id} justifyContent="space-between">
            <T {...(i === selected && { role: "textStrong" as const })} wrap="truncate-end">
              {`${i === selected ? theme.symbol("selEdge") : " "} ${m.name}`}
            </T>
            <Status status={moduleStatus(m, value, report)} />
          </Box>
        ))
      )}
      {details && focus ? (
        <Panel title={focus.name}>
          <T>{focus.detail}</T>
          {report ? <Today parts={focus.today(report, eventsToday)} /> : null}
          <T role="muted">{focus.path ? `config: ${focus.path}` : "has no switch of its own"}</T>
        </Panel>
      ) : (
        <Panel title="">
          <T role="muted" wrap="truncate-end">
            {overlaps.length
              ? `overlapping plugins: ${overlaps.map((o) => o.plugin).join(", ")} ${theme.symbol("separator")} the matching module is off`
              : `overlapping plugins: none found ${theme.symbol("separator")} if one is installed, the matching module turns itself off`}
          </T>
        </Panel>
      )}
    </Box>
  );
}
