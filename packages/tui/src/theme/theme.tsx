import { createContext, useContext, useMemo, type ReactNode } from "react";
import { TOKENS } from "./tokens.js";

export type ThemeName = "dark" | "light" | "contrast";
export type Role = keyof (typeof TOKENS.themes)["dark"];
export type StatusId = keyof typeof TOKENS.status;
export type SymbolId = keyof typeof TOKENS.symbols;

export interface ThemeOptions {
  name?: ThemeName;
  /** Use the ASCII fallback for every symbol, and `+-|` borders. */
  ascii?: boolean;
  /** False when NO_COLOR is set: colour off, symbols kept. */
  color?: boolean;
}

export interface Theme {
  name: ThemeName;
  ascii: boolean;
  color: boolean;
  /** A colour by job, or undefined when colour is off. */
  c(role: Role | "muted"): string | undefined;
  /** The glyph for a status, in the current mode. */
  status(id: StatusId): { glyph: string; role: Role };
  symbol(id: Exclude<SymbolId, "borders">): string;
  /** The glyph for how far a journal entry can be trusted. */
  journal(state: "verified" | "unverified" | "stale"): { glyph: string; role: Role };
  pipeline(cell: "done" | "now" | "todo" | "skipped"): { glyph: string; role: Role };
  /** The border style for Ink's `Box`. */
  border:
    | "round"
    | {
        topLeft: string;
        top: string;
        topRight: string;
        left: string;
        bottomLeft: string;
        bottom: string;
        bottomRight: string;
        right: string;
      };
}

const ASCII_BORDER = {
  topLeft: "+",
  top: "-",
  topRight: "+",
  left: "|",
  bottomLeft: "+",
  bottom: "-",
  bottomRight: "+",
  right: "|",
};

/** Roles the light and contrast themes list in full; dark is the reference. */
export function makeTheme(options: ThemeOptions = {}): Theme {
  const name = options.name ?? "dark";
  const ascii = options.ascii ?? false;
  const color = options.color ?? true;
  const colors = TOKENS.themes[name] as Record<string, string>;
  const pick = (glyphOrAscii: { glyph: string; ascii: string }) =>
    ascii ? glyphOrAscii.ascii : glyphOrAscii.glyph;
  return {
    name,
    ascii,
    color,
    c: (role) => (color ? colors[role] : undefined),
    status: (id) => ({ glyph: pick(TOKENS.status[id]), role: TOKENS.status[id].role as Role }),
    symbol: (id) => pick(TOKENS.symbols[id] as { glyph: string; ascii: string }),
    journal: (state) => ({
      glyph: pick(TOKENS.journal[state]),
      role: TOKENS.journal[state].role as Role,
    }),
    pipeline: (cell) => ({
      glyph: pick(TOKENS.pipeline[cell]),
      role: TOKENS.pipeline[cell].role as Role,
    }),
    border: ascii ? ASCII_BORDER : "round",
  };
}

const ThemeContext = createContext<Theme>(makeTheme());

export function ThemeProvider({ theme, children }: { theme: Theme; children: ReactNode }) {
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export const useTheme = (): Theme => useContext(ThemeContext);

export function useMemoTheme(options: ThemeOptions): Theme {
  const { name, ascii, color } = options;
  return useMemo(
    () =>
      makeTheme({
        ...(name && { name }),
        ...(ascii !== undefined && { ascii }),
        ...(color !== undefined && { color }),
      }),
    [name, ascii, color],
  );
}
