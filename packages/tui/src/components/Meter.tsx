import { Box } from "ink";
import type { ReactElement } from "react";
import { useTheme } from "../theme/theme.js";
import { T, type Tone } from "./primitives.js";

export interface MeterProps {
  label: string;
  /** What to write at the right: `61%`, `9.8G`. */
  valueText: string;
  /** 0 to 100. */
  percent: number;
  /** Where the cap marker goes, 0 to 100. */
  capPercent?: number;
  /** Text after the value, e.g. `/ cap 75` or `· pacing on`. */
  suffix?: string;
  tone: Tone;
  width: number;
  /** One line: `cpu ██████░░░░ 61%`. */
  compact?: boolean;
}

/** `█` filled, `░` empty, and the cap as `│`. */
export function barCells(
  width: number,
  percent: number,
  capPercent?: number,
): { filled: number; cap: number | undefined } {
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  const filled = Math.round((clamp(percent) / 100) * width);
  const cap =
    capPercent === undefined
      ? undefined
      : Math.min(width - 1, Math.round((clamp(capPercent) / 100) * width));
  return { filled, cap };
}

export function Bar({
  width,
  percent,
  capPercent,
  tone,
}: {
  width: number;
  percent: number;
  capPercent?: number;
  tone: Tone;
}) {
  const theme = useTheme();
  const { filled, cap } = barCells(width, percent, capPercent);
  const fill = theme.symbol("meterFill");
  const rest = theme.symbol("meterRest");
  const mark = theme.symbol("capMark");
  const segment = (from: number, to: number) => {
    const out: ReactElement[] = [];
    let run = "";
    let runTone: "fill" | "rest" | undefined;
    for (let i = from; i < to; i++) {
      const kind = i < filled ? "fill" : "rest";
      if (kind !== runTone && run) {
        out.push(
          <T key={i} role={runTone === "fill" ? tone : "muted"}>
            {run}
          </T>,
        );
        run = "";
      }
      runTone = kind;
      run += kind === "fill" ? fill : rest;
    }
    if (run)
      out.push(
        <T key="end" role={runTone === "fill" ? tone : "muted"}>
          {run}
        </T>,
      );
    return out;
  };
  if (cap === undefined) return <Box>{segment(0, width)}</Box>;
  return (
    <Box>
      {segment(0, cap)}
      <T role="textStrong">{mark}</T>
      {segment(cap + 1, width)}
    </Box>
  );
}

export function Meter({
  label,
  valueText,
  percent,
  capPercent,
  suffix,
  tone,
  width,
  compact,
}: MeterProps) {
  if (compact) {
    const bar = Math.max(4, Math.min(10, width - label.length - valueText.length - 3));
    return (
      <Box width={width}>
        <T role="muted">{`${label} `}</T>
        <Bar width={bar} percent={percent} tone={tone} />
        <T>{` ${valueText}`}</T>
      </Box>
    );
  }
  return (
    <Box width={width} flexDirection="column">
      <Box justifyContent="space-between">
        <T role="muted">{label}</T>
        <Box>
          <T role="textStrong">{valueText}</T>
          {suffix ? <T role="muted">{` ${suffix}`}</T> : null}
        </Box>
      </Box>
      <Bar
        width={width}
        percent={percent}
        {...(capPercent !== undefined && { capPercent })}
        tone={tone}
      />
    </Box>
  );
}
