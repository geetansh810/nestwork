import { Box } from "ink";
import { memo, type ReactNode } from "react";
import { T, StatusGlyph, type Tone } from "../components/primitives.js";
import { Row, type Column } from "../components/Table.js";
import { fmtTokens, plain } from "../format.js";
import { useLayout } from "../layout.js";
import type { TaskVm, ViewModel, VmState, WorkLogVm } from "../model/types.js";
import { useTheme } from "../theme/theme.js";
import { orderedTasks, planOverview } from "./plan.js";

export interface OverviewProps {
  vm: ViewModel;
  /** Index into `orderedTasks(vm)`. */
  selected: number;
}

const LAST_STEP = 16;
/** Holds `21:42` or `12 Dec`. */
const STAMP_WIDTH = 7;
const WHO_FROM_COLUMNS = 110;
/** Cells every width has; the agent and its tokens come after them. */
const WHO_AFTER = 6;
const ROW_GUTTER = 1;
const MIN_TITLE = 24;
const TITLE_SPACE = 4;
const MAX_TITLE = 56;
/** How close to a limit a meter gets before it is worth a colour. */
const NEAR_CPU = 10;
const NEAR_RAM_SHARE = 0.9;
const NEAR_USAGE = 10;

const GROUPS: Record<VmState, string> = {
  needsYou: "needs you",
  running: "running",
  paused: "paused",
  failed: "failed",
  queued: "queued",
  done: "done",
};

// ---- meters --------------------------------------------------------------------------------

function Figure({ label, value, near }: { label: string; value: string; near?: boolean }) {
  return (
    <Box marginRight={3}>
      <T role="muted">{`${label} `}</T>
      <T role={near ? "needsYou" : "textStrong"}>{value}</T>
    </Box>
  );
}

/** One quiet line; a figure is coloured only when it is close to its limit. */
export function MetersLine({ vm }: { vm: ViewModel }) {
  const { breakpoint } = useLayout();
  const theme = useTheme();
  const short = breakpoint === "narrow";
  const { cpu, ramGb } = vm.resources;
  const { percent, pauseAt, pacing } = vm.usage;
  const saved = vm.tokensToday.savedVsAllOpusPercent;
  return (
    <Box height={1} paddingX={1}>
      <Figure
        label="cpu"
        value={`${Math.round(cpu.value)}%`}
        near={cpu.value >= cpu.cap - NEAR_CPU}
      />
      <Figure
        label="ram"
        value={`${ramGb.value.toFixed(1)}/${ramGb.cap}G`}
        near={ramGb.value >= ramGb.cap * NEAR_RAM_SHARE}
      />
      <Figure
        label={short ? "usage" : "claude usage"}
        value={`${percent === null ? "?" : `${percent}%`}${pacing === "on" ? "" : ` ${theme.symbol("separator")} pacing ${pacing}`}`}
        near={percent !== null && percent >= pauseAt - NEAR_USAGE}
      />
      <Figure
        label={short ? "tokens" : "tokens today"}
        value={`${fmtTokens(vm.tokensToday.total)}${saved && !short ? ` (${saved}% saved)` : ""}`}
      />
    </Box>
  );
}

// ---- the list ------------------------------------------------------------------------------

const titleOf = (task: TaskVm) => plain(task.title ?? task.slug.replaceAll("-", " "));

/** One dot per step of the task's own pipeline. */
function StepDots({ task }: { task: TaskVm }) {
  const theme = useTheme();
  const steps = Array.from({ length: LAST_STEP + 1 }, (_, n) => n).filter(
    (n) => !task.skipped.includes(n),
  );
  const before = steps.filter((n) => n < task.step).length;
  const at = steps.includes(task.step) ? 1 : 0;
  return (
    <Box>
      <T role="ok">{theme.symbol("stepDone").repeat(before)}</T>
      <T role="focus">{theme.symbol("stepNow").repeat(at)}</T>
      <T role="muted">{theme.symbol("stepTodo").repeat(steps.length - before - at)}</T>
    </Box>
  );
}

