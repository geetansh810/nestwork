import { Box } from "ink";
import type { ReactNode } from "react";
import { useLayout } from "../layout.js";
import { useTheme } from "../theme/theme.js";
import { T } from "./primitives.js";

export interface ModalProps {
  title: ReactNode;
  right?: ReactNode;
  tone?: "needsYou";
  /** Share of the terminal width, 0 to 1. */
  share?: number;
  top?: boolean;
  children: ReactNode;
}

const MIN_WIDTH = 50;
const MAX_WIDTH = 110;

/** Ink has no overlay, so the modal replaces the screen: the dashboard behind it is dimmed to nothing. */
export function Modal({ title, right, tone, share = 0.65, top, children }: ModalProps) {
  const { width, height, breakpoint } = useLayout();
  const theme = useTheme();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const boxWidth = narrow
    ? width - 2
    : Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(width * share)));
  const border = theme.c(tone === "needsYou" ? "needsYouBorder" : "modalBorder");
  const bg = theme.c("modal");
  return (
    <Box
      width={width}
      height={height}
      alignItems={top ? "flex-start" : "center"}
      justifyContent="center"
      paddingTop={top ? Math.floor(height / 6) : 0}
    >
      <Box
        flexDirection="column"
        width={boxWidth}
        borderStyle={theme.border}
        {...(border && { borderColor: border })}
        {...(bg && { backgroundColor: bg })}
        paddingX={2}
      >
        <Box justifyContent="space-between">
          <Box flexShrink={1} overflow="hidden">
            {typeof title === "string" ? (
              <T role="textStrong" bold>
                {title}
              </T>
            ) : (
              title
            )}
          </Box>
          {right ? (
            <Box flexShrink={0} marginLeft={2}>
              <T role="muted">{right}</T>
            </Box>
          ) : null}
        </Box>
        {children}
      </Box>
    </Box>
  );
}
