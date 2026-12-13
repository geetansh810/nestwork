import { Box } from "ink";
import { Bar } from "../components/Meter.js";
import { Panel } from "../components/Panel.js";
import { HeaderRow, Row, type Column } from "../components/Table.js";
import { StatusGlyph, T, type Tone } from "../components/primitives.js";
import { fmtTokens } from "../format.js";
import { useLayout } from "../layout.js";
import type { CostVm, ViewModel } from "../model/types.js";
import { useTheme } from "../theme/theme.js";

export interface CostState {
  /** 1 for today, 7 for the week. */
  days: 1 | 7;
  group: "task" | "agent" | "model";
}

export const initialCost = (): CostState => ({ days: 1, group: "task" });

const GAP = 1;
const RESULT: Record<
  string,
  { state: "running" | "needsYou" | "paused" | "queued" | "done" | "failed"; word: string }
> = {
  running: { state: "running", word: "running" },
  needs_you: { state: "needsYou", word: "waiting" },
  paused: { state: "paused", word: "paused" },
  queued: { state: "queued", word: "queued" },
  done: { state: "done", word: "done" },
  failed: { state: "failed", word: "failed" },
};

function Tile({
  label,
  big,
  sub,
  tone,
  width,
}: {
  label: string;
  big: string;
  sub: string;
  tone?: "ok";
  width: number;
}) {
  const theme = useTheme();
  const border = theme.c(tone === "ok" ? "ok" : "border");
  return (
    <Box
      flexDirection="column"
      width={width}
      borderStyle={theme.border}
      {...(border && { borderColor: border })}
      paddingX={1}
    >
      <T role="muted">{label}</T>
      <T role="textStrong" bold>
        {big}
      </T>
      <T role="muted" wrap="truncate-end">
        {sub}
      </T>
    </Box>
  );
}

const TASK_COLUMNS: Column[] = [
  { width: 22, header: "task" },
  { width: "flex", header: "models" },
  { width: 7, header: "tokens", align: "right" },
  { width: 6, header: "tries", align: "right" },
  { width: 10, header: "result" },
];

/** Screen 12: tokens today, by task and by model. Money only with an API key; a plan shows tokens. */
export function Cost({ vm, cost, state }: { vm: ViewModel; cost: CostVm; state: CostState }) {
  const { width, breakpoint } = useLayout();
  const theme = useTheme();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const sep = ` ${theme.symbol("separator")} `;
  const tiles = narrow ? 2 : 4;
  const tileWidth = Math.floor((width - GAP * (tiles - 1)) / tiles);
  const totals = cost.totals;
  const perMerged = totals.merged ? fmtTokens(Math.round(totals.tokens / totals.merged)) : "—";
  const usage = vm.usage.percent === null ? "?" : `${vm.usage.percent}%`;
  const period = state.days === 1 ? "today" : "this week";
  // The daemon works out savings for today only.
  const saved = state.days === 1 ? vm.tokensToday.savedVsAllOpusPercent : null;
  const maxModel = Math.max(1, ...cost.models.map((m) => m.tokens));
  const rows =
    state.group === "task"
      ? cost.tasks.map((t) => ({
          name: t.name,
          models: t.models.join(", "),
          tokens: t.tokens,
          tries: String(t.tries),
          result: t.result,
        }))
      : (state.group === "agent" ? cost.agents : cost.models).map((x) => ({
          name: x.name,
          models: "",
          tokens: x.tokens,
          tries: "",
          result: "",
        }));
  const left = narrow ? width : Math.floor(width * 0.68);
  const right = width - left - GAP;
  return (
    <Box flexDirection="column" width={width}>
      <Box columnGap={GAP} flexWrap="wrap">
        <Tile
          label={`tokens ${period}`}
          big={fmtTokens(totals.tokens)}
          sub={`across ${totals.tasks} tasks`}
          width={tileWidth}
        />
        <Tile
          label="saved vs all-opus"
          big={saved === null ? "—" : `${saved}%`}
          sub={saved === null ? "shown for today, once runs finish" : "weighted by model price"}
          width={tileWidth}
        />
        {narrow ? null : (
          <Tile
            label="claude usage"
            big={usage}
            sub={`of window${sep}pacing ${vm.usage.pacing}`}
            width={tileWidth}
          />
        )}
        {narrow ? null : (
          <Tile
            label="tokens per merged task"
            big={perMerged}
            sub={`${totals.merged} merged`}
            width={tileWidth}
          />
        )}
      </Box>
      <Box columnGap={GAP}>
        <Panel title={`by ${state.group}${sep}most tokens first`} width={left}>
          <HeaderRow columns={TASK_COLUMNS} />
          {rows.length === 0 ? <T role="muted">No runs yet.</T> : null}
          {rows.slice(0, 12).map((r) => {
            const res = RESULT[r.result];
            return (
              <Row
                key={r.name}
                gutter={1}
                columns={TASK_COLUMNS}
                cells={[
                  r.name,
                  { text: r.models, role: "muted" },
                  fmtTokens(r.tokens),
                  r.tries,
                  res ? (
                    <Box key="r">
                      <StatusGlyph state={res.state} />
                      <T
                        role={
                          (res.state === "done" || res.state === "running"
                            ? "ok"
                            : res.state === "failed"
                              ? "failed"
                              : "needsYou") as Tone
                        }
                      >{` ${res.word}`}</T>
                    </Box>
                  ) : (
                    ""
                  ),
                ]}
              />
            );
          })}
        </Panel>
        {narrow ? null : (
          <Panel title="by model" width={right}>
            {cost.models.length === 0 ? <T role="muted">No runs yet.</T> : null}
            {cost.models.map((m) => (
              <Box key={m.name} flexDirection="column" marginTop={0}>
                <Box justifyContent="space-between">
                  <T>{m.name}</T>
                  <T role="muted">{fmtTokens(m.tokens)}</T>
                </Box>
                <Bar width={right - 4} percent={(m.tokens / maxModel) * 100} tone="focus" />
              </Box>
            ))}
            <Box marginTop={1}>
              <T role="muted" bold>
                THIS WEEK
              </T>
            </Box>
            <T>{`${fmtTokens(totals.tokens)} tokens${sep}${totals.merged} merged`}</T>
          </Panel>
        )}
      </Box>
    </Box>
  );
}
