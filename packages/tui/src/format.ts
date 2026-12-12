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
