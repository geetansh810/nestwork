import { Box } from "ink";
import { KeyBar, type KeySpec } from "../components/Chrome.js";
import { Owlly } from "../components/Owlly.js";
import { Panel } from "../components/Panel.js";
import { T, StatusGlyph } from "../components/primitives.js";
import { TextField } from "../components/TextField.js";
import { useLayout } from "../layout.js";
import type { ViewModel } from "../model/types.js";
import { useTheme } from "../theme/theme.js";
import { faceFor } from "./Shell.js";
import { owllyState, type OwllyState } from "../components/Owlly.js";

/** While the box has the keyboard. */
export const TYPING_KEYS: readonly KeySpec[] = [
  { k: "enter", label: "send" },
  { k: "esc", label: "shortcuts: dashboard, approve, help" },
];

/** Once it does not. */
export const START_KEYS: readonly KeySpec[] = [
  { k: "enter", label: "type" },
  { k: "1-3", label: "suggestion" },
  { k: "d", label: "dashboard" },
  { k: ":", label: "commands" },
  { k: "?", label: "help" },
];

const PANEL_GAP = 1;
const MAX_PANEL_ITEMS = 4;

/** Owlly's state on the start page: thinking while a request is out, otherwise from the dashboard. */
export function startOwlly(vm: ViewModel, thinking: boolean): OwllyState {
  if (thinking) return "thinking";
  const base = faceFor(vm);
  return base === "sleeping" && vm.counts.running === 0
    ? "idle"
    : owllyState({
        needsYou: vm.counts.needsYou,
        running: vm.counts.running,
        night: vm.repo.mode === "night",
        failing: vm.tasks.some((t) => t.state === "failed") || vm.problems.length > 0,
      });
}

function Counts({ vm }: { vm: ViewModel }) {
  const { done, failed, needYou, at } = vm.startPage.sinceYouLeft;
  if (!at && done + failed + needYou === 0)
    return <T role="muted">Nothing has happened since you were last here.</T>;
  return (
    <T>
      {at ? `Since you left at ${at}: ` : "Since you were last here: "}
      <T role="ok">{`${done} tasks done`}</T>
      {", "}
      <T role={failed ? "failed" : "muted"}>{`${failed} failed`}</T>
      {", "}
      <T role={needYou ? "needsYou" : "muted"}>{`${needYou} need you`}</T>
      {"."}
    </T>
  );
}

function Header({ vm, state, reduced }: { vm: ViewModel; state: OwllyState; reduced: boolean }) {
  const { breakpoint, width } = useLayout();
  const theme = useTheme();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const sp = vm.startPage;
  const branch = theme.symbol("branch");
  const sep = theme.symbol("separator");
  const info1 = `dir ${vm.repo.dir}  ${branch} ${vm.repo.branch}  mode ${vm.repo.mode}`;
  const info2 = `${sp.branchesReady} ${sp.branchesReady === 1 ? "branch" : "branches"} ready${sp.newFindings ? ` ${sep} journal +${sp.newFindings} findings` : ""}`;
  const infoWidth = Math.max(info1.length, info2.length);
  return (
    <Box marginBottom={1} height={4}>
      <Box marginRight={2} width={9}>
        <Owlly state={state} size={narrow ? "face" : "full"} reducedMotion={reduced} />
      </Box>
      <Box flexDirection="column" flexShrink={1}>
        <T role="textStrong" bold>
          {sp.greeting}
        </T>
        <Counts vm={vm} />
        <T role="muted" wrap="truncate-end">
          {sp.status}
        </T>
      </Box>
      {narrow ? null : (
        // Laid over the right end of the first two rows, so the status line below keeps its full width.
        <Box
          position="absolute"
          marginLeft={Math.max(0, width - 2 - infoWidth)}
          flexDirection="column"
          width={infoWidth}
        >
          <Box justifyContent="flex-end">
            <T role="muted">{"dir "}</T>
            <T>{vm.repo.dir}</T>
            <T role="muted">{`  ${branch} `}</T>
            <T>{vm.repo.branch}</T>
            <T role="muted">{"  mode "}</T>
            <T role="textStrong">{vm.repo.mode}</T>
          </Box>
          <Box justifyContent="flex-end">
            <T role="muted">{info2}</T>
          </Box>
        </Box>
      )}
    </Box>
  );
}

