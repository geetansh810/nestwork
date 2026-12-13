import { Box } from "ink";
import type { JournalEntry } from "@nestwork/core";
import { Panel } from "../components/Panel.js";
import { Chip, KeyHint, T } from "../components/primitives.js";
import { HeaderRow, Row, type Column } from "../components/Table.js";
import { useLayout } from "../layout.js";
import { useTheme } from "../theme/theme.js";

// In the order the design draws the chips.
export const JOURNAL_KIND_FILTERS = ["all", "finding", "failure", "output", "decision"] as const;
export const JOURNAL_STATUS_FILTERS = ["any", "verified", "unverified", "stale"] as const;

export interface JournalState {
  kind: number;
  status: number;
  find: string;
  finding: boolean;
  selected: number;
  /** Narrow terminals show the entry instead of the table. */
  open: boolean;
  /** The entry `x` was pressed on once. */
  removing: number | null;
}

export const initialJournal = (): JournalState => ({
  kind: 0,
  status: 0,
  find: "",
  finding: false,
  selected: 0,
  open: false,
  removing: null,
});

export type EntryStatus = "verified" | "unverified" | "stale";
export const statusOf = (e: JournalEntry): EntryStatus =>
  e.stale ? "stale" : e.verified ? "verified" : "unverified";

export function filterEntries(entries: readonly JournalEntry[], state: JournalState) {
  const kind = JOURNAL_KIND_FILTERS[state.kind];
  const status = JOURNAL_STATUS_FILTERS[state.status];
  const text = state.find.trim().toLowerCase();
  return entries.filter(
    (e) =>
      (kind === "all" || e.kind === kind) &&
      (status === "any" || statusOf(e) === status) &&
      (!text || `${e.text} ${e.files.map((f) => f.path).join(" ")}`.toLowerCase().includes(text)),
  );
}

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;

export function age(at: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - at) / MINUTE_MS));
  if (minutes < HOUR_MINUTES) return `${minutes}m`;
  if (minutes < DAY_MINUTES) return `${Math.floor(minutes / HOUR_MINUTES)}h`;
  return `${Math.floor(minutes / DAY_MINUTES)}d`;
}

const COLUMNS: Column[] = [
  { header: "", width: 1 },
  { header: "kind", width: 8 },
  { header: "entry", width: "flex" },
  { header: "from", width: 9 },
  { header: "age", width: 4 },
];

const TONE = { verified: "ok", unverified: "paused", stale: "muted" } as const;

function EntryRow({
  entry,
  selected,
  now,
}: {
  entry: JournalEntry;
  selected: boolean;
  now: number;
}) {
  const theme = useTheme();
  const status = statusOf(entry);
  const tone = status === "verified" ? undefined : TONE[status];
  return (
    <Row
      selected={selected}
      columns={COLUMNS}
      cells={[
        { text: theme.journal(status).glyph, role: TONE[status] },
        { text: entry.kind, ...(tone && { role: tone }) },
        <Box key="entry" paddingRight={1}>
          <T wrap="truncate-end" {...(tone && { role: tone })}>
            {entry.text}
          </T>
        </Box>,
        { text: entry.agent, role: "muted" },
        { text: age(entry.createdAt, now), role: "muted" },
      ]}
    />
  );
}

function Detail({ entry, now }: { entry: JournalEntry | undefined; now: number }) {
  const theme = useTheme();
  if (!entry) return <T role="muted">Nothing selected.</T>;
  const sep = ` ${theme.symbol("separator")} `;
  const status = statusOf(entry);
  const files = entry.files.map((f) => f.path);
  const facts: [string, string][] = [
    ...(files.length ? ([["files", files.join(", ")]] as [string, string][]) : []),
    [
      "from",
      `${entry.agent}${entry.taskId ? `${sep}T-${entry.taskId}` : ""}${sep}${age(entry.createdAt, now)} ago`,
    ],
    ...(entry.proof ? ([["proof", entry.proof]] as [string, string][]) : []),
    ["used by", `${entry.uses} later runs`],
    ...(files.length
      ? ([["goes stale", `when ${files.join(" or ")} changes`]] as [string, string][])
      : []),
  ];
  return (
    <Box flexDirection="column">
      <T role="muted" bold>{`${entry.kind.toUpperCase()}${sep}${status}`}</T>
      <Box marginY={1}>
        <T role="textStrong" wrap="wrap">
          {entry.text}
        </T>
      </Box>
      {facts.map(([label, value]) => (
        <Box key={label}>
          <T wrap="wrap">
            <T role="muted">{`${label} `}</T>
            {value}
          </T>
        </Box>
      ))}
    </Box>
  );
}

