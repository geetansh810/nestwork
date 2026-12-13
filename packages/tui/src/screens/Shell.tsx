import { Box } from "ink";
import type { ReactNode } from "react";
import { Header, KeyBar, TabBar, type KeySpec } from "../components/Chrome.js";
import { owllyState, type OwllyState } from "../components/Owlly.js";
import { useLayout } from "../layout.js";
import type { ViewModel } from "../model/types.js";

const NEAR_CAP_MARGIN = 10;
/** Lines the header, tab bar and key bar take from every page. */
export const SHELL_ROWS = 4;

export const STANDARD_KEYS: readonly KeySpec[] = [
  { k: "↑↓", label: "move" },
  { k: "enter", label: "open" },
  { k: "a", label: "approve" },
  { k: "d", optional: true, label: "diff" },
  { k: "l", optional: true, label: "logs" },
  { k: "p", optional: true, label: "pause" },
  { k: "n", optional: true, label: "new task" },
  { k: "m", optional: true, label: "merge" },
  { k: ":", label: "commands" },
  { k: "?", label: "help" },
  { k: "q", label: "quit" },
];

export const NARROW_KEYS: readonly KeySpec[] = [
  { k: "enter", label: "open" },
  { k: "a", label: "approve" },
  { k: "1-6", label: "pages" },
  { k: ":", label: "cmds" },
  { k: "?", label: "help" },
  { k: "q", label: "quit" },
];

/** Owlly's face for the key bar, from what the dashboard shows. */
export function faceFor(vm: ViewModel): OwllyState {
  const { usage } = vm;
  return owllyState({
    needsYou: vm.counts.needsYou,
    nearCap: usage.percent !== null && usage.percent >= usage.pauseAt - NEAR_CAP_MARGIN,
    failing: vm.tasks.some((t) => t.state === "failed") || vm.problems.length > 0,
    running: vm.counts.running,
    night: vm.repo.mode === "night",
  });
}

export interface ShellProps {
  vm: ViewModel;
  page: number;
  keys?: readonly KeySpec[];
  /** Replaces the header's repo line, e.g. on the agent screen. */
  location?: { dir: string; branch: string };
  /** A short message at the right end of the key bar, e.g. "Approved." */
  note?: string;
  /** See Header: the page name and its note, for pages 2 to 6. */
  pageInfo?: { name: string; right: string };
  children: ReactNode;
}

/** The parts every page shares: header, tab bar and key bar stay put while the page changes. */
export function Shell({ vm, page, keys, location, note, pageInfo, children }: ShellProps) {
  const { height, breakpoint, width } = useLayout();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const bar = keys ?? (narrow ? NARROW_KEYS : STANDARD_KEYS);
  return (
    <Box flexDirection="column" width={width} height={height}>
      <Header
        repo={vm.repo}
        counts={vm.counts}
        {...(location && { location })}
        {...(pageInfo && { page: pageInfo })}
      />
      <TabBar active={page} />
      <Box flexDirection="column" flexGrow={1}>
        {children}
      </Box>
      <KeyBar keys={bar} face={faceFor(vm)} {...(note && { note })} />
    </Box>
  );
}
