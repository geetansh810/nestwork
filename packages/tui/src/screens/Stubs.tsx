import { Box } from "ink";
import { Panel } from "../components/Panel.js";
import { StatusGlyph, T } from "../components/primitives.js";
import { useLayout } from "../layout.js";

const MODULES: { name: string; what: string; on: boolean; when: string }[] = [
  {
    name: "Scheduler, pacing, night shift",
    what: "runs agents within machine and plan limits",
    on: true,
    when: "",
  },
  { name: "Work log", what: "every agent action, searchable", on: true, when: "" },
  { name: "Cost band", what: "tokens per task and per model", on: true, when: "" },
  {
    name: "Lean mode",
    what: "smallest correct change; reuse before writing",
    on: false,
    when: "phase 2",
  },
  {
    name: "Agent + skill library",
    what: "built-ins fill roles the repo doesn't define",
    on: false,
    when: "phase 2",
  },
  {
    name: "Quality gates",
    what: "tests, lint, types; secret scan and risk score later",
    on: false,
    when: "phase 2",
  },
  {
    name: "Repo map + file summaries",
    what: "one shared index; agents don't re-read the repo",
    on: false,
    when: "phase 2",
  },
  {
    name: "Journal + handoff notes",
    what: "findings that survive compaction and handoffs",
    on: false,
    when: "phase 3",
  },
];

/** Screen 10 for phase 1: what is on now, and what arrives later. */
export function Modules() {
  const { width } = useLayout();
  const half = Math.floor((width - 1) / 2);
  return (
    <Box flexDirection="column" width={width}>
      <Box flexWrap="wrap" columnGap={1}>
        {MODULES.map((m) => (
          <Panel key={m.name} title={m.name} width={half}>
            <Box justifyContent="space-between">
              <T role="muted" wrap="truncate-end">
                {m.what}
              </T>
              <Box flexShrink={0} marginLeft={1}>
                <StatusGlyph state={m.on ? "running" : "queued"} />
                <T role={m.on ? "ok" : "muted"}>{m.on ? " on" : ` ${m.when}`}</T>
              </Box>
            </Box>
          </Panel>
        ))}
      </Box>
      <T role="muted">Run owl doctor to check for plugins that overlap.</T>
    </Box>
  );
}

/** Screen 11 for phase 1: the journal arrives with phase 3. */
export function Journal() {
  return (
    <Box marginTop={1} flexDirection="column">
      <T role="textStrong" bold>
        The journal arrives in phase 3.
      </T>
      <T role="muted">
        Findings from each run will be kept here, checked, and handed to the next agent.
      </T>
    </Box>
  );
}
