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

/** Only what there is something to say about. */
function CountChips({ counts, short }: { counts: Counts; short: boolean }) {
  const all: { state: "running" | "needsYou" | "paused" | "queued"; n: number; long: string }[] = [
    { state: "running", n: counts.running, long: "running" },
    { state: "needsYou", n: counts.needsYou, long: "need you" },
    { state: "paused", n: counts.paused, long: "paused" },
    { state: "queued", n: counts.queued, long: "queued" },
  ];
  const parts = all.filter((p) => p.n > 0);
  if (parts.length === 0) return <T role="muted">idle</T>;
  return (
    <Box>
      {parts.map((p) => (
        <Box key={p.state} marginLeft={2}>
          <StatusGlyph state={p.state} />
          <T role={p.state === "needsYou" ? "needsYou" : p.state === "paused" ? "paused" : "text"}>
            {short ? `${p.n}` : ` ${p.n} ${p.long}`}
          </T>
        </Box>
      ))}
    </Box>
  );
}

export interface HeaderProps {
  repo: ViewModel["repo"];
  counts: Counts;
  /** On pages 2 to 6: the page's name after the branch, and its own note at the right instead of the counts. */
  page?: { name: string; right: string };
}

/** `nestwork_  shop-web · main · gated`, what needs attention on the right. */
export function Header({ repo, counts, page }: HeaderProps) {
  const { breakpoint } = useLayout();
  const theme = useTheme();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const repoName = repo.dir.split("/").filter(Boolean).at(-1) ?? repo.dir;
  const separator = theme.symbol("separator");
  return (
    <Box justifyContent="space-between" paddingX={1} height={1}>
      <Box>
        <Wordmark />
        <T role="muted">{`  ${repoName} ${separator} ${repo.branch} ${separator} `}</T>
        <T role="textStrong">{page ? page.name : repo.mode}</T>
      </Box>
      {page && !narrow ? (
        <T role="muted">{page.right}</T>
      ) : (
        <CountChips counts={counts} short={narrow} />
      )}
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

const keyCost = (key: KeySpec | undefined): number =>
  key ? key.k.length + 2 + (key.label ? key.label.length + 1 : 0) + KEY_GAP : 0;

/** The keys that fit: optional ones are dropped from the right until the rest, plus Owlly's face, fit. */
export function fitKeys(keys: readonly KeySpec[], width: number, noteWidth = 0): KeySpec[] {
  const room = width - BAR_PADDING - FACE_WIDTH - noteWidth;
  const kept = [...keys];
  let total = kept.reduce((sum, key) => sum + keyCost(key), 0);
  for (let i = kept.length - 1; i >= 0 && total > room; i--) {
    const key = kept[i];
    if (key?.optional) {
      total -= keyCost(key);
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

const PAGE_GAP = 2;
const PAGES_TO_KEYS = 3;

/** The one bottom row of a page: the pages, the keys that work here and Owlly's face. */
export function NavBar({
  active,
  keys,
  face,
  note,
}: {
  active: number;
  keys: readonly KeySpec[];
  face: OwllyState;
  note?: string;
}) {
  const { width } = useLayout();
  const theme = useTheme();
  const noteWidth = note ? note.length + 1 : 0;
  const widthOf = (labels: string[]) =>
    labels.reduce((sum, label) => sum + label.length + PAGE_GAP, 0) + PAGES_TO_KEYS;
  const full = PAGES.map((p) => `${p.id} ${p.short}`);
  // Narrow terminals keep every number and name only the page you are on.
  const compact = PAGES.map((p) => (p.id === active ? `${p.id} ${p.short}` : `${p.id}`));
  const room = (labels: string[]) => width - widthOf(labels) - BAR_PADDING - FACE_WIDTH - noteWidth;
  const labels = room(full) >= keyCost(keys[0]) + keyCost(keys.at(-1)) ? full : compact;
  const shown = fitKeys(keys, width - widthOf(labels), noteWidth);
  // Whatever else has to go, the last key (help) stays.
  while (shown.length > 1 && shown.reduce((sum, key) => sum + keyCost(key), 0) > room(labels))
    shown.splice(shown.length - 2, 1);
  return (
    <Box flexDirection="column" flexShrink={0} width={width}>
      <Divider width={width} />
      <Box
        width={width}
        height={1}
        justifyContent="space-between"
        {...(theme.c("surface") && { backgroundColor: theme.c("surface") })}
        paddingX={1}
      >
        <Box>
          {labels.map((label, i) => (
            <Box key={label} marginRight={PAGE_GAP}>
              <T
                role={PAGES[i]?.id === active ? "textStrong" : "muted"}
                bold={PAGES[i]?.id === active}
                {...(PAGES[i]?.id === active && { underline: true })}
              >
                {label}
              </T>
            </Box>
          ))}
        </Box>
        <Box flexShrink={0}>
          {shown.map((key) => (
            <KeyHint
              key={key.k}
              k={key.k}
              label={key.label}
              {...(key.tone && { tone: key.tone })}
            />
          ))}
          <OwllyFace state={face} />
          {note ? <T role="needsYou">{` ${note}`}</T> : null}
        </Box>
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
