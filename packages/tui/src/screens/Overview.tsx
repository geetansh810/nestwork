import { Box, Text } from "ink";
import { memo } from "react";
import { Chip, T, StatusGlyph, Divider, type Tone } from "../components/primitives.js";
import { Meter } from "../components/Meter.js";
import { Panel } from "../components/Panel.js";
import { PipelineBar } from "../components/PipelineBar.js";
import { HeaderRow, Row, type Column } from "../components/Table.js";
import { fmtMinutes, fmtTokens } from "../format.js";
import { useLayout } from "../layout.js";
import type { AgentVm, TaskVm, ViewModel, WorkLogVm } from "../model/types.js";
import { useTheme } from "../theme/theme.js";
import { TOKENS } from "../theme/tokens.js";
import { planNarrow, planOverview } from "./plan.js";

export interface OverviewProps {
  vm: ViewModel;
  /** Index into `vm.agents`. */
  selected: number;
}

const GAP = 1;
const METER_GAP = 2;

// ---- meters --------------------------------------------------------------------------------

export function MetersRow({ vm, compact }: { vm: ViewModel; compact?: boolean }) {
  const { width } = useLayout();
  const theme = useTheme();
  const count = compact ? 3 : 4;
  const each = Math.floor((width - METER_GAP * (count - 1)) / count);
  const { cpu, ramGb } = vm.resources;
  const ramTotal = ramGb.total ?? Math.max(16, Math.ceil(ramGb.cap / 0.75));
  const usage = vm.usage;
  const saved = vm.tokensToday.savedVsAllOpusPercent;
  const sum = vm.tokensToday.total + (vm.tokensToday.savedTokens ?? 0);
  const meters = [
    <Meter
      key="cpu"
      label="cpu"
      valueText={`${Math.round(cpu.value)}%`}
      suffix={`/ cap ${cpu.cap}`}
      percent={cpu.value}
      capPercent={cpu.cap}
      tone="ok"
      width={each}
      {...(compact && { compact })}
    />,
    <Meter
      key="ram"
      label="ram"
      valueText={`${ramGb.value.toFixed(1)}G`}
      suffix={`/ cap ${ramGb.cap}G`}
      percent={(ramGb.value / ramTotal) * 100}
      capPercent={(ramGb.cap / ramTotal) * 100}
      tone="ok"
      width={each}
      {...(compact && { compact })}
    />,
    <Meter
      key="use"
      label={compact ? "use" : "claude usage"}
      valueText={usage.percent === null ? "?" : `${usage.percent}%`}
      suffix={
        usage.percent === null
          ? "no signal yet"
          : `${theme.symbol("separator")} pacing ${usage.pacing}`
      }
      percent={usage.percent ?? 0}
      capPercent={usage.pauseAt}
      tone="needsYou"
      width={each}
      {...(compact && { compact })}
    />,
  ];
  if (!compact) {
    meters.push(
      <Meter
        key="tok"
        label="tokens today"
        valueText={fmtTokens(vm.tokensToday.total)}
        suffix={saved === null ? "savings: phase 2" : `-${saved}% saved`}
        percent={sum === 0 ? 0 : (vm.tokensToday.total / sum) * 100}
        tone="focus"
        width={each}
      />,
    );
  }
  return (
    <Box columnGap={METER_GAP}>
      {meters.map((m, i) => (
        <Box key={i}>{m}</Box>
      ))}
    </Box>
  );
}

// ---- tasks ---------------------------------------------------------------------------------

const TASK_COLUMNS: Column[] = [
  // One wider than the design number: its widest slug ("416 login-rate-limit") must fit.
  { width: TOKENS.layout.columns.overviewTasks.task + 1, header: "task" },
  { width: TOKENS.layout.columns.overviewTasks.track, header: "track" },
  { width: TOKENS.layout.columns.overviewTasks.steps, header: "steps 0-16" },
  { width: TOKENS.layout.columns.overviewTasks.nowAt, header: "now at" },
  { width: "flex", header: "who" },
];

const TaskRow = memo(function TaskRow({ task }: { task: TaskVm }) {
  const theme = useTheme();
  const waiting = task.state === "needsYou" || task.state === "paused";
  const tone: Tone | undefined =
    task.state === "needsYou" ? "needsYou" : task.state === "paused" ? "paused" : undefined;
  const sep = theme.symbol("separator");
  const who = (
    <T {...(tone && { role: tone })} wrap="truncate-end">
      {task.who}
      {waiting ? ` ${sep} ` : ""}
      {task.state === "needsYou" ? `${theme.status("needsYou").glyph} needs you` : ""}
      {task.state === "paused" ? `${theme.status("paused").glyph} paused` : ""}
      {task.note ? ` ${sep} ${task.note}` : ""}
    </T>
  );
  return (
    <Row
      columns={TASK_COLUMNS}
      cells={[
        `${task.id} ${task.slug}`,
        task.track,
        <Box key="bar">
          <PipelineBar step={task.step} skipped={task.skipped} />
        </Box>,
        `${task.step} ${task.stepName}`,
        who,
      ]}
    />
  );
});