function Panels({ vm }: { vm: ViewModel }) {
  const { width, breakpoint } = useLayout();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const sp = vm.startPage;
  const each = narrow ? width : Math.floor((width - PANEL_GAP * 2) / 3);
  const waiting = (
    <Panel
      key="w"
      title="waiting on you"
      count={sp.waitingOnYou.length}
      tone="needsYou"
      width={each}
    >
      {sp.waitingOnYou.length === 0 ? <T role="muted">Nothing is waiting on you.</T> : null}
      {sp.waitingOnYou.slice(0, MAX_PANEL_ITEMS).map((w) => (
        <Box key={`${w.agent}-${w.text}`}>
          <StatusGlyph state="needsYou" />
          <T>{` ${w.text} `}</T>
          <T role="muted">{w.agent}</T>
        </Box>
      ))}
      {sp.waitingOnYou.length > 0 ? (
        <Box marginTop={1}>
          <T role="textStrong" bg="keyChip">
            {" a "}
          </T>
          <T role="muted">{sp.waitingOnYou.length > 1 ? " review both" : " review"}</T>
        </Box>
      ) : null}
    </Panel>
  );
  const since = (
    <Panel key="s" title="since you left" width={each}>
      {sp.since.length === 0 ? <T role="muted">Nothing yet.</T> : null}
      {sp.since.slice(0, MAX_PANEL_ITEMS).map((row) => (
        <Box key={`${row.text}-${row.note}`}>
          <StatusGlyph state={row.ok ? "done" : "failed"} />
          <T>{` ${row.text} `}</T>
          <T role="muted" wrap="truncate-end">
            {row.note}
          </T>
        </Box>
      ))}
      <Box marginTop={1}>
        <T role="textStrong" bg="keyChip">
          {" l "}
        </T>
        <T role="muted">{" full log"}</T>
      </Box>
    </Panel>
  );
  const next = (
    <Panel key="n" title="suggested next" width={each}>
      {sp.suggested.length === 0 ? <T role="muted">Nothing to suggest.</T> : null}
      {sp.suggested.slice(0, 3).map((text, i) => (
        <Box key={text}>
          <T role="textStrong" bg="keyChip">{` ${i + 1} `}</T>
          <T>{` ${text}`}</T>
        </Box>
      ))}
      {sp.suggestedNote ? (
        <Box marginTop={1}>
          <T role="muted" wrap="truncate-end">
            {sp.suggestedNote}
          </T>
        </Box>
      ) : null}
    </Panel>
  );
  return narrow ? (
    <Box flexDirection="column">{[waiting, next]}</Box>
  ) : (
    <Box columnGap={PANEL_GAP}>{[waiting, since, next]}</Box>
  );
}

export interface StartPageProps {
  vm: ViewModel;
  text: string;
  /** The box has the keyboard. */
  inBox?: boolean;
  thinking?: boolean;
  reducedMotion?: boolean;
  onText(value: string): void;
  onSubmit(value: string): void;
}

/** Screen 8: Owlly's greeting, what needs the person, and the box to ask for work. */
export function StartPage({
  vm,
  text,
  inBox = true,
  thinking = false,
  reducedMotion = false,
  onText,
  onSubmit,
}: StartPageProps) {
  const { width, height, breakpoint } = useLayout();
  const theme = useTheme();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const sp = vm.startPage;
  const state = startOwlly(vm, thinking);
  const border = theme.c("border");
  const showChat = Boolean(sp.lastRequest) && height >= 24;
  const note = vm.counts.needsYou ? `${vm.counts.needsYou} need you` : undefined;
  return (
    <Box flexDirection="column" width={width} height={height}>
      <Box flexDirection="column" flexGrow={1} paddingX={1} paddingTop={1} overflow="hidden">
        <Header vm={vm} state={state} reduced={reducedMotion} />
        <Panels vm={vm} />
        <Box flexGrow={1} />
        {showChat ? (
          <Box flexDirection="column">
            <T role="muted">Last request</T>
            <Box
              borderStyle={theme.border}
              {...(border && { borderColor: border })}
              paddingX={1}
              flexDirection="column"
            >
              <Box>
                <T role="muted">{"you › "}</T>
                <T wrap="truncate-end">{sp.lastRequest}</T>
              </Box>
              {sp.owllyReply ? (
                <Box>
                  <Box flexShrink={0}>
                    <T role="focus">{"owlly › "}</T>
                  </Box>
                  <T wrap="wrap">{sp.owllyReply}</T>
                </Box>
              ) : null}
            </Box>
          </Box>
        ) : null}
        <TextField
          label="Tell the architect what you need"
          value={text}
          focused={inBox}
          manual
          onChange={onText}
          onSubmit={onSubmit}
          placeholder={
            inBox ? "e.g. add rate limiting to /login and write the tests" : "press enter to type"
          }
        />
      </Box>
      <KeyBar
        keys={inBox ? TYPING_KEYS : narrow ? START_KEYS.filter((k) => k.k !== ":") : START_KEYS}
        face={state}
        {...(note && { note })}
      />
    </Box>
  );
}
