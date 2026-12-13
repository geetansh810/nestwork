import { Box } from "ink";
import type { ReactNode } from "react";
import { useLayout } from "../layout.js";
import { useTheme } from "../theme/theme.js";
import type { ViewModel } from "../model/types.js";
import { Divider, KeyHint, StatusGlyph, T } from "./primitives.js";
import { OwllyFace, type OwllyState } from "./Owlly.js";

export const PAGES = [
  { id: 1, name: "overview", short: "overview" },
  { id: 2, name: "work log", short: "log" },
  { id: 3, name: "modules", short: "modules" },
  { id: 4, name: "journal", short: "journal" },
  { id: 5, name: "cost", short: "cost" },
  { id: 6, name: "settings", short: "settings" },
] as const;

type Counts = ViewModel["counts"];

function CountChips({ counts, short }: { counts: Counts; short: boolean }) {
  const parts: {
    state: "running" | "needsYou" | "paused" | "queued" | "done";
    n: number;
    long: string;
  }[] = [
    { state: "running", n: counts.running, long: "running" },
    { state: "needsYou", n: counts.needsYou, long: "need you" },
    { state: "paused", n: counts.paused, long: "paused" },
    { state: "queued", n: counts.queued, long: "queued" },
  ];
  return (
    <Box>
      {parts.map((p) => (
        <Box key={p.state} marginLeft={1}>
          <StatusGlyph state={p.state} />
          <T role={p.state === "needsYou" ? "needsYou" : p.state === "paused" ? "paused" : "text"}>
            {short ? `${p.n}` : ` ${p.n} ${p.long}`}
          </T>
        </Box>
      ))}
      {short ? null : (
        <Box marginLeft={1}>
          <StatusGlyph state="done" />
          <T role="muted">{` ${counts.doneToday} done today`}</T>
        </Box>
      )}
    </Box>
  );
}

export interface HeaderProps {
  repo: ViewModel["repo"];
  counts: Counts;
  /** Agent screens show the worktree and branch instead of the repo line. */
  location?: { dir: string; branch: string };
  /** On pages 2 to 6: the page's name after the branch, and its own note at the right instead of the counts. */
  page?: { name: string; right: string };
}

/** The logo's wordmark in text: the second half in the brand colour, then its cursor. */
function Wordmark() {
  return (
    <Box>
      <T role="textStrong" bold>
        nest
      </T>
      <T role="brand" bold>
        work_
      </T>
    </Box>
  );
}

/** `nestwork_  dir ~/code/shop-web  ⎇ main  mode gated`, counts on the right. */
export function Header({ repo, counts, location, page }: HeaderProps) {
  const { breakpoint } = useLayout();
  const theme = useTheme();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const repoName = repo.dir.split("/").filter(Boolean).at(-1) ?? repo.dir;
  const branch = theme.symbol("branch");
  return (
    <Box justifyContent="space-between">
      {narrow ? (
        <Box>
          <Wordmark />
          <T role="muted">{` ${repoName} ${branch} ${repo.branch} ${theme.symbol("separator")} ${repo.mode}`}</T>
        </Box>
      ) : (
        <Box>
          <Wordmark />
          <T role="muted">{"  dir "}</T>
          <T>{location?.dir ?? repo.dir}</T>
          <T role="muted">{`  ${branch} `}</T>
          <T>{location?.branch ?? repo.branch}</T>
          {page ? (
            <T role="muted">{`  ${theme.symbol("separator")} ${page.name}`}</T>
          ) : (
            <>
              <T role="muted">{"  mode "}</T>
              <T role="textStrong">{repo.mode}</T>
            </>
          )}
        </Box>
      )}
      {page && !narrow ? (
        <T role="muted">{page.right}</T>
      ) : (
        <CountChips counts={counts} short={narrow} />
      )}
    </Box>
  );
}

/** `1 overview … 6 settings`, with a coloured line under the active page. */
export function TabBar({ active }: { active: number }) {
  const { breakpoint, width } = useLayout();
  const theme = useTheme();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const labels = PAGES.map((p) => `${p.id} ${narrow ? p.short : p.name}`);
  const gap = 3;
  const underline = theme.ascii ? "=" : "━";
  const rule = theme.ascii ? "-" : "─";
  return (
    <Box flexDirection="column" width={width}>
      <Box>
        {labels.map((label, i) => (
          <Box key={label} marginRight={gap}>
            <T
              role={PAGES[i]?.id === active ? "textStrong" : "muted"}
              bold={PAGES[i]?.id === active}
            >
              {label}
            </T>
          </Box>
        ))}
      </Box>
      <Box>
        {labels.map((label, i) => (
          <Box key={label}>
            <T role={PAGES[i]?.id === active ? "focus" : "divider"}>
              {(PAGES[i]?.id === active ? underline : rule).repeat(label.length)}
            </T>
            <T role="divider">
              {rule.repeat(
                i === labels.length - 1
                  ? Math.max(
                      0,
                      width - labels.slice(0, i + 1).reduce((s, l) => s + l.length + gap, 0) + gap,
                    )
                  : gap,
              )}
            </T>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

export interface KeySpec {
  k: string;
  label: string;
  tone?: "needsYou";
  /** Dropped, from the right, when the bar is too wide. */
  optional?: boolean;
}

const KEY_GAP = 1;
const FACE_WIDTH = 7;
const BAR_PADDING = 2;

/** The keys that fit: optional ones are dropped from the right until the rest, plus Owlly's face, fit. */
export function fitKeys(keys: readonly KeySpec[], width: number, noteWidth = 0): KeySpec[] {
  const cost = (key: KeySpec) =>
    key.k.length + 2 + (key.label ? key.label.length + 1 : 0) + KEY_GAP;
  const room = width - BAR_PADDING - FACE_WIDTH - noteWidth;
  const kept = [...keys];
  let total = kept.reduce((sum, key) => sum + cost(key), 0);
  for (let i = kept.length - 1; i >= 0 && total > room; i--) {
    const key = kept[i];
    if (key?.optional) {
      total -= cost(key);
      kept.splice(i, 1);
    }
  }
  return kept;
}

/** The bottom row: key chips, and Owlly's face at the right end. */
export function KeyBar({
  keys,
  face,
  note,
}: {
  keys: readonly KeySpec[];
  face: OwllyState;
  note?: string;
}) {
  const { width } = useLayout();
  const theme = useTheme();
  const shown = fitKeys(keys, width, note ? note.length + 1 : 0);
  return (
    <Box
      width={width}
      height={1}
      flexShrink={0}
      justifyContent="space-between"
      {...(theme.c("surface") && { backgroundColor: theme.c("surface") })}
      paddingX={1}
    >
      <Box>
        {shown.map((key) => (
          <KeyHint key={key.k} k={key.k} label={key.label} {...(key.tone && { tone: key.tone })} />
        ))}
      </Box>
      <Box flexShrink={0}>
        <OwllyFace state={face} />
        {note ? <T role="needsYou">{` ${note}`}</T> : null}
      </Box>
    </Box>
  );
}

export function Frame({ children }: { children: ReactNode }) {
  const { width } = useLayout();
  return (
    <Box flexDirection="column" width={width}>
      {children}
    </Box>
  );
}

export { Divider };