/** Screen 11: what agents have noted, how far to trust it, and where it came from. */
export function Journal({
  entries,
  state,
  now,
}: {
  entries: readonly JournalEntry[];
  state: JournalState;
  now: number;
}) {
  const { width, height, breakpoint } = useLayout();
  const theme = useTheme();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const shown = filterEntries(entries, state);
  const selected = shown[Math.min(state.selected, shown.length - 1)];
  // Header 1, tabs 2, filter row 1, keys 1; inside the panel: borders 2, column header 1, legend 1.
  const rows = Math.max(3, height - 10);
  const start = Math.max(0, Math.min(state.selected - rows + 1, shown.length - rows));
  const detailWidth = narrow ? 0 : Math.floor(width * 0.33);
  const tableWidth = width - detailWidth - (narrow ? 0 : 1);

  if (narrow && state.open) {
    return (
      <Panel title="" width={width}>
        <Detail entry={selected} now={now} />
      </Panel>
    );
  }

  return (
    <Box flexDirection="column" width={width}>
      <Box justifyContent="space-between">
        <Box columnGap={1}>
          {narrow ? (
            <T>{`kind: ${JOURNAL_KIND_FILTERS[state.kind]}  status: ${JOURNAL_STATUS_FILTERS[state.status]}`}</T>
          ) : (
            <>
              {JOURNAL_KIND_FILTERS.map((kind, i) => (
                <Chip
                  key={kind}
                  label={kind === "all" ? "all kinds" : kind}
                  active={i === state.kind}
                />
              ))}
              <T role="muted">{theme.symbol("separator")}</T>
              {JOURNAL_STATUS_FILTERS.slice(1).map((status, i) => (
                <Chip key={status} label={status} active={i + 1 === state.status} />
              ))}
            </>
          )}
        </Box>
        <Box>
          {state.finding || state.find ? (
            <T>{`find: ${state.find}${state.finding ? (theme.ascii ? "_" : "▍") : ""}`}</T>
          ) : (
            <KeyHint k="/" label="find" />
          )}
        </Box>
      </Box>
      <Box columnGap={1}>
        <Panel title="" width={tableWidth} height={rows + 4}>
          <HeaderRow columns={COLUMNS} />
          {shown.slice(start, start + rows).map((entry, i) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              selected={start + i === Math.min(state.selected, shown.length - 1)}
              now={now}
            />
          ))}
          {shown.length === 0 ? (
            <T role="muted">
              {entries.length ? "No entry matches." : "Nothing yet. Agents add notes as they work."}
            </T>
          ) : null}
          <Box flexGrow={1} />
          <T role="muted" wrap="truncate-end">
            {`${theme.journal("verified").glyph} verified by a test or you  ${theme.journal("unverified").glyph} hint only  ${theme.journal("stale").glyph} code changed since, check again`}
          </T>
        </Panel>
        {narrow ? null : (
          <Panel title="" width={detailWidth} height={rows + 4}>
            <Detail entry={selected} now={now} />
            <Box flexGrow={1} />
            <Box>
              <KeyHint k="v" label="verify" />
              <KeyHint k="x" label="remove" />
            </Box>
            <KeyHint k="e" label="export to LEARNINGS.md" />
          </Panel>
        )}
      </Box>
    </Box>
  );
}
