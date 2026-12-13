import type { JournalEntry } from "@nestwork/core";
import { statusOf } from "./Journal.js";
import { Box, Text } from "ink";
import { Divider, StatusGlyph, T } from "../components/primitives.js";
import { PipelineBar } from "../components/PipelineBar.js";
import { Panel } from "../components/Panel.js";
import { DiffView } from "../components/DiffView.js";
import { fmtMinutes, fmtTokens } from "../format.js";
import { useLayout } from "../layout.js";
import type { AgentVm, DetailVm, TaskVm, ViewModel } from "../model/types.js";
import { useTheme } from "../theme/theme.js";

function JournalTab({ entries }: { entries: readonly JournalEntry[] }) {
  const theme = useTheme();
  if (entries.length === 0) return <T role="muted">No notes from this task yet.</T>;
  return (
    <Box flexDirection="column">
      {entries.map((entry) => {
        const mark = theme.journal(statusOf(entry));
        return (
          <Box key={entry.id}>
            <T role={mark.role}>{`${mark.glyph} `}</T>
            <T wrap="truncate-end">{`${entry.kind}: ${entry.text}`}</T>
          </Box>
        );
      })}
    </Box>
  );
}

export const DETAIL_TABS = ["output", "diff", "journal", "usage"] as const;

export interface DetailState {
  agent: string;
  /** 1 to 4. */
  tab: number;
  file: number;
  scroll: number;
}

const LEFT_WIDTH = 24;
const TOP_ROWS = 3;
const KEY_ROWS = 1;
const FILES_ROWS = 6;
const MAX_FILE_LINES = 3;

export const DETAIL_KEYS = [
  { k: "1-4", label: "tabs" },
  { k: "j k", label: "scroll" },
  { k: "] [", label: "next / prev file" },
  { k: "o", label: "open in $EDITOR", optional: true },
  { k: "c", label: "comment to agent", optional: true },
  { k: "p", label: "pause", optional: true },
  { k: "esc", label: "back" },
] as const;

function TopLines({
  vm,
  agent,
  task,
}: {
  vm: ViewModel;
  agent: AgentVm;
  task: TaskVm | undefined;
}) {
  const theme = useTheme();
  const { breakpoint, width } = useLayout();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const sep = ` ${theme.symbol("separator")} `;
  const crumb = theme.symbol("crumb");
  const branch = theme.symbol("branch");
  const worktreePath = agent.worktree ? `${vm.repo.dir}/${agent.worktree}` : vm.repo.dir;
  const routed = vm.detail?.routedBecause ?? agent.routedBecause;
  const stateWord = agent.state === "needsYou" ? "needs you" : agent.state;
  const facts = `${agent.role}${sep}${agent.model}`;
  const usage = `attempt ${agent.attempt ?? 1}${sep}${fmtTokens(agent.tokens)} tokens${sep}${fmtMinutes(agent.minutes)}`;
  return (
    <Box flexDirection="column" width={width} overflow="hidden">
      <Box justifyContent="space-between" height={1}>
        <Box flexShrink={0}>
          <T role="muted">{`nestwork ${crumb} agents ${crumb} `}</T>
          <T role="textStrong" bold>
            {agent.name}
          </T>
          <T> </T>
          <StatusGlyph state={agent.state} />
          <T
            role={
              agent.state === "running" ? "ok" : agent.state === "needsYou" ? "needsYou" : "muted"
            }
          >{` ${stateWord}`}</T>
        </Box>
        <Box flexShrink={1} marginLeft={2}>
          <Text wrap="truncate-end">
            <T role="muted">{facts}</T>
            {routed && !narrow ? <T role="focus">{` (routed: ${routed})`}</T> : null}
            <T role="muted">{`${sep}${usage}`}</T>
          </Text>
        </Box>
      </Box>
      <Box height={1}>
        {narrow ? (
          <T role="muted" wrap="truncate-end">
            {[
              agent.worktree?.replace(".nestwork/", ""),
              agent.port ? `:${agent.port}` : undefined,
              agent.db,
              agent.source,
            ]
              .filter(Boolean)
              .join(sep)}
          </T>
        ) : (
          <Text wrap="truncate-end">
            <T role="muted">{"dir "}</T>
            <T>{worktreePath}</T>
            <T role="muted">{`  ${branch} `}</T>
            <T>{agent.branch ?? vm.repo.branch}</T>
            <T role="muted">{`${sep}repo on ${branch} ${vm.repo.branch}`}</T>
          </Text>
        )}
      </Box>
      <Box height={1}>
        {task ? (
          <>
            <Box flexShrink={0}>
              <T role="muted">{"task "}</T>
              <T role="textStrong">{`${task.id} ${task.slug}`}</T>
              <T role="muted">{`${sep}${task.track}${sep}`}</T>
              <PipelineBar step={task.step} skipped={task.skipped} />
            </Box>
            <Text wrap="truncate-end">
              <T>{` step ${task.step} ${task.stepName}`}</T>
              {task.next && !narrow ? <T role="muted">{`${sep}next: ${task.next}`}</T> : null}
              {narrow ? null : <T role="muted">{`${sep}mode ${vm.repo.mode}`}</T>}
            </Text>
          </>
        ) : (
          <T role="muted"> </T>
        )}
      </Box>
    </Box>
  );
}

