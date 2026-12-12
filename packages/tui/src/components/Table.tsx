import { Box } from "ink";
import { memo, type ReactNode } from "react";
import { useTheme } from "../theme/theme.js";
import { clip } from "../format.js";
import { T, type Tone } from "./primitives.js";

export interface Column {
  /** Characters wide, or `flex` for the one column that takes what is left. */
  width: number | "flex";
  align?: "left" | "right";
  header?: string;
}

export interface CellSpec {
  text: string;
  role?: Tone;
  bold?: boolean;
}

export type Cell = string | CellSpec | ReactNode;

export interface RowProps {
  columns: readonly Column[];
  cells: readonly Cell[];
  selected?: boolean;
  /** Colours the whole row, e.g. amber for needs-you rows. */
  tone?: Tone;
  /** Space in front of the first column, where the selection edge goes. */
  gutter?: number;
}

/** Space after every fixed column; widths in the design tokens are the text, without it. */
const COLUMN_GAP = 1;

const isSpec = (cell: Cell): cell is CellSpec =>
  typeof cell === "object" && cell !== null && "text" in cell;

/** One table row: fixed-width columns, one flexible; the selected row gets a background and a blue left edge. */
export const Row = memo(function Row({ columns, cells, selected, tone, gutter = 1 }: RowProps) {
  const theme = useTheme();
  return (
    <Box
      flexShrink={0}
      {...(selected && theme.c("selection") && { backgroundColor: theme.c("selection") })}
    >
      <Box width={gutter}>
        {selected ? <T role="focus">{theme.symbol("selEdge")}</T> : <T> </T>}
      </Box>
      {columns.map((column, i) => {
        const cell = cells[i];
        const props =
          column.width === "flex"
            ? { flexGrow: 1, flexShrink: 1, flexBasis: 0 }
            : { width: column.width, flexShrink: 0 };
        const spec: CellSpec | undefined =
          typeof cell === "string" ? { text: cell } : isSpec(cell) ? cell : undefined;
        return (
          <Box
            key={i}
            {...props}
            justifyContent={column.align === "right" ? "flex-end" : "flex-start"}
            paddingRight={column.width === "flex" ? 0 : COLUMN_GAP}
          >
            {spec ? (
              <T
                role={spec.role ?? tone}
                {...(spec.bold || selected ? { bold: spec.bold ?? false } : {})}
                wrap="truncate-end"
              >
                {typeof column.width === "number"
                  ? clip(spec.text, column.width, theme.ascii)
                  : spec.text}
              </T>
            ) : (
              (cell as ReactNode)
            )}
          </Box>
        );
      })}
    </Box>
  );
});

export function HeaderRow({
  columns,
  gutter = 1,
}: {
  columns: readonly Column[];
  gutter?: number;
}) {
  return (
    <Row
      gutter={gutter}
      columns={columns}
      cells={columns.map((c) => ({ text: c.header ?? "", role: "muted" as const }))}
    />
  );
}
