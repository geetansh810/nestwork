import { createContext, useContext, type ReactNode } from "react";
import { TOKENS } from "./theme/tokens.js";

export type Breakpoint = "minimal" | "narrow" | "standard" | "wide";

export interface Layout {
  width: number;
  height: number;
  breakpoint: Breakpoint;
}

const { narrow, standard, wide } = TOKENS.layout.breakpoints;

export function breakpointFor(width: number): Breakpoint {
  if (width >= wide) return "wide";
  if (width >= standard) return "standard";
  if (width >= narrow) return "narrow";
  return "minimal";
}

export const makeLayout = (width: number, height: number): Layout => ({
  width,
  height,
  breakpoint: breakpointFor(width),
});

const LayoutContext = createContext<Layout>(makeLayout(120, 36));

export function LayoutProvider({ layout, children }: { layout: Layout; children: ReactNode }) {
  return <LayoutContext.Provider value={layout}>{children}</LayoutContext.Provider>;
}

export const useLayout = (): Layout => useContext(LayoutContext);
