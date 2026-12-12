import { Box } from "ink";
import fuzzysort from "fuzzysort";
import { Modal } from "../components/Modal.js";
import { T, KeyHint } from "../components/primitives.js";
import { TextField } from "../components/TextField.js";
import type { ViewModel } from "../model/types.js";
import { PAGES } from "../components/Chrome.js";
import { useLayout } from "../layout.js";

export type Command =
  | { type: "approve"; task: number }
  | { type: "rejectOpen"; task: number }
  | { type: "pause"; task: number }
  | { type: "resume"; task: number }
  | { type: "undo"; task: number }
  | { type: "open"; agent: string }
  | { type: "mode"; mode: "step" | "gated" | "night" }
  | { type: "page"; page: number }
  | { type: "newTask" }
  | { type: "help" }
  | { type: "quit" };

export interface PaletteItem {
  id: string;
  group: "actions" | "recent" | "go to";
  label: string;
  hint?: string;
  command: Command;
}

export const GROUP_ORDER: PaletteItem["group"][] = ["actions", "recent", "go to"];
const GROUP_CAPS: Record<PaletteItem["group"], number> = { actions: 5, recent: 3, "go to": 6 };
const HEADER_ROWS = 3;
const CHROME_ROWS = 12;

/** Every command the dashboard can run, so each CLI action is reachable from the keyboard. */
export function buildPaletteItems(vm: ViewModel, recent: readonly string[] = []): PaletteItem[] {
  const items: PaletteItem[] = [];
  for (const [i, a] of vm.approvals.entries()) {
    items.push({
      id: `approve-${a.task}`,
      group: "actions",
      label: `approve ${a.kind} ${a.slug}`,
      hint: `step ${a.step}${vm.approvals.length > 1 ? ` · ${i + 1} of ${vm.approvals.length}` : ""}`,
      command: { type: "approve", task: a.task },
    });
    items.push({
      id: `reject-${a.task}`,
      group: "actions",
      label: `reject ${a.kind} ${a.slug}`,
      hint: "with feedback",
      command: { type: "rejectOpen", task: a.task },
    });
  }
  for (const t of vm.tasks) {
    if (t.state === "running" || t.state === "queued")
      items.push({
        id: `pause-${t.id}`,
        group: "actions",
        label: `pause ${t.slug}`,
        command: { type: "pause", task: t.id },
      });
    if (t.state === "paused")
      items.push({
        id: `resume-${t.id}`,
        group: "actions",
        label: `resume ${t.slug}`,
        command: { type: "resume", task: t.id },
      });
    if (t.state !== "queued")
      items.push({
        id: `undo-${t.id}`,
        group: "actions",
        label: `undo ${t.slug}`,
        hint: "back one checkpoint",
        command: { type: "undo", task: t.id },
      });
  }
  for (const a of vm.agents)
    items.push({
      id: `open-${a.name}`,
      group: "actions",
      label: `open ${a.name}`,
      hint: a.text,
      command: { type: "open", agent: a.name },
    });
  for (const mode of ["step", "gated", "night"] as const) {
    items.push({
      id: `mode-${mode}`,
      group: "actions",
      label: `mode ${mode}`,
      ...(vm.repo.mode === mode && { hint: "current" }),
      command: { type: "mode", mode },
    });
  }
  items.push({
    id: "new",
    group: "actions",
    label: "new task",
    hint: "n",
    command: { type: "newTask" },
  });
  items.push({ id: "help", group: "actions", label: "help", hint: "?", command: { type: "help" } });
  items.push({ id: "quit", group: "actions", label: "quit", hint: "q", command: { type: "quit" } });

  // The log page shows how many entries match; the others just their number.
  for (const page of PAGES) {
    const hint = page.id === 2 ? String(vm.workLogTotals.matching) : String(page.id);
    items.push({
      id: `page-${page.id}`,
      group: "go to",
      label: page.name,
      hint,
      command: { type: "page", page: page.id },
    });
  }
  const byId = new Map(items.map((i) => [i.id, i]));
  const recents = recent.flatMap((id) =>
    byId.has(id) ? [{ ...(byId.get(id) as PaletteItem), group: "recent" as const }] : [],
  );
  return [
    ...items.filter((i) => i.group === "actions"),
    ...recents,
    ...items.filter((i) => i.group === "go to"),
  ];
}

