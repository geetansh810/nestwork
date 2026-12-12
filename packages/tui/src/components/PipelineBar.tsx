import { useTheme } from "../theme/theme.js";
import { Box } from "ink";
import { T } from "./primitives.js";

export const PIPELINE_CELLS = 17;

export type CellKind = "done" | "now" | "todo" | "skipped";

/** What each of the 17 cells shows for a task at `step`, given the steps its track skips. */
export function pipelineCells(step: number, skipped: readonly number[] = []): CellKind[] {
  return Array.from({ length: PIPELINE_CELLS }, (_, n): CellKind => {
    if (skipped.includes(n)) return "skipped";
    if (n === step) return "now";
    return n < step ? "done" : "todo";
  });
}

/** `█` done, `▓` now, `░` to do, `·` skipped. Always shown next to the step number and name. */
export function PipelineBar({ step, skipped }: { step: number; skipped?: readonly number[] }) {
  const theme = useTheme();
  const cells = pipelineCells(step, skipped);
  const runs: { kind: CellKind; text: string }[] = [];
  for (const kind of cells) {
    const glyph = theme.pipeline(kind).glyph;
    const last = runs.at(-1);
    if (last?.kind === kind) last.text += glyph;
    else runs.push({ kind, text: glyph });
  }
  return (
    <Box>
      {runs.map((run, i) => (
        <T key={i} role={theme.pipeline(run.kind).role}>
          {run.text}
        </T>
      ))}
    </Box>
  );
}
