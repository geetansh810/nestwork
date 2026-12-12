import { Box } from "ink";
import TextInput from "ink-text-input";
import { useTheme } from "../theme/theme.js";
import { T } from "./primitives.js";

export interface TextFieldProps {
  label?: string;
  value: string;
  placeholder?: string;
  focused: boolean;
  onChange(value: string): void;
  onSubmit?(value: string): void;
  width?: number;
  /** The caller edits the text itself and only wants it drawn, with a cursor and the focus border. */
  manual?: boolean;
}

/** A labelled, bordered input. While focused it takes every key until Enter or Esc. */
export function TextField({
  label,
  value,
  placeholder,
  focused,
  onChange,
  onSubmit,
  width,
  manual,
}: TextFieldProps) {
  const theme = useTheme();
  const border = theme.c(focused ? "focus" : "border");
  return (
    <Box flexDirection="column" {...(width !== undefined && { width })}>
      {label ? <T role="muted">{label}</T> : null}
      <Box borderStyle={theme.border} {...(border && { borderColor: border })} paddingX={1}>
        {manual ? (
          <Box>
            {value ? <T>{value}</T> : <T role="muted">{placeholder ?? ""}</T>}
            {focused ? <T role="focus">{theme.ascii ? "_" : "▍"}</T> : null}
          </Box>
        ) : focused ? (
          <TextInput
            value={value}
            onChange={onChange}
            {...(onSubmit && { onSubmit })}
            {...(placeholder && { placeholder })}
          />
        ) : (
          <T {...(!value && { role: "muted" as const })}>{value || placeholder || " "}</T>
        )}
      </Box>
    </Box>
  );
}