export interface Match {
  item: PaletteItem;
  /** Character positions in the label that matched the query. */
  indexes: ReadonlySet<number>;
}

/** Items that match `query`, best first; with no query, everything in its group order. */
export function matchItems(items: readonly PaletteItem[], query: string): Match[] {
  const text = query.trim();
  if (!text) return items.map((item) => ({ item, indexes: new Set<number>() }));
  return fuzzysort
    .go(text, items as PaletteItem[], { key: "label", limit: 50 })
    .map((result) => ({ item: result.obj, indexes: new Set(result.indexes) }));
}

function Highlighted({ text, indexes }: { text: string; indexes: ReadonlySet<number> }) {
  return (
    <>
      {[...text].map((ch, i) => (
        <T key={i} {...(indexes.has(i) && { role: "textStrong" as const, bold: true })}>
          {ch}
        </T>
      ))}
    </>
  );
}

export interface PaletteProps {
  items: readonly PaletteItem[];
  query: string;
  selected: number;
  onQuery(value: string): void;
  onSubmit?(): void;
}

/** Screen 4: type to find a command; groups are actions, recent and go to. */
export function Palette({ items, query, selected, onQuery, onSubmit }: PaletteProps) {
  const { height } = useLayout();
  const room = Math.max(4, height - CHROME_ROWS);
  // With no query, each group is capped so all three show; typing lists every match.
  const all = matchItems(items, query);
  const counts: Record<string, number> = {};
  const matches = query.trim()
    ? all
    : all.filter(
        (m) => (counts[m.item.group] = (counts[m.item.group] ?? 0) + 1) <= GROUP_CAPS[m.item.group],
      );
  const rowsFor = (from: number, to: number) => {
    let rows = 0;
    let last: string | undefined;
    for (const m of matches.slice(from, to)) {
      if (m.item.group !== last) rows += last === undefined ? 1 : 2;
      last = m.item.group;
      rows++;
    }
    return rows;
  };
  let start = 0;
  while (start < selected && rowsFor(start, selected + 1) > room - HEADER_ROWS + 3) start++;
  let end = start;
  while (end < matches.length && rowsFor(start, end + 1) <= room - HEADER_ROWS + 3) end++;
  const visible = matches.slice(start, Math.max(end, start + 1));
  let lastGroup: string | undefined;
  return (
    <Modal title="" top share={0.6}>
      <TextField
        value={query}
        focused
        onChange={onQuery}
        placeholder="type a command"
        {...(onSubmit && { onSubmit })}
      />
      <Box flexDirection="column" marginTop={1}>
        {visible.length === 0 ? <T role="muted">Nothing matches.</T> : null}
        {visible.map((m, i) => {
          const header = m.item.group !== lastGroup ? m.item.group : undefined;
          lastGroup = m.item.group;
          const isSelected = start + i === selected;
          return (
            <Box key={`${m.item.group}-${m.item.id}`} flexDirection="column">
              {header ? (
                <Box marginTop={i === 0 ? 0 : 1}>
                  <T role="muted" bold>
                    {header}
                  </T>
                </Box>
              ) : null}
              <Box
                justifyContent="space-between"
                {...(isSelected && { backgroundColor: undefined })}
              >
                <Box>
                  <T role="focus">{isSelected ? "▎" : " "}</T>
                  <Highlighted text={m.item.label} indexes={m.indexes} />
                </Box>
                {m.item.hint ? <T role="muted">{m.item.hint}</T> : null}
              </Box>
            </Box>
          );
        })}
      </Box>
      <Box marginTop={1}>
        <KeyHint k="↑↓" label="select" />
        <KeyHint k="enter" label="run" />
        <KeyHint k="tab" label="fill" />
        <KeyHint k="esc" label="close" />
      </Box>
    </Modal>
  );
}
