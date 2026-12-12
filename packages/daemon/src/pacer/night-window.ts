const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

export interface NightWindow {
  startMinute: number;
  endMinute: number;
}

/** `23:00-07:00` to minutes since midnight. */
export function parseNightWindow(text: string): NightWindow {
  const match = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(text);
  if (!match) throw new Error(`Invalid night-shift window "${text}", expected like 23:00-07:00`);
  const [h1, m1, h2, m2] = match.slice(1).map(Number) as [number, number, number, number];
  const startMinute = h1 * MINUTES_PER_HOUR + m1;
  const endMinute = h2 * MINUTES_PER_HOUR + m2;
  if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59)
    throw new Error(`Invalid night-shift window "${text}"`);
  return { startMinute, endMinute };
}

/** Local time, because "night" is the developer's night. A window like 23:00-07:00 spans midnight. */
export function inNightWindow(window: NightWindow, now: Date): boolean {
  const minute = now.getHours() * MINUTES_PER_HOUR + now.getMinutes();
  const { startMinute, endMinute } = window;
  if (startMinute === endMinute) return false;
  return startMinute < endMinute
    ? minute >= startMinute && minute < endMinute
    : minute >= startMinute || minute < endMinute;
}

/** Minutes until the window next opens; 0 when it is open now. */
export function minutesUntilOpen(window: NightWindow, now: Date): number {
  if (inNightWindow(window, now)) return 0;
  const minute = now.getHours() * MINUTES_PER_HOUR + now.getMinutes();
  return (window.startMinute - minute + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}
