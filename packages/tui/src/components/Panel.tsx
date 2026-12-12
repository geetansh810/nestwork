import { Box } from "ink";
import type { ReactNode } from "react";
import { useTheme } from "../theme/theme.js";
import { T } from "./primitives.js";

export interface PanelProps {
  title: string;
  count?: number | string;
  /** `needsYou` makes the border amber: the one loud colour. */
  tone?: "needsYou";
  width?: number | `${number}%`;
  height?: number;
  flexGrow?: number;
  /** Something at the right end of the title row, e.g. a legend. */
  right?: ReactNode;
  focused?: boolean;
  children?: ReactNode;
}

export function Panel({
  title,
  count,
  tone,
  width,
  height,
  flexGrow,
  right,
  focused,
  children,
}: PanelProps) {
  const theme = useTheme();
  const borderColor = theme.c(
    tone === "needsYou" ? "needsYouBorder" : focused ? "focus" : "border",
  );
  return (
    <Box
      flexDirection="column"
      flexShrink={0}
      borderStyle={theme.border}
      {...(borderColor && { borderColor })}
      paddingX={1}
      {...(width !== undefined && { width })}
      {...(height !== undefined && { height })}
      {...(flexGrow !== undefined && { flexGrow })}
    >
      {title ? (
        <Box justifyContent="space-between">
          <Box>
            <T role={focused ? "textStrong" : "muted"} bold>
              {title.toUpperCase()}
            </T>
            {count !== undefined ? <T role="text">{` ${count}`}</T> : null}
          </Box>
          {right}
        </Box>
      ) : null}
      {children}
    </Box>
  );
}
