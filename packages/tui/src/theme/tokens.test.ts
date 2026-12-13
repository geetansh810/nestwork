import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOKENS } from "./tokens.js";

const design = JSON.parse(
  readFileSync(new URL("../../../../design/tokens.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !k.startsWith("$"))
        .map(([k, v]) => [k, strip(v)]),
    );
  }
  return value;
}

/** WCAG relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe("generated tokens", () => {
  it("match design/tokens.json (run gen:tokens after editing it)", () => {
    expect(JSON.parse(JSON.stringify(TOKENS))).toEqual(strip(design));
  });
});

describe("theme contrast", () => {
  const TEXT_ROLES = [
    "text",
    "textStrong",
    "muted",
    "brand",
    "needsYou",
    "ok",
    "paused",
    "failed",
    "focus",
  ] as const;
  for (const name of ["dark", "light", "contrast"] as const) {
    it(`${name}: every text role reads at 4.5:1 on the ground and the surface`, () => {
      const theme = TOKENS.themes[name] as Record<string, string>;
      for (const role of TEXT_ROLES) {
        expect(
          contrast(theme[role] as string, theme["ground"] as string),
          `${name}.${role} on ground`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(theme[role] as string, theme["surface"] as string),
          `${name}.${role} on surface`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it("light and contrast themes define every role the dark theme does", () => {
    const roles = Object.keys(TOKENS.themes.dark).sort();
    expect(Object.keys(TOKENS.themes.light).sort()).toEqual(roles);
    expect(Object.keys(TOKENS.themes.contrast).sort()).toEqual(roles);
  });
});
