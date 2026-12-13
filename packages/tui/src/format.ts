import { stripVTControlCharacters } from "node:util";
export const fmtTokens = (n: number): string =>
  n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

export const fmtMinutes = (m: number | null): string => (m === null ? "—" : `${m}m`);

/** Cuts text to `width` cells, with an ellipsis. */
export function clip(text: string, width: number, ascii = false): string {
  if (width <= 0) return "";
  if (text.length <= width) return text;
  const mark = ascii ? "." : "…";
  return `${text.slice(0, Math.max(0, width - 1))}${mark}`;
}

export const pad = (text: string, width: number): string =>
  text.padEnd(width).slice(0, Math.max(width, text.length));

/**
 * Text from an agent or a file, safe to lay out: a tab or an escape sequence takes more columns
 * in the terminal than it is measured as, which wraps the row and pushes the screen out of view.
 */
export const plain = (text: string): string =>
  stripVTControlCharacters(text)
    .replaceAll("\t", "  ")
    .replace(/[^\P{Cc}\n]/gu, "");

/** Breaks one line at spaces, or mid-word when a word is longer than the width. */
export function wrapLine(text: string, width: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (width > 0 && rest.length > width) {
    const space = rest.lastIndexOf(" ", width);
    out.push(rest.slice(0, space > 0 ? space : width));
    rest = rest.slice(space > 0 ? space + 1 : width);
  }
  out.push(rest);
  return out;
}
