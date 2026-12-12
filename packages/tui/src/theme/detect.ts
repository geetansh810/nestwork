import type { ThemeName } from "./theme.js";

export interface DetectInput {
  env: Record<string, string | undefined>;
  argv?: string[];
}

/** ASCII for SSH without UTF-8, CI, `--ascii`, or a LANG that is not UTF-8. */
export function detectAscii({ env, argv = [] }: DetectInput): boolean {
  if (argv.includes("--ascii")) return true;
  if (env["CI"]) return true;
  if (env["TERM"] === "linux" || env["TERM"] === "dumb") return true;
  const locale = env["LC_ALL"] || env["LC_CTYPE"] || env["LANG"];
  return locale !== undefined && locale !== "" && !/utf-?8/i.test(locale);
}

export const detectColor = ({ env }: DetectInput): boolean => !env["NO_COLOR"];

/** `auto` follows the terminal background when it says so through COLORFGBG ("15;0"), else dark. */
export function resolveTheme(setting: ThemeName | "auto", { env }: DetectInput): ThemeName {
  if (setting !== "auto") return setting;
  const background = Number(env["COLORFGBG"]?.split(";").at(-1));
  return Number.isFinite(background) && (background === 7 || background === 15) ? "light" : "dark";
}

export function detectReducedMotion({ env, argv = [] }: DetectInput, configured: boolean): boolean {
  return (
    configured || argv.includes("--no-mascot") || Boolean(env["CI"]) || detectAscii({ env, argv })
  );
}