function Legend() {
  const theme = useTheme();
  const cell = (kind: "done" | "now" | "todo") => (
    <T role={theme.pipeline(kind).role}>{theme.pipeline(kind).glyph}</T>
  );
  return (
    <Box>
      {cell("done")}
      <T role="muted">{" done "}</T>
      {cell("now")}
      <T role="muted">{" now "}</T>
      {cell("todo")}
      <T role="muted">{` to do ${theme.symbol("separator")} skipped by the track`}</T>
    </Box>
  );
}

export function TasksPanel({ vm, rows, more }: { vm: ViewModel; rows: number; more: number }) {
  return (
    <Panel
      title={`tasks ${useTheme().symbol("separator")} pipeline`}
      count={vm.tasks.length}
      right={<Legend />}
    >
      {vm.tasks.length === 0 ? (
        <T role="muted">No tasks yet. Press n to add one.</T>
      ) : (
        <>
          <HeaderRow columns={TASK_COLUMNS} />
          {vm.tasks.slice(0, rows).map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
          {more > 0 ? <T role="muted">{`+ ${more} more`}</T> : null}
        </>
      )}
    </Panel>
  );
}

// ---- agents --------------------------------------------------------------------------------

const AGENT_COLUMNS: Column[] = [
  { width: TOKENS.layout.columns.overviewAgents.status, header: "" },
  { width: TOKENS.layout.columns.overviewAgents.agent, header: "agent" },
  { width: TOKENS.layout.columns.overviewAgents.role, header: "role" },
  { width: TOKENS.layout.columns.overviewAgents.model, header: "model" },
  { width: "flex", header: "task" },
  { width: TOKENS.layout.columns.overviewAgents.tokens, header: "tokens", align: "right" },
  { width: TOKENS.layout.columns.overviewAgents.time, header: "time", align: "right" },
];

const toneOf = (state: AgentVm["state"]): Tone | undefined =>
  state === "needsYou" ? "needsYou" : state === "paused" ? "paused" : undefined;

const AgentRow = memo(function AgentRow({
  agent,
  selected,
}: {
  agent: AgentVm;
  selected: boolean;
}) {
  const tone = toneOf(agent.state);
  return (
    <Row
      selected={selected}
      columns={AGENT_COLUMNS}
      cells={[
        <StatusGlyph key="g" state={agent.state} />,
        { text: agent.name, ...(selected && { bold: true }), ...(tone && { role: tone }) },
        { text: agent.role, ...(tone && { role: tone }) },
        { text: agent.model, ...(tone && { role: tone }) },
        { text: agent.text, ...(tone && { role: tone }) },
        { text: fmtTokens(agent.tokens), role: "muted" },
        { text: fmtMinutes(agent.minutes), role: "muted" },
      ]}
    />
  );
});

const LOG_COLUMNS: Column[] = [{ width: 6 }, { width: 10 }, { width: "flex" }];

export const LogLine = memo(function LogLine({ entry }: { entry: WorkLogVm }) {
  const theme = useTheme();
  const status = entry.waiting
    ? "needsYou"
    : entry.paused
      ? "paused"
      : entry.ok === true
        ? "done"
        : entry.ok === false
          ? "failed"
          : undefined;
  const glyph = status ? theme.status(status) : undefined;
  const tone: Tone | undefined = entry.waiting ? "needsYou" : entry.paused ? "paused" : undefined;
  return (
    <Row
      gutter={0}
      columns={LOG_COLUMNS}
      cells={[
        { text: entry.time, role: "muted" },
        entry.agent,
        <Box key="e">
          {glyph ? <T role={glyph.role}>{`${glyph.glyph} `}</T> : null}
          <T {...(tone && { role: tone })} wrap="truncate-end">
            {entry.text}
          </T>
        </Box>,
      ]}
    />
  );
});

export function AgentsPanel({
  width: panelWidth,
  vm,
  selected,
  rows,
  more,
  logLines,
  height,
}: {
  vm: ViewModel;
  selected: number;
  rows: number;
  more: number;
  logLines: number;
  height: number;
  width: number;
}) {
  return (
    <Panel title="agents" count={vm.agents.length} height={height} width={panelWidth}>
      <HeaderRow columns={AGENT_COLUMNS} />
      {vm.agents.slice(0, rows).map((agent, i) => (
        <AgentRow key={agent.name} agent={agent} selected={i === selected} />
      ))}
      {more > 0 ? <T role="muted">{`+ ${more} more`}</T> : null}
      <Box flexGrow={1} />
      {logLines > 0 ? (
        <Box flexDirection="column">
          <Divider width={panelWidth - 4} />
          <Box justifyContent="space-between">
            <Box>
              <T role="muted" bold>
                {"WORK LOG "}
              </T>
              <T role="muted">{`${useTheme().symbol("separator")} latest`}</T>
            </Box>
            <Box>
              <Chip label="2" active />
              <T role="muted">full log</T>
            </Box>
          </Box>
          {vm.workLog.slice(0, logLines).map((entry, i) => (
            <LogLine key={`${entry.time}-${i}`} entry={entry} />
          ))}
        </Box>
      ) : null}
    </Panel>
  );
}

// ---- right column --------------------------------------------------------------------------

export function NeedsYouPanel({ vm }: { vm: ViewModel }) {
  const theme = useTheme();
  const sep = theme.symbol("separator");
  return (
    <Panel title="needs you" count={vm.needsYou.length} tone="needsYou">
      {vm.needsYou.length === 0 ? <T role="muted">Nothing is waiting on you.</T> : null}
      {vm.needsYou.map((item) => (
        <Box key={`${item.agent}-${item.task}`} justifyContent="space-between">
          <Box flexShrink={1}>
            <StatusGlyph state="needsYou" />
            <Text wrap="truncate-end">
              <T role="needsYou">{` ${item.agent} ${sep} ${item.label} `}</T>
              <T role="muted">{item.detail.replace(" · ", ` ${sep} `)}</T>
            </Text>
          </Box>
          <Box flexShrink={0}>
            <T role="needsYou" bg="needsYouChip">
              a
            </T>
          </Box>
        </Box>
      ))}
    </Panel>
  );
}

export function QueuePanel({ vm, rows }: { vm: ViewModel; rows: number }) {
  const theme = useTheme();
  const total = vm.queue.length + vm.queueMore;
  const hidden = total - Math.min(rows, vm.queue.length);
  return (
    <Panel title="queue" count={total}>
      {vm.queue.slice(0, rows).map((q) => (
        <Box key={q.title}>
          <StatusGlyph state="queued" />
          <T>{` ${q.title} `}</T>
          <T role="muted">{`${theme.symbol("separator")} waits for ${q.waitsFor}`}</T>
        </Box>
      ))}
      {hidden > 0 ? <T role="muted">{`+ ${hidden} more`}</T> : null}
    </Panel>
  );
}

export function MergeQueuePanel({ vm }: { vm: ViewModel }) {
  return (
    <Panel title="merge queue" count={vm.mergeQueue.length}>
      {vm.mergeQueue.length === 0 ? <T role="muted">Nothing to merge.</T> : null}
      {vm.mergeQueue.slice(0, 3).map((m, i) => (
        <Box key={m.branch}>
          <T role="muted">{`${i + 1} `}</T>
          <T>{`${m.branch} `}</T>
          <T role="muted" wrap="truncate-end">
            {m.status}
          </T>
        </Box>
      ))}
    </Panel>
  );
}

// ---- screens -------------------------------------------------------------------------------

/** The work log as its own panel, for 200 columns and up. */
export function WorkLogPanel({
  vm,
  lines,
  height,
  width,
}: {
  vm: ViewModel;
  lines: number;
  height: number;
  width: number;
}) {
  return (
    <Panel title="work log" count="latest" height={height} width={width}>
      {vm.workLog.slice(0, Math.max(0, lines)).map((entry, i) => (
        <LogLine key={`${entry.time}-${i}`} entry={entry} />
      ))}
    </Panel>
  );
}

/** Screen 1 at 120 columns and up. At 200 and up, the work log gets its own column beside the agents. */
export function OverviewStandard({ vm, selected }: OverviewProps) {
  const { width, height, breakpoint } = useLayout();
  const plan = planOverview(vm, height);
  const wide = breakpoint === "wide";
  const leftWidth = Math.floor(width * (wide ? 0.4 : 0.6));
  const logWidth = wide ? Math.floor(width * 0.28) : 0;
  const rightWidth = width - leftWidth - logWidth - GAP * (wide ? 2 : 1);
  return (
    <Box flexDirection="column" width={width} flexGrow={1}>
      <MetersRow vm={vm} />
      <TasksPanel vm={vm} rows={plan.taskRows} more={plan.taskMore} />
      <Box columnGap={GAP} height={plan.bottomHeight}>
        <AgentsPanel
          vm={vm}
          selected={selected}
          rows={plan.agentRows}
          more={plan.agentMore}
          logLines={wide ? 0 : plan.logLines}
          height={plan.bottomHeight}
          width={leftWidth}
        />
        {wide ? (
          <WorkLogPanel
            vm={vm}
            lines={plan.bottomHeight - 3}
            height={plan.bottomHeight}
            width={logWidth}
          />
        ) : null}
        <Box flexDirection="column" width={rightWidth} height={plan.bottomHeight} overflow="hidden">
          <NeedsYouPanel vm={vm} />
          {plan.showQueue ? <QueuePanel vm={vm} rows={plan.queueRows} /> : null}
          {plan.showMerge ? <MergeQueuePanel vm={vm} /> : null}
        </Box>
      </Box>
    </Box>
  );
}

const NARROW_COLUMNS: Column[] = [
  { width: TOKENS.layout.columns.narrowAgents.status },
  { width: TOKENS.layout.columns.narrowAgents.agent },
  { width: TOKENS.layout.columns.narrowAgents.model },
  { width: "flex" },
  { width: TOKENS.layout.columns.narrowAgents.step, align: "left" },
  { width: TOKENS.layout.columns.narrowAgents.time, align: "right" },
];

/** Screen 5: one column, a step column instead of the tasks panel, and the selected agent's output. */
export function OverviewNarrow({ vm, selected }: OverviewProps) {
  const { width, height } = useLayout();
  const theme = useTheme();
  const plan = planNarrow(vm, height);
  const tasks = new Map(vm.tasks.map((t) => [t.id, t]));
  const agent = vm.agents[selected];
  const sep = theme.symbol("separator");
  return (
    <Box flexDirection="column" width={width} flexGrow={1}>
      <MetersRow vm={vm} compact />
      <Divider width={width} />
      {vm.agents.slice(0, plan.agentRows).map((a, i) => {
        const tone = toneOf(a.state);
        const step = tasks.get(a.task)?.step;
        return (
          <Row
            key={a.name}
            selected={i === selected}
            columns={NARROW_COLUMNS}
            cells={[
              <StatusGlyph key="g" state={a.state} />,
              { text: a.name, ...(i === selected && { bold: true }), ...(tone && { role: tone }) },
              { text: a.model, ...(tone && { role: tone }) },
              { text: a.text, ...(tone && { role: tone }) },
              { text: step === undefined ? "-" : `step ${step}`, role: tone ?? "muted" },
              { text: fmtMinutes(a.minutes), role: "muted" },
            ]}
          />
        );
      })}
      {agent && plan.outputLines > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          <Divider width={width} />
          <T role="muted" wrap="truncate-end">
            {[
              agent.name,
              agent.worktree ? agent.worktree.replace(".nestwork/", "") : undefined,
              agent.port ? `:${agent.port}` : undefined,
              tasks.get(agent.task)?.track,
              tasks.get(agent.task)
                ? `step ${tasks.get(agent.task)?.step} ${tasks.get(agent.task)?.stepName}`
                : undefined,
            ]
              .filter(Boolean)
              .join(` ${sep} `)}
          </T>
          {(vm.output[agent.name] ?? []).slice(-plan.outputLines).map((line, i) => (
            <Box key={i}>
              <T role="muted">{`${theme.symbol("crumb")} `}</T>
              {line.ok ? <T role="ok">{`${theme.status("done").glyph} `}</T> : null}
              <T {...(line.ok && { role: "ok" as const })} wrap="truncate-end">
                {line.text}
              </T>
            </Box>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}

/** Under 80 columns: a plain list and a note. */
export function OverviewMinimal({ vm, selected }: OverviewProps) {
  const { width } = useLayout();
  return (
    <Box flexDirection="column" width={width} flexGrow={1}>
      {vm.agents.map((a, i) => (
        <Box key={a.name}>
          <T role="focus">{i === selected ? "▎" : " "}</T>
          <StatusGlyph state={a.state} />
          <T>{` ${a.name} ${a.text}`}</T>
        </Box>
      ))}
      <Box marginTop={1}>
        <T role="muted" wrap="wrap">
          Make the terminal at least 80 columns wide for the dashboard.
        </T>
      </Box>
    </Box>
  );
}

export function Overview(props: OverviewProps) {
  const { breakpoint } = useLayout();
  if (breakpoint === "minimal") return <OverviewMinimal {...props} />;
  if (breakpoint === "narrow") return <OverviewNarrow {...props} />;
  return <OverviewStandard {...props} />;
}