/** Wide enough for the longest title, and no wider, so what follows stays close to it. */
function columnsFor(width: number, narrow: boolean, longestTitle: number): Column[] {
  const lead: Column[] = [{ width: 2 }, { width: 5 }];
  const rest: Column[] = [
    { width: narrow ? 18 : 27 },
    { width: LAST_STEP + 3 },
    { width: STAMP_WIDTH },
  ];
  // The agent and its tokens are the first to go: they are one key away.
  if (width >= WHO_FROM_COLUMNS) rest.push({ width: 14 }, { width: 6, align: "right" });
  const taken = [...lead, ...rest].reduce((sum, c) => sum + Number(c.width), ROW_GUTTER);
  const title = Math.max(
    0,
    Math.min(width - taken, Math.min(MAX_TITLE, Math.max(MIN_TITLE, longestTitle + TITLE_SPACE))),
  );
  return [...lead, { width: title }, ...rest];
}

const toneOf = (state: VmState): Tone | undefined =>
  state === "needsYou"
    ? "needsYou"
    : state === "paused"
      ? "paused"
      : state === "failed"
        ? "failed"
        : undefined;

const TaskRow = memo(function TaskRow({
  task,
  selected,
  status,
  tokens,
  columns,
}: {
  task: TaskVm;
  selected: boolean;
  status: string;
  tokens: number | undefined;
  columns: Column[];
}) {
  const tone = toneOf(task.state);
  return (
    <Row
      selected={selected}
      columns={columns}
      cells={[
        <StatusGlyph key="g" state={task.state} />,
        { text: String(task.id), role: "muted" },
        { text: titleOf(task), ...(selected && { bold: true }) },
        { text: status, ...(tone ? { role: tone } : { role: "muted" as const }) },
        <StepDots key="s" task={task} />,
        { text: task.at ?? "", role: "muted" },
        ...(columns.length > WHO_AFTER
          ? [
              { text: task.who, role: "muted" as const },
              { text: tokens === undefined ? "" : fmtTokens(tokens), role: "muted" as const },
            ]
          : []),
      ]}
    />
  );
});

function statusOf(vm: ViewModel, task: TaskVm, separator: string): string {
  if (task.state === "needsYou")
    return vm.needsYou.find((n) => n.task === task.id)?.label ?? "needs you";
  if (task.state === "paused") return task.note ? `paused ${separator} ${task.note}` : "paused";
  return task.stepName;
}

function Heading({ children, tone }: { children: ReactNode; tone?: Tone }) {
  return (
    <Box marginTop={1} paddingX={1} height={1}>
      <T role={tone ?? "muted"} bold>
        {children}
      </T>
    </Box>
  );
}

// ---- the selected task ---------------------------------------------------------------------

/** What is worth reading about a task without opening it. */
function previewText(vm: ViewModel, task: TaskVm, separator: string): string[] {
  if (task.state === "needsYou") {
    const approval = vm.approvals.find((a) => a.task === task.id);
    if (approval?.plan.length) return approval.plan;
  }
  const agent = vm.agents.find((a) => a.task === task.id);
  return [
    `step ${task.step} ${task.stepName}${task.next ? ` ${separator} next: ${task.next}` : ""}`,
    [agent?.branch, agent?.port ? `:${agent.port}` : undefined].filter(Boolean).join(" "),
    ...(agent ? (vm.output[agent.name] ?? []).map((line) => line.text) : []),
  ].filter(Boolean);
}

