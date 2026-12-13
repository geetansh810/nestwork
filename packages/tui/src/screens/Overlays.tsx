import { Box } from "ink";
import { KeyHint, T } from "../components/primitives.js";
import { Modal } from "../components/Modal.js";
import { TextField } from "../components/TextField.js";

export interface HelpEntry {
  k: string;
  label: string;
}

/** The `?` overlay: the keys that work on the screen underneath. */
export function Help({ screen, keys }: { screen: string; keys: readonly HelpEntry[] }) {
  return (
    <Modal title={`Keys · ${screen}`} share={0.5}>
      <Box flexDirection="column" marginTop={1}>
        {keys.map((entry) => (
          <Box key={entry.k}>
            <Box width={10}>
              <KeyHint k={entry.k} />
            </Box>
            <T>{entry.label}</T>
          </Box>
        ))}
      </Box>
      <Box marginTop={1}>
        <T role="muted">Press esc to close.</T>
      </Box>
    </Modal>
  );
}

/** Lines of a run's story shown at once. */
export const TRANSCRIPT_ROWS = (screenRows: number) => Math.max(5, screenRows - 8);

/** Replay and why?: a run told as text, scrolled with j and k. */
export function TranscriptView({
  title,
  lines,
  offset,
  rows,
}: {
  title: string;
  lines: readonly string[];
  offset: number;
  rows: number;
}) {
  const shown = TRANSCRIPT_ROWS(rows);
  return (
    <Modal title={title} share={0.9}>
      <Box flexDirection="column" height={shown} marginTop={1}>
        {lines.slice(offset, offset + shown).map((line, i) => (
          <T key={offset + i} wrap="truncate-end">
            {line || " "}
          </T>
        ))}
      </Box>
      <Box justifyContent="space-between">
        <Box>
          <KeyHint k="j k" label="scroll" />
          <KeyHint k="esc" label="close" />
        </Box>
        <T role="muted">{`${Math.min(lines.length, offset + shown)} of ${lines.length}`}</T>
      </Box>
    </Modal>
  );
}

export function NewTask({
  text,
  onChange,
  onSubmit,
}: {
  text: string;
  onChange(v: string): void;
  onSubmit(v: string): void;
}) {
  return (
    <Modal title="New task" share={0.6}>
      <Box marginTop={1} flexDirection="column">
        <TextField
          label="what should Nestwork do?"
          value={text}
          focused
          onChange={onChange}
          onSubmit={onSubmit}
          placeholder="e.g. add rate limiting to /login and write the tests"
        />
      </Box>
      <Box marginTop={1}>
        <KeyHint k="enter" label="queue it" />
        <KeyHint k="esc" label="cancel" />
      </Box>
    </Modal>
  );
}

export const OVERVIEW_HELP: HelpEntry[] = [
  { k: "↑↓", label: "move between tasks (j k work too)" },
  { k: "enter", label: "open the selected task's agent" },
  { k: "a", label: "review what is waiting for you" },
  { k: "r", label: "reject the selected task, with a note" },
  { k: "d", label: "open the diff" },
  { k: "l", label: "full work log" },
  { k: "p", label: "pause or resume the selected task" },
  { k: "n", label: "new task" },
  { k: ":", label: "command palette" },
  { k: "1-6", label: "pages" },
  { k: "q", label: "quit" },
];

export const START_HELP: HelpEntry[] = [
  { k: "enter", label: "send what you typed, or go back to the box" },
  { k: "esc", label: "clear the box; on an empty box, leave it" },
  { k: "1-3", label: "run a suggestion" },
  { k: "a", label: "review what is waiting for you" },
  { k: "d", label: "dashboard" },
  { k: "l", label: "full work log" },
  { k: ":", label: "command palette" },
  { k: "q", label: "quit" },
];

export const DETAIL_HELP: HelpEntry[] = [
  { k: "1-4", label: "output, diff, journal, usage" },
  { k: "j k", label: "scroll" },
  { k: "] [", label: "next or previous file" },
  { k: "tab", label: "next agent" },
  { k: "p", label: "pause or resume" },
  { k: "o", label: "open the file in $EDITOR" },
  { k: "esc", label: "back to the dashboard" },
];
