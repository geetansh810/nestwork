import { Box } from "ink";
import type { ReactNode } from "react";
import { Header, NavBar, type KeySpec } from "../components/Chrome.js";
import { owllyState, type OwllyState } from "../components/Owlly.js";
import { useLayout } from "../layout.js";
import type { ViewModel } from "../model/types.js";

const NEAR_CAP_MARGIN = 10;

/** The keys worth showing; the rest are under `:` and `?`. */
export const OVERVIEW_KEYS: readonly KeySpec[] = [
  { k: "↑↓", label: "move", optional: true },
  { k: "enter", label: "open", optional: true },
  { k: "a", label: "approve", optional: true },
  { k: "n", label: "new", optional: true },
  { k: ":", label: "more", optional: true },
  { k: "?", label: "help" },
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
  /** A short message at the right end of the bottom bar, e.g. "Approved." */
  note?: string;
  /** See Header: the page name and its note, for pages 2 to 6. */
  pageInfo?: { name: string; right: string };
  children: ReactNode;
}

/** The parts every page shares: the header above and the one bar below stay put. */
export function Shell({ vm, page, keys, note, pageInfo, children }: ShellProps) {
  const { height, width } = useLayout();
  return (
    <Box flexDirection="column" width={width} height={height}>
      <Header repo={vm.repo} counts={vm.counts} {...(pageInfo && { page: pageInfo })} />
      <Box flexDirection="column" flexGrow={1} marginTop={1} overflow="hidden">
        {children}
      </Box>
      <NavBar
        active={page}
        keys={keys ?? OVERVIEW_KEYS}
        face={faceFor(vm)}
        {...(note && { note })}
      />
    </Box>
  );
}
