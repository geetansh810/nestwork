import { Box, Text, type TextProps } from "ink";
import type { ReactNode } from "react";
import { useTheme, type Role } from "../theme/theme.js";

export type Tone = Role | "muted";

/** Text coloured by job (`needsYou`, `muted`…), never by a hard-coded value. */
type TProps = {
  role?: Tone | undefined;
  bg?: Tone | undefined;
  bold?: boolean | undefined;
  children?: ReactNode;
} & Omit<TextProps, "color" | "backgroundColor" | "bold">;

export function T({ role, bg, bold, children, ...rest }: TProps) {
  const theme = useTheme();
  const color = role ? theme.c(role) : undefined;
  const backgroundColor = bg ? theme.c(bg) : undefined;
  return (
    <Text
      {...rest}
      {...(bold !== undefined && { bold })}
      {...(color && { color })}
      {...(backgroundColor && { backgroundColor })}
    >
      {children}
    </Text>
  );
}

/** A key chip like `enter` or `a`, then its label. */
export function KeyHint({ k, label, tone }: { k: string; label?: string; tone?: Tone }) {
  return (
    <Box marginRight={1} flexShrink={0}>
      <T role={tone ?? "text"} bg="keyChip">{` ${k} `}</T>
      {label ? <T role="muted">{` ${label}`}</T> : null}
    </Box>
  );
}

export function Chip({ label, active }: { label: string; active?: boolean }) {
  return (
    <Box marginRight={1}>
      <T
        role={active ? "textStrong" : "muted"}
        bg={active ? "selection" : undefined}
        bold={active}
      >{` ${label} `}</T>
    </Box>
  );
}

export function StatusGlyph({
  state,
}: {
  state: "running" | "needsYou" | "paused" | "queued" | "done" | "failed";
}) {
  const { glyph, role } = useTheme().status(state);
  return <T role={role}>{glyph}</T>;
}

/** A horizontal rule the width of its parent. */
export function Divider({ width }: { width: number }) {
  const theme = useTheme();
  return <T role="divider">{(theme.ascii ? "-" : "─").repeat(Math.max(0, width))}</T>;
}
