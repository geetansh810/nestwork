import { describe, expect, it } from "vitest";
import { inNightWindow, minutesUntilOpen, parseNightWindow } from "./night-window.js";

const at = (h: number, m = 0) => new Date(2026, 11, 13, h, m);

describe("night window", () => {
  const overnight = parseNightWindow("23:00-07:00");

  it("is open across midnight", () => {
    expect(inNightWindow(overnight, at(23, 0))).toBe(true);
    expect(inNightWindow(overnight, at(2, 30))).toBe(true);
    expect(inNightWindow(overnight, at(6, 59))).toBe(true);
  });

  it("is closed by day, and at the end minute", () => {
    expect(inNightWindow(overnight, at(7, 0))).toBe(false);
    expect(inNightWindow(overnight, at(12))).toBe(false);
    expect(inNightWindow(overnight, at(22, 59))).toBe(false);
  });

  it("handles a window inside one day", () => {
    const lunch = parseNightWindow("12:00-14:00");
    expect(inNightWindow(lunch, at(13))).toBe(true);
    expect(inNightWindow(lunch, at(14))).toBe(false);
  });

  it("counts the minutes until it opens", () => {
    expect(minutesUntilOpen(overnight, at(21, 30))).toBe(90);
    expect(minutesUntilOpen(overnight, at(23, 30))).toBe(0);
    expect(minutesUntilOpen(overnight, at(7, 0))).toBe(16 * 60);
  });

  it("rejects bad text", () => {
    expect(() => parseNightWindow("night")).toThrow(/Invalid/);
    expect(() => parseNightWindow("25:00-07:00")).toThrow(/Invalid/);
  });
});