function AgentList({ vm, selected }: { vm: ViewModel; selected: string }) {
  const theme = useTheme();
  return (
    <>
      {vm.agents.map((a) => (
        <Box key={a.name}>
          <T role="focus">{a.name === selected ? theme.symbol("selEdge") : " "}</T>
          <StatusGlyph state={a.state} />
          <T
            role={a.state === "needsYou" ? "needsYou" : undefined}
            {...(a.name === selected && { bold: true })}
          >{` ${a.name}`}</T>
        </Box>
      ))}
    </>
  );
}

function Context({ agent }: { agent: AgentVm }) {
  const rows: [string, string | undefined][] = [
    [
      "worktree · branch",
      [agent.worktree?.replace(".nestwork/", ""), agent.branch].filter(Boolean).join("\n"),
    ],
    ["port · db", agent.port ? `${agent.port} · ${agent.db ?? "-"}` : undefined],
    ["agent from", agent.source === "repo" ? "repo .claude/agents" : agent.source],
    ["journal in", agent.journalIn === undefined ? undefined : `${agent.journalIn} findings`],
  ];
  return (
    <Box flexDirection="column" marginTop={1}>
      <T role="muted" bold>
        CONTEXT
      </T>
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <Box key={k} flexDirection="column">
            <T role="muted">{k}</T>
            <T>{v}</T>
          </Box>
        ))}
    </Box>
  );
}

function Tabs({ active, detail }: { active: number; detail: DetailVm | null }) {
  return (
    <Box justifyContent="space-between">
      <Box>
        {DETAIL_TABS.map((name, i) => (
          <Box key={name} marginRight={3}>
            <T
              role={active === i + 1 ? "textStrong" : "muted"}
              bold={active === i + 1}
              {...(active === i + 1 && { underline: true })}
            >{`${i + 1} ${name}`}</T>
          </Box>
        ))}
      </Box>
      {detail ? (
        <Box>
          <T role="ok">{`+${detail.totalAdd}`}</T>
          <T role="failed">{` -${detail.totalDel}`}</T>
          <T role="muted">{` · ${detail.files.length} files`}</T>
        </Box>
      ) : null}
    </Box>
  );
}

