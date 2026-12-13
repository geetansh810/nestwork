import { Box } from "ink";
import { Chip, T, StatusGlyph, Divider, type Tone } from "../components/primitives.js";
import { Panel } from "../components/Panel.js";
import { HeaderRow, Row, type Column } from "../components/Table.js";
import { useLayout } from "../layout.js";
import type { WorkLogVm } from "../model/types.js";
import { useTheme } from "../theme/theme.js";
import { TOKENS } from "../theme/tokens.js";

export const KIND_PRESETS: string[][] = [
  ["test", "gate", "route", "git"],
  ["test"],
  ["gate"],
  ["route"],
  ["git"],
];

export interface LogState {
  find: string;
  finding: boolean;
  /** `all`, or an agent name. */
  agent: string;
  kindPreset: number;
  selected: number;
  follow: boolean;
}

export const initialLog = (): LogState => ({
  find: "",
  finding: false,
  agent: "all",
  kindPreset: 0,
  selected: 0,
  follow: true,
});

const COLUMNS: Column[] = [
  { width: TOKENS.layout.columns.workLog.time, header: "time" },
  { width: TOKENS.layout.columns.workLog.agent + 1, header: "agent" },
  { width: TOKENS.layout.columns.workLog.task + 1, header: "task" },
  { width: TOKENS.layout.columns.workLog.step + 1, header: "step" },
  { width: TOKENS.layout.columns.workLog.kind, header: "kind" },
  { width: "flex", header: "event" },
  { width: TOKENS.layout.columns.workLog.tokens, header: "tok", align: "right" },
];

const KIND_ROLE: Record<string, Tone> = {
  test: "ok",
  gate: "needsYou",
  route: "focus",
  git: "focus",
};

function kindTone(row: WorkLogVm): Tone {
  if (row.ok === false) return "failed";
  return KIND_ROLE[row.kind] ?? "text";
}

export function LogRow({ row, selected }: { row: WorkLogVm; selected: boolean }) {
  const theme = useTheme();
  const status = row.waiting
    ? "needsYou"
    : row.paused
      ? "paused"
      : row.ok === true
        ? "done"
        : row.ok === false
          ? "failed"
          : undefined;
  const glyph = status ? theme.status(status) : undefined;
  const tone: Tone | undefined = row.waiting ? "needsYou" : row.paused ? "paused" : undefined;
  return (
    <Row
      selected={selected}
      columns={COLUMNS}
      cells={[
        { text: row.time, role: "muted" },
        { text: row.agent, ...(selected && { bold: true }) },
        { text: row.task ?? "—", role: "muted" },
        { text: String(row.step), role: "muted" },
        { text: row.kind, role: kindTone(row) },
        <Box key="e">
          {glyph ? <T role={glyph.role}>{`${glyph.glyph} `}</T> : null}
          <T {...(tone && { role: tone })} wrap="truncate-end">
            {row.text}
          </T>
        </Box>,
        { text: row.tokens ?? "—", role: "muted" },
      ]}
    />
  );
}

