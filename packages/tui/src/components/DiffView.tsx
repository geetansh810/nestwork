import { Box } from "ink";
import { memo } from "react";
import { useTheme } from "../theme/theme.js";
import type { DiffLineVm } from "../model/types.js";
import { T } from "./primitives.js";
import { plain } from "../format.js";

const NUMBER_WIDTH = 4;

const Line = memo(function Line({ line, width }: { line: DiffLineVm; width: number }) {
  const theme = useTheme();
  if (line.kind === "@") {
    return (
      <Box width={width}>
        <T role="muted" wrap="truncate-end">{`${" ".repeat(NUMBER_WIDTH)}  ${plain(line.text)}`}</T>
      </Box>
    );
  }
  const number = String(line.newNo ?? line.oldNo ?? "").padStart(NUMBER_WIDTH);
  const gutter = line.kind === "+" ? "+" : line.kind === "-" ? "−" : " ";
  const bg = line.kind === "+" ? "diffAdd" : line.kind === "-" ? "diffDel" : undefined;
  const role = line.kind === "+" ? "ok" : line.kind === "-" ? "failed" : "text";
  return (
    <Box width={width} {...(bg && theme.c(bg) && { backgroundColor: theme.c(bg) })}>
      <T role="muted">{`${number} `}</T>
      <T role={role}>{`${theme.ascii && gutter === "−" ? "-" : gutter} `}</T>
      <T role={role} wrap="truncate-end">
        {plain(line.text)}
      </T>
    </Box>
  );
});

/** Numbered diff lines with `+`/`−` gutters and add/delete backgrounds. Only the visible window is drawn. */
export function DiffView({
  lines,
  height,
  scroll,
  width,
}: {
  lines: readonly DiffLineVm[];
  height: number;
  scroll: number;
  width: number;
}) {
  const start = Math.max(0, Math.min(scroll, Math.max(0, lines.length - height)));
  return (
    <Box flexDirection="column" height={height} width={width} overflow="hidden">
      {lines.slice(start, start + height).map((line, i) => (
        <Line key={start + i} line={line} width={width} />
      ))}
    </Box>
  );
}