function DiffTab({
  detail,
  state,
  height,
  width,
}: {
  detail: DetailVm;
  state: DetailState;
  height: number;
  width: number;
}) {
  const theme = useTheme();
  const file = detail.files[Math.min(state.file, Math.max(0, detail.files.length - 1))];
  const lines = file?.lines ?? [];
  const diffRows = Math.max(1, height - 2 - FILES_ROWS);
  return (
    <Box flexDirection="column">
      <Box justifyContent="space-between">
        <Box>
          <T role="textStrong">{file?.path ?? file?.name ?? "no changes yet"}</T>
          {file ? (
            <>
              <T role="ok">{`  +${file.add}`}</T>
              <T role="failed">{` -${file.del}`}</T>
            </>
          ) : null}
        </Box>
        <T role="muted">{file ? `file ${state.file + 1} of ${detail.files.length}` : ""}</T>
      </Box>
      <Divider width={width} />
      {lines.length ? (
        <DiffView lines={lines} height={diffRows} scroll={state.scroll} width={width} />
      ) : (
        <Box height={diffRows}>
          <T role="muted">
            {file ? "No preview for this file." : "Nothing changed in the worktree yet."}
          </T>
        </Box>
      )}
      <Box>
        <Box flexDirection="column" width={Math.floor(width / 2)}>
          <T role="muted" bold>
            FILES
          </T>
          {detail.files.slice(0, MAX_FILE_LINES).map((f, i) => (
            <Box key={f.path ?? f.name}>
              <T role="focus">{i === state.file ? `${theme.symbol("crumb")} ` : "  "}</T>
              <T {...(i !== state.file && { role: "muted" as const })}>{`${f.name} `}</T>
              <T role="ok">{`+${f.add}`}</T>
              {f.del ? <T role="failed">{` -${f.del}`}</T> : null}
            </Box>
          ))}
          {detail.files.length > MAX_FILE_LINES ? (
            <T role="muted">{`+ ${detail.files.length - MAX_FILE_LINES} more`}</T>
          ) : null}
        </Box>
        <Box flexDirection="column">
          <T role="muted" bold>
            CHECKS
          </T>
          {detail.checks.length === 0 ? <T role="muted">none run yet</T> : null}
          {detail.checks.slice(0, MAX_FILE_LINES).map((c) => (
            <Box key={c.text}>
              <T
                role={c.ok === null ? "muted" : c.ok ? "ok" : "failed"}
              >{`${c.ok === null ? theme.status("queued").glyph : c.ok ? theme.status("done").glyph : theme.status("failed").glyph} `}</T>
              <T>{c.text}</T>
              {c.note ? <T role="muted">{` ${c.note}`}</T> : null}
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

function OutputTab({ detail, height }: { detail: DetailVm | null; height: number }) {
  const theme = useTheme();
  const lines = (detail?.output ?? []).slice(-Math.max(1, height - 2));
  if (lines.length === 0) return <T role="muted">No output yet.</T>;
  return (
    <Box flexDirection="column">
      {lines.map((line, i) => (
        <Box key={i}>
          <Box marginRight={1}>
            <T role="muted">{theme.symbol("crumb")}</T>
          </Box>
          {line.ok === true ? <T role="ok">{`${theme.status("done").glyph} `}</T> : null}
          <T
            {...(line.ok === true && { role: "ok" as const })}
            {...(line.ok === false && { role: "failed" as const })}
            wrap="truncate-end"
          >
            {line.text}
          </T>
        </Box>
      ))}
    </Box>
  );
}

function UsageTab({ agent }: { agent: AgentVm }) {
  const rows: [string, string][] = [
    ["model", agent.model],
    ["tokens", fmtTokens(agent.tokens)],
    ["running", fmtMinutes(agent.minutes)],
    ["attempt", String(agent.attempt ?? 1)],
    ["agent from", agent.source],
  ];
  return (
    <Box flexDirection="column">
      {rows.map(([k, v]) => (
        <Box key={k}>
          <Box width={14}>
            <T role="muted">{k}</T>
          </Box>
          <T>{v}</T>
        </Box>
      ))}
    </Box>
  );
}

/** Screen 2: one agent: its task line, its output, its diff and checks. */
export function Detail({ vm, state }: { vm: ViewModel; state: DetailState }) {
  const { width, height, breakpoint } = useLayout();
  const agent = vm.agents.find((a) => a.name === state.agent) ?? vm.agents[0];
  if (!agent) return <T role="muted">No agent selected.</T>;
  const task = vm.tasks.find((t) => t.id === agent.task);
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const topRows = TOP_ROWS;
  const bodyHeight = height - topRows - KEY_ROWS;
  const detail = vm.detail && vm.detail.agent === agent.name ? vm.detail : null;
  const rightWidth = (narrow ? width : width - LEFT_WIDTH - 1) - 4;
  return (
    <Box flexDirection="column" width={width} height={height - KEY_ROWS}>
      <TopLines vm={vm} agent={agent} task={task} />
      <Box columnGap={1} height={bodyHeight}>
        {narrow ? null : (
          <Panel title="agents" width={LEFT_WIDTH} height={bodyHeight}>
            <AgentList vm={vm} selected={agent.name} />
            <Context agent={agent} />
          </Panel>
        )}
        <Panel title="" height={bodyHeight} flexGrow={1}>
          <Tabs active={state.tab} detail={detail} />
          <Divider width={rightWidth} />
          {state.tab === 1 ? <OutputTab detail={detail} height={bodyHeight - 4} /> : null}
          {state.tab === 2 ? (
            detail ? (
              <DiffTab detail={detail} state={state} height={bodyHeight - 4} width={rightWidth} />
            ) : (
              <T role="muted">Loading the diff…</T>
            )
          ) : null}
          {state.tab === 3 ? <JournalTab entries={detail?.journal ?? []} /> : null}
          {state.tab === 4 ? <UsageTab agent={agent} /> : null}
        </Panel>
      </Box>
    </Box>
  );
}
