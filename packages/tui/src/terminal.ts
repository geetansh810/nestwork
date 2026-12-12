/** Alternate screen, so the dashboard leaves the developer's scrollback alone. */
const ENTER_ALT = "\u001B[?1049h\u001B[H";
const LEAVE_ALT = "\u001B[?1049l";

export const setTitle = (text: string): string => `\u001B]0;${text}\u0007`;

export function enterAltScreen(out: { write(s: string): unknown }, title: string): () => void {
  out.write(ENTER_ALT + setTitle(title));
  let left = false;
  return () => {
    if (left) return;
    left = true;
    out.write(LEAVE_ALT);
  };
}
