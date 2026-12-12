import { renderToString } from "ink";
import type { ReactElement } from "react";
import { LayoutProvider, makeLayout } from "./layout.js";
import { ThemeProvider, makeTheme, type ThemeOptions } from "./theme/theme.js";

export interface RenderSize {
  columns: number;
  rows: number;
}

/** A screen as plain text at a given size, for snapshots. Colour is off; the symbols carry the meaning. */
export function renderScreen(
  element: ReactElement,
  size: RenderSize,
  theme: ThemeOptions = {},
): string {
  const tree = (
    <ThemeProvider theme={makeTheme({ ...theme, color: false })}>
      <LayoutProvider layout={makeLayout(size.columns, size.rows)}>{element}</LayoutProvider>
    </ThemeProvider>
  );
  return renderToString(tree, { columns: size.columns });
}