function Entry({ row, width }: { row: WorkLogVm | undefined; width: number }) {
  const theme = useTheme();
  if (!row) return <T role="muted">Nothing selected.</T>;
  const glyph = row.waiting
    ? theme.status("needsYou")
    : row.paused
      ? theme.status("paused")
      : row.ok === true
        ? theme.status("done")
        : row.ok === false
          ? theme.status("failed")
          : undefined;
  const sep = ` ${theme.symbol("separator")} `;
  const d = row.detail;
  return (
    <Box flexDirection="column">
      <T
        role="muted"
        bold
        wrap="truncate-end"
      >{`ENTRY ${row.time}${sep}${row.agent}${sep}${row.task ?? "—"}${sep}step ${row.step}`}</T>
      <Box marginTop={1}>
        {glyph ? <T role={glyph.role}>{`${glyph.glyph} `}</T> : null}
        <T wrap="wrap">{row.text}</T>
      </Box>
      {d?.meta ? <T role="muted">{d.meta}</T> : row.event ? <T role="muted">{row.event}</T> : null}
      <Divider width={width} />
      {d?.ran ? (
        <Box flexDirection="column">
          <T role="muted">ran</T>
          <Box borderStyle={theme.border} paddingX={1}>
            <T wrap="wrap">{d.ran}</T>
          </Box>
        </Box>
      ) : null}
      {d?.saw ? (
        <Box>
          <T role="muted">{"saw "}</T>
          <T wrap="wrap">{d.saw}</T>
        </Box>
      ) : null}
      {d?.did ? (
        <Box>
          <T role="muted">{"did "}</T>
          <T wrap="wrap">{d.did}</T>
        </Box>
      ) : null}
      {!d ? <T role="muted">No more detail was recorded for this event.</T> : null}
    </Box>
  );
}

export interface WorkLogProps {
  rows: WorkLogVm[];
  total: number;
  state: LogState;
  kinds: string[];
}

/** Screen 9: filters on top, the log as a table, and the selected entry beside it. */
export function WorkLog({ rows, total, state, kinds }: WorkLogProps) {
  const theme = useTheme();
  const { width, height, breakpoint } = useLayout();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const entryWidth = narrow ? 0 : Math.floor(width * 0.3);
  const tableWidth = width - entryWidth - (narrow ? 0 : 1);
  // Header 1, tabs 2, filter row 1, keys 1; inside the panel: borders 2, column header 1, footer 2.
  const visible = Math.max(1, height - 10);
  const start = Math.max(0, Math.min(state.selected - visible + 1, rows.length - visible));
  const shown = rows.slice(start, start + visible);
  const selected = rows[state.selected];
  return (
    <Box flexDirection="column" width={width}>
      <Box justifyContent="space-between">
        <Box>
          <T role="muted">{"find "}</T>
          <Box marginRight={1}>
            <T bg="keyChip">
              {` ${state.find || (state.finding ? "" : "text, file or task id")}${state.finding ? (theme.ascii ? "_" : "▍") : ""} `.padEnd(
                narrow ? 22 : 30,
              )}
            </T>
          </Box>
          {narrow ? null : (
            <>
              <Chip label={`agent: ${state.agent}`} />
              <Chip label="task: all" />
              <Chip label={`kind: ${kinds.join(", ")}`} active />
            </>
          )}
        </Box>
        <Box>
          <T role="textStrong" bg="keyChip">
            {" f "}
          </T>
          <T role={state.follow ? "ok" : "muted"}>{state.follow ? " following" : " follow live"}</T>
        </Box>
      </Box>
      <Box columnGap={1}>
        <Panel title="" width={tableWidth} height={visible + 5}>
          <HeaderRow columns={COLUMNS} />
          {shown.map((row, i) => (
            <LogRow
              key={`${row.time}-${start + i}`}
              row={row}
              selected={start + i === state.selected}
            />
          ))}
          {rows.length === 0 ? <T role="muted">Nothing matches.</T> : null}
          <Box flexGrow={1} />
          <Divider width={tableWidth - 4} />
          <T role="muted">{`showing ${shown.length} of ${total} matching ${theme_sep()} j  move  enter  open entry`}</T>
        </Panel>
        {narrow ? null : (
          <Panel title="" width={entryWidth} height={visible + 5}>
            <Entry row={selected} width={entryWidth - 4} />
            <Box flexGrow={1} />
            <Box>
              <T role="textStrong" bg="keyChip">
                {" r "}
              </T>
              <T role="muted">{" replay  "}</T>
              <T role="textStrong" bg="keyChip">
                {" w "}
              </T>
              <T role="muted">{" why?"}</T>
            </Box>
          </Panel>
        )}
      </Box>
    </Box>
  );
}

const theme_sep = () => "·";
export { StatusGlyph };
