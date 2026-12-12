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
  { k: "↑↓", label: "move between agents (j k work too)" },
  { k: "enter", label: "open the selected agent" },
  { k: "a", label: "review what is waiting for you" },
  { k: "d", label: "open the diff" },
  { k: "l", label: "full work log" },
  { k: "p", label: "pause or resume the selected task" },
  { k: "n", label: "new task" },
  { k: ":", label: "command palette" },
  { k: "1-6", label: "pages" },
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