function Preview({ vm, task, lines }: { vm: ViewModel; task: TaskVm; lines: number }) {
  const { width } = useLayout();
  const theme = useTheme();
  const agent = vm.agents.find((a) => a.task === task.id);
  const separator = theme.symbol("separator");
  const title = titleOf(task);
  const who = agent ? `${agent.role} ${separator} ${agent.model}` : task.track;
  const dash = theme.ascii ? "-" : "─";
  const room = Math.max(0, width - who.length - 8);
  const head = title.length > room ? `${title.slice(0, Math.max(0, room - 1))}…` : title;
  const keys: [string, string][] =
    task.state === "needsYou"
      ? [
          ["a", "approve"],
          ["r", "reject"],
          ["enter", "open"],
        ]
      : [
          ["enter", "open"],
          ["p", task.state === "paused" ? "resume" : "pause"],
        ];
  return (
    <Box flexDirection="column" marginTop={1}>
      <Box height={1}>
        <T role="divider">{`${dash}${dash} `}</T>
        <T role="textStrong" bold>
          {head}
        </T>
        <T role="divider">{` ${dash.repeat(Math.max(1, room - head.length + 1))} `}</T>
        <T role="muted">{who}</T>
      </Box>
      {previewText(vm, task, separator)
        .slice(0, lines)
        .map((text, i) => (
          <Box key={i} height={1} paddingX={2}>
            <T wrap="truncate-end">{plain(text).replaceAll("\n", " ")}</T>
          </Box>
        ))}
      <Box height={1} paddingX={2}>
        {keys.map(([key, label]) => (
          <Box key={key} marginRight={3}>
            <T role="focus">{key}</T>
            <T role="muted">{` ${label}`}</T>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

// ---- the rest ------------------------------------------------------------------------------

const LOG_COLUMNS: Column[] = [{ width: 6 }, { width: 14 }, { width: "flex" }];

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
  return (
    <Row
      gutter={1}
      columns={LOG_COLUMNS}
      cells={[
        { text: entry.time, role: "muted" },
        { text: entry.agent, role: "muted" },
        <Box key="e">
          {glyph ? <T role={glyph.role}>{`${glyph.glyph} `}</T> : null}
          <T wrap="truncate-end">{plain(entry.text).replaceAll("\n", " ")}</T>
        </Box>,
      ]}
    />
  );
});

// ---- screens -------------------------------------------------------------------------------

/** Screen 1: one list of tasks, the selected one previewed below it. */
export function OverviewList({ vm, selected }: OverviewProps) {
  const { width, height, breakpoint } = useLayout();
  const theme = useTheme();
  const all = orderedTasks(vm);
  const at = Math.max(0, Math.min(selected, all.length - 1));
  const plan = planOverview(vm, height, at);
  const columns = columnsFor(
    width,
    breakpoint === "narrow",
    Math.max(0, ...all.map((t) => titleOf(t).length)),
  );
  const current = all[at];
  const queued = vm.queue.length + vm.queueMore;
  const separator = theme.symbol("separator");
  return (
    <Box flexDirection="column" width={width}>
      <MetersLine vm={vm} />
      {all.length === 0 ? (
        <Box marginTop={1} paddingX={1}>
          <T role="muted">No tasks yet. Press n to add one.</T>
        </Box>
      ) : null}
      {plan.tasks.map((task, i) => {
        const first = i === 0 || plan.tasks[i - 1]?.state !== task.state;
        return (
          <Box key={task.id} flexDirection="column">
            {first ? (
              <Heading {...(task.state === "needsYou" && { tone: "needsYou" as const })}>
                {GROUPS[task.state].toUpperCase()}
              </Heading>
            ) : null}
            <TaskRow
              task={task}
              selected={task.id === current?.id}
              status={statusOf(vm, task, separator)}
              tokens={vm.agents.find((a) => a.task === task.id)?.tokens}
              columns={columns}
            />
          </Box>
        );
      })}
      {plan.hidden > 0 ? <T role="muted">{`  + ${plan.hidden} more`}</T> : null}
      {current && plan.previewLines >= 0 ? (
        <Preview vm={vm} task={current} lines={plan.previewLines} />
      ) : null}
      {plan.queueRows > 0 ? (
        <Box flexDirection="column">
          <Heading>{`QUEUED ${queued}`}</Heading>
          {vm.queue.slice(0, plan.queueRows).map((q) => (
            <Box key={q.title} paddingX={1} height={1}>
              <StatusGlyph state="queued" />
              <T wrap="truncate-end">{` ${plain(q.title)} `}</T>
              <T role="muted">{`${separator} waits for ${q.waitsFor}`}</T>
            </Box>
          ))}
        </Box>
      ) : null}
      {plan.mergeRows > 0 ? (
        <Box flexDirection="column">
          <Heading>{`MERGE QUEUE ${vm.mergeQueue.length}`}</Heading>
          {vm.mergeQueue.slice(0, plan.mergeRows).map((m) => (
            <Box key={m.branch} paddingX={1} height={1}>
              <T>{`${m.branch} `}</T>
              <T role="muted" wrap="truncate-end">
                {m.status}
              </T>
            </Box>
          ))}
        </Box>
      ) : null}
      {plan.recentRows > 0 ? (
        <Box flexDirection="column">
          <Heading>RECENT</Heading>
          {vm.workLog.slice(0, plan.recentRows).map((entry, i) => (
            <LogLine key={`${entry.time}-${i}`} entry={entry} />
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
      {orderedTasks(vm).map((task, i) => (
        <Box key={task.id} height={1}>
          <T role="focus">{i === selected ? "▎" : " "}</T>
          <StatusGlyph state={task.state} />
          <T wrap="truncate-end">{` ${task.id} ${plain(task.slug)}`}</T>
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
  return breakpoint === "minimal" ? <OverviewMinimal {...props} /> : <OverviewList {...props} />;
}
