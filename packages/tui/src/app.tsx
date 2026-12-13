import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { Box, useApp, useInput, useWindowSize, type Key } from "ink";
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { KeyBar } from "./components/Chrome.js";
import { T } from "./components/primitives.js";
import { LayoutProvider, makeLayout, useLayout } from "./layout.js";
import { noActions, type Actions } from "./model/actions.js";
import { useDashboard, type DashboardStore } from "./model/store.js";
import type { ViewModel } from "./model/types.js";
import type { Command } from "./model/command.js";
import { CHAT_REPLY, describeReply, looksLikeChat } from "./model/start.js";
import { ApprovalModal } from "./screens/ApprovalModal.js";
import { orderedTasks } from "./screens/plan.js";
import { DETAIL_KEYS, Detail, outputScrollMax } from "./screens/Detail.js";
import {
  DETAIL_HELP,
  Help,
  NewTask,
  OVERVIEW_HELP,
  START_HELP,
  TRANSCRIPT_ROWS,
  TranscriptView,
} from "./screens/Overlays.js";
import { Overview } from "./screens/Overview.js";
import { Palette, buildPaletteItems, matchItems } from "./screens/Palette.js";
import { Shell, faceFor } from "./screens/Shell.js";
import { Cost, initialCost, type CostState } from "./screens/Cost.js";
import { MODULES, MODULES_WIDE_COLUMNS, Modules, modulesOn } from "./screens/Modules.js";
import type { JournalEntry, ModulesReport } from "@nestwork/core";
import {
  JOURNAL_KIND_FILTERS,
  JOURNAL_STATUS_FILTERS,
  Journal,
  filterEntries,
  initialJournal,
  statusOf,
  type JournalState,
} from "./screens/Journal.js";
import { Settings, initialSettings, valueOf, type SettingsState } from "./screens/Settings.js";
import { editableSettings, getPath, DEFAULTS, nudge, parseEdit } from "./screens/settings-defs.js";
import { KIND_PRESETS, WorkLog, initialLog, type LogState } from "./screens/WorkLog.js";
import type { CostVm, LogPage } from "./model/types.js";
import { StartPage } from "./screens/StartPage.js";
import { ThemeProvider, makeTheme, type ThemeOptions } from "./theme/theme.js";
import { initialUi, uiReducer, type Modal } from "./ui-state.js";

export { initialUi, uiReducer, MAX_PAGE, type UiAction, type UiState } from "./ui-state.js";

const TOAST_MS = 3000;
const LOG_LIMIT = 200;
const PAGE_NAMES = ["start", "overview", "work log", "modules", "journal", "cost", "settings"];

export interface AppProps {
  store: DashboardStore;
  actions?: Actions | undefined;
  theme?: ThemeOptions;
  reducedMotion?: boolean;
  /** Fixed size for tests; otherwise the terminal's. */
  size?: { columns: number; rows: number };
  initialPage?: number;
}

function Placeholder({ title }: { title: string }) {
  return (
    <Box marginTop={1}>
      <T role="muted">{`${title} arrives in a later step.`}</T>
    </Box>
  );
}

interface PageData {
  log: LogPage;
  logState: LogState;
  cost: CostVm;
  costState: CostState;
  settings: SettingsState;
  modules: ModulesReport | undefined;
  journal: { entries: JournalEntry[]; state: JournalState };
  card: { selected: number; details: boolean };
}

const PAGE_INFO: Record<number, (vm: ViewModel, d: PageData) => { name: string; right: string }> = {
  2: (vm) => ({
    name: "work log",
    right: `${vm.workLogTotals.eventsToday.toLocaleString("en-US")} events today · ${vm.workLogTotals.tasks} tasks · ${vm.workLogTotals.agents} agents`,
  }),
  3: (vm, d) => ({
    name: "modules",
    right: `${modulesOn((path) => d.settings.local[path] ?? getPath(vm.config, path), d.modules)} of ${MODULES.length} on · config .nestwork/config.yaml`,
  }),
  4: (_vm, d) => {
    const count = (status: string) =>
      d.journal.entries.filter((e) => statusOf(e) === status).length;
    return {
      name: "journal",
      right: `${d.journal.entries.length} entries · ${count("verified")} verified · ${count("unverified")} unverified · ${count("stale")} stale`,
    };
  },
  5: (_vm, d) => ({
    name: "cost",
    right: `${d.costState.days === 1 ? "today" : "this week"} · tokens only on a Claude plan; money shown with an API key`,
  }),
  6: () => ({ name: "settings", right: "saved to .nestwork/config.yaml · shared with the team" }),
};

const k = (key: string, label: string, optional = false) => ({
  k: key,
  label,
  ...(optional && { optional }),
});
const PAGE_KEYS: Record<number, readonly { k: string; label: string; optional?: boolean }[]> = {
  2: [
    k("/", "find", true),
    k("a", "agent filter", true),
    k("k", "kind filter", true),
    k("e", "export", true),
    k("?", "help"),
  ],
  3: [
    k("↑↓ ←→", "move", true),
    k("space", "on / off", true),
    k("enter", "module details", true),
    k("?", "help"),
  ],
  4: [
    k("j k", "move", true),
    k("t", "kind", true),
    k("s", "status", true),
    k("v", "verify", true),
    k("x", "remove", true),
    k("e", "export", true),
    k("/", "find", true),
    k("?", "help"),
  ],
  5: [
    k("t", "today / week", true),
    k("g", "group by task, agent, model", true),
    k("e", "export csv", true),
    k("?", "help"),
  ],
  6: [
    k("↑↓ tab", "move", true),
    k("←→", "change", true),
    k("enter", "edit", true),
    k("r", "reset to default", true),
    k("?", "help"),
  ],
};

function PageBody({
  page,
  vm,
  selected,
  data,
}: {
  page: number;
  vm: ViewModel;
  selected: number;
  data: PageData;
}) {
  if (vm.daemon === "off") {
    return (
      <Box marginTop={1} flexDirection="column">
        <T role="needsYou">Daemon is off. Run `owl up`.</T>
        <T role="muted">The dashboard connects on its own when it starts.</T>
      </Box>
    );
  }
  if (page === 1) return <Overview vm={vm} selected={selected} />;
  if (page === 2)
    return (
      <WorkLog
        rows={data.log.rows}
        total={data.log.total}
        state={data.logState}
        kinds={KIND_PRESETS[data.logState.kindPreset] ?? []}
      />
    );
  if (page === 3)
    return (
      <Modules
        config={vm.config}
        local={data.settings.local}
        report={data.modules}
        selected={data.card.selected}
        details={data.card.details}
        eventsToday={vm.workLogTotals.eventsToday}
      />
    );
  if (page === 4)
    return <Journal entries={data.journal.entries} state={data.journal.state} now={Date.now()} />;
  if (page === 5) return <Cost vm={vm} cost={data.cost} state={data.costState} />;
  if (page === 6) return <Settings config={vm.config} state={data.settings} />;
  return <Placeholder title={PAGE_NAMES[page] ?? "page"} />;
}

function readFile(path: string | undefined): string | undefined {
  if (!path || !existsSync(path)) return undefined;
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** The task under the highlight on the overview. */
function selectedOf(vm: ViewModel, selected: number) {
  const tasks = orderedTasks(vm);
  return tasks[Math.max(0, Math.min(selected, tasks.length - 1))];
}

/** The dashboard: pages, modals and keys. Screens only draw; this holds what the person is looking at and runs what they ask. */
export function App({
  store,
  actions = noActions,
  theme,
  size,
  initialPage = 1,
  reducedMotion = false,
}: AppProps) {
  const { exit, suspendTerminal } = useApp();
  const window = useWindowSize();
  const columns = size?.columns ?? window.columns;
  const rows = size?.rows ?? window.rows;
  const [ui, dispatch] = useReducer(uiReducer, initialPage, initialUi);
  const vm = useDashboard(store);
  const [typed, setTyped] = useState("");
  /** Whether the start page's box has the keyboard; its shortcuts work only when it does not. */
  const [inBox, setInBox] = useState(true);
  const [thinking, setThinking] = useState(false);
  const [sent, setSent] = useState<{ request: string; reply: string } | undefined>();
  const themeValue = useMemo(() => makeTheme(theme), [theme]);
  const [logState, setLogState] = useState<LogState>(initialLog());
  const [logPage, setLogPage] = useState<LogPage>({ rows: [], total: 0 });
  const [costState, setCostState] = useState<CostState>(initialCost());
  const [cost, setCost] = useState<CostVm>({
    tasks: [],
    models: [],
    agents: [],
    totals: { tokens: 0, tasks: 0, merged: 0 },
  });
  const [settings, setSettings] = useState<SettingsState>(initialSettings());
  const [modules, setModules] = useState<ModulesReport | undefined>();
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [notes, setNotes] = useState<JournalState>(initialJournal());
  const [journalVersion, setJournalVersion] = useState(0);
  const [card, setCard] = useState({ selected: 0, details: false });

  // The work log reloads when a filter changes, and while following, whenever the dashboard data does.
  const logKinds = KIND_PRESETS[logState.kindPreset] ?? [];
  const followKey = logState.follow ? vm : null;
  useEffect(() => {
    if (ui.page !== 2) return;
    void actions
      .loadLog({
        text: logState.find,
        kinds: logKinds,
        ...(logState.agent !== "all" && { agent: logState.agent }),
        limit: LOG_LIMIT,
      })
      .then(setLogPage, () => undefined);
  }, [ui.page, actions, logState.find, logState.agent, logState.kindPreset, followKey]);
  useEffect(() => {
    if (ui.page !== 5) return;
    void actions.loadCost(costState.days).then(setCost, () => undefined);
  }, [ui.page, actions, costState.days]);
  useEffect(() => {
    if (ui.page !== 4) return;
    void actions.loadJournal().then(setEntries, () => undefined);
  }, [ui.page, actions, journalVersion, vm.workLogTotals.eventsToday]);
  useEffect(() => {
    if (ui.page !== 3) return;
    void actions.loadModules().then(setModules, () => undefined);
  }, [ui.page, actions, vm.workLogTotals.eventsToday, vm.config]);

  const say = useCallback((text: string) => {
    dispatch({ type: "toast", text });
    setTimeout(() => dispatch({ type: "toast", text: null }), TOAST_MS).unref();
  }, []);

  // Tell the live source which agent's diff and output to fetch.
  const watched = ui.detail?.agent ?? null;
  useEffect(() => {
    actions.watchAgent(watched);
  }, [actions, watched]);

  const attempt = useCallback(
    (work: Promise<unknown>, done?: string) => {
      work.then(
        () => done && say(done),
        (error: unknown) => say(error instanceof Error ? error.message : String(error)),
      );
    },
    [say],
  );

  const taskOfAgent = (name: string) => vm.agents.find((a) => a.name === name)?.task;

  /** The modal for what is left to review once `done` is dealt with, or none. The view may not have caught up yet, so it is matched by task. */
  const nextApproval = useCallback(
    (done: number): Modal | null => {
      const index = vm.approvals.findIndex((a) => a.task !== done);
      return index < 0
        ? null
        : { kind: "approval", index, typing: false, feedback: "", full: false };
    },
    [vm.approvals],
  );

  const run = useCallback(
    (command: Command) => {
      switch (command.type) {
        case "approve": {
          attempt(actions.approve(command.task), "Approved.");
          dispatch({ type: "modal", modal: nextApproval(command.task) });
          break;
        }
        case "rejectOpen": {
          const index = Math.max(
            0,
            vm.approvals.findIndex((a) => a.task === command.task),
          );
          dispatch({
            type: "modal",
            modal: { kind: "approval", index, typing: true, feedback: "", full: false },
          });
          break;
        }
        case "retry":
          attempt(actions.enqueue(command.title), "Queued again.");
          break;
        case "pause":
          attempt(actions.pause(command.task), "Paused.");
          break;
        case "resume":
          attempt(actions.resume(command.task), "Resumed.");
          break;
        case "undo":
          attempt(actions.undo(command.task), "Undone one checkpoint.");
          break;
        case "open":
          dispatch({ type: "openDetail", agent: command.agent });
          break;
        case "mode":
          attempt(actions.setMode(command.mode), `Mode is ${command.mode}.`);
          break;
        case "page":
          dispatch({ type: "page", page: command.page });
          break;
        case "newTask":
          dispatch({ type: "modal", modal: { kind: "newTask", text: "" } });
          break;
        case "help":
          dispatch({ type: "modal", modal: { kind: "help" } });
          break;
        case "quit":
          exit();
          break;
      }
    },
    [actions, attempt, exit, nextApproval, vm.approvals],
  );

  /** Sends a request to the architect: queues it, then shows Owlly's reply. */
  const send = useCallback(
    async (request: string) => {
      const text = request.trim();
      if (!text) return;
      setTyped("");
      if (looksLikeChat(text)) {
        setSent({ request: text, reply: CHAT_REPLY });
        return;
      }
      setThinking(true);
      try {
        const reply = await actions.enqueue(text);
        setSent({ request: text, reply: reply ? describeReply(reply) : "Queued." });
      } catch (error) {
        setSent({ request: text, reply: error instanceof Error ? error.message : String(error) });
      } finally {
        setThinking(false);
      }
    },
    [actions],
  );

  useEffect(() => {
    if (ui.page !== 0) setInBox(true);
  }, [ui.page]);

  const openApprovals = useCallback(() => {
    if (!vm.approvals.length) return say("Nothing is waiting on you.");
    const selectedTask = selectedOf(vm, ui.selected)?.id;
    const index = Math.max(
      0,
      vm.approvals.findIndex((a) => a.task === selectedTask),
    );
    dispatch({
      type: "modal",
      modal: { kind: "approval", index, typing: false, feedback: "", full: false },
    });
  }, [say, ui.selected, vm]);

  const editFile = useCallback(
    (path: string | undefined) => {
      if (!path) return;
      const editor = process.env["VISUAL"] || process.env["EDITOR"] || "vi";
      void suspendTerminal(() => {
        try {
          execFileSync(editor, [path], { stdio: "inherit" });
        } catch {
          // The editor exiting non-zero is not the dashboard's problem.
        }
      });
    },
    [suspendTerminal],
  );

  /** Keys that belong to pages 2 to 6. Returns true when it used the key. */
  const handlePageKey = (input: string, key: Key): boolean => {
    const typing = (text: string, set: (v: string) => void) => {
      if (key.backspace || key.delete) set(text.slice(0, -1));
      else if (input && !key.ctrl && !key.meta && !key.tab) set(text + input);
    };
    if (ui.page === 2) {
      if (logState.finding) {
        if (key.return || key.escape) setLogState((st) => ({ ...st, finding: false }));
        else typing(logState.find, (find) => setLogState((st) => ({ ...st, find, selected: 0 })));
        return true;
      }
      if (/^[0-6]$/.test(input)) return false;
      const rows = logPage.rows;
      if (input === "/") setLogState((st) => ({ ...st, finding: true }));
      else if (input === "a") {
        const agents = ["all", ...new Set(rows.map((r) => r.agent))];
        setLogState((st) => ({
          ...st,
          agent: agents[(agents.indexOf(st.agent) + 1) % agents.length] ?? "all",
          selected: 0,
        }));
      } else if (input === "k")
        setLogState((st) => ({
          ...st,
          kindPreset: (st.kindPreset + 1) % KIND_PRESETS.length,
          selected: 0,
        }));
      else if (input === "f") setLogState((st) => ({ ...st, follow: !st.follow }));
      else if (key.downArrow || input === "j")
        setLogState((st) => ({
          ...st,
          selected: Math.min(rows.length - 1, st.selected + 1),
          follow: false,
        }));
      else if (key.upArrow)
        setLogState((st) => ({ ...st, selected: Math.max(0, st.selected - 1), follow: false }));
      else if (input === "e") {
        const header = ["time", "agent", "task", "step", "kind", "event", "tokens"];
        const lines = rows.map((r) => [
          r.time,
          r.agent,
          r.task ?? "",
          String(r.step),
          r.kind,
          r.text,
          r.tokens ?? "",
        ]);
        attempt(actions.exportCsv("work-log", header, lines).then((file) => say(`Saved ${file}`)));
      } else if (input === "r" || input === "w") {
        const ref = rows[logState.selected]?.ref;
        if (!ref) say("This entry belongs to no agent run.");
        else
          void actions.loadTranscript(input === "r" ? "replay" : "why", ref).then(
            (t) =>
              t
                ? dispatch({ type: "modal", modal: { kind: "transcript", ...t, offset: 0 } })
                : say("No agent run to show for that."),
            (error: unknown) => say(error instanceof Error ? error.message : String(error)),
          );
      } else if (input === "d") say("Open the agent's diff from the dashboard (d).");
      else return false;
      return true;
    }
    if (ui.page === 3) {
      const perRow = columns >= MODULES_WIDE_COLUMNS ? 2 : 1;
      const move = (by: number) =>
        setCard((c) => ({
          ...c,
          selected: Math.max(0, Math.min(MODULES.length - 1, c.selected + by)),
        }));
      if (key.upArrow) move(-perRow);
      else if (key.downArrow) move(perRow);
      else if (key.leftArrow) move(-1);
      else if (key.rightArrow) move(1);
      else if (key.return) setCard((c) => ({ ...c, details: !c.details }));
      else if (key.escape && card.details) setCard((c) => ({ ...c, details: false }));
      else if (input === " ") toggleModule();
      else return false;
      return true;
    }
    if (ui.page === 4) {
      if (notes.finding) {
        if (key.return || key.escape) setNotes((st) => ({ ...st, finding: false }));
        else typing(notes.find, (find) => setNotes((st) => ({ ...st, find, selected: 0 })));
        return true;
      }
      if (/^[0-6]$/.test(input)) return false;
      const shown = filterEntries(entries, notes);
      const at = Math.max(0, Math.min(notes.selected, shown.length - 1));
      const entry = shown[at];
      const move = (to: number) =>
        setNotes((st) => ({
          ...st,
          selected: Math.max(0, Math.min(shown.length - 1, to)),
          removing: null,
        }));
      const change = (work: Promise<unknown>, done: string) =>
        attempt(
          work.then(() => setJournalVersion((v) => v + 1)),
          done,
        );
      if (key.downArrow || input === "j") move(at + 1);
      else if (key.upArrow || input === "k") move(at - 1);
      else if (input === "/") setNotes((st) => ({ ...st, finding: true }));
      else if (input === "t")
        setNotes((st) => ({
          ...st,
          kind: (st.kind + 1) % JOURNAL_KIND_FILTERS.length,
          selected: 0,
        }));
      else if (input === "s")
        setNotes((st) => ({
          ...st,
          status: (st.status + 1) % JOURNAL_STATUS_FILTERS.length,
          selected: 0,
        }));
      else if (key.return) setNotes((st) => ({ ...st, open: !st.open }));
      else if (key.escape) setNotes((st) => ({ ...st, open: false, find: "", removing: null }));
      else if (input === "v" && entry) change(actions.verifyNote(entry.id), "Verified.");
      else if (input === "x" && entry) {
        // Removing cannot be undone, so it takes a second press.
        if (notes.removing === entry.id) {
          setNotes((st) => ({ ...st, removing: null }));
          change(actions.removeNote(entry.id), "Removed.");
        } else {
          setNotes((st) => ({ ...st, removing: entry.id }));
          say("Press x again to remove this entry.");
        }
      } else if (input === "e")
        attempt(actions.exportJournal().then((file) => say(`Saved ${file}`)));
      else return false;
      return true;
    }
    if (ui.page === 5) {
      if (input === "t") setCostState((st) => ({ ...st, days: st.days === 1 ? 7 : 1 }));
      else if (input === "g")
        setCostState((st) => ({
          ...st,
          group: st.group === "task" ? "agent" : st.group === "agent" ? "model" : "task",
        }));
      else if (input === "e") {
        const header = ["task", "models", "tokens", "tries", "result"];
        const lines = cost.tasks.map((t) => [
          t.name,
          t.models.join("+"),
          String(t.tokens),
          String(t.tries),
          t.result,
        ]);
        attempt(actions.exportCsv("cost", header, lines).then((file) => say(`Saved ${file}`)));
      } else return false;
      return true;
    }
    if (ui.page === 6) {
      const rows = editableSettings();
      const row = rows[settings.focus]?.setting;
      if (settings.editing !== null) {
        if (key.escape) setSettings((st) => ({ ...st, editing: null }));
        else if (key.return && row?.path) {
          const value = parseEdit(row, settings.editing);
          if (value === undefined) say("That value is not valid for this setting.");
          else changeSetting(row.path, value);
          setSettings((st) => ({ ...st, editing: null }));
        } else typing(settings.editing, (editing) => setSettings((st) => ({ ...st, editing })));
        return true;
      }
      if (/^[0-6]$/.test(input)) return false;
      if (key.downArrow || key.tab)
        setSettings((st) => ({
          ...st,
          focus: (st.focus + (key.shift ? -1 : 1) + rows.length) % rows.length,
        }));
      else if (key.upArrow)
        setSettings((st) => ({ ...st, focus: (st.focus - 1 + rows.length) % rows.length }));
      else if (row?.path && (key.leftArrow || key.rightArrow))
        changeSetting(
          row.path,
          nudge(row, valueOf(vm.config, settings.local, row.path), key.leftArrow ? -1 : 1),
        );
      else if (row?.path && key.return) {
        if (row.kind.t === "text" || row.kind.t === "number") {
          const current = valueOf(vm.config, settings.local, row.path);
          setSettings((st) => ({
            ...st,
            editing:
              row.kind.t === "number" && row.kind.scale
                ? String(Number(current) / row.kind.scale)
                : String(current ?? ""),
          }));
        } else changeSetting(row.path, nudge(row, valueOf(vm.config, settings.local, row.path), 1));
      } else if (row?.path && input === "r") changeSetting(row.path, getPath(DEFAULTS, row.path));
      else return false;
      return true;
    }
    return false;
  };

  const changeSetting = (path: string, value: unknown) => {
    setSettings((st) => ({ ...st, local: { ...st.local, [path]: value } }));
    attempt(
      path === "mode"
        ? actions.setMode(value as "step" | "gated" | "night")
        : actions.setConfig(path, value),
      "Saved.",
    );
  };

  const toggleModule = () => {
    const module = MODULES[card.selected];
    if (!module) return;
    if (!module.path) return say(`${module.name} has no switch.`);
    const overlap = modules?.overlaps.find((o) => o.module === module.id);
    if (overlap) return say(`Off while ${overlap.plugin} is enabled in .claude/settings.json.`);
    changeSetting(module.path, valueOf(vm.config, settings.local, module.path) === false);
  };

  /** +1 is down. Output starts at its end, so its scroll counts rows back from there. */
  const scrollDetail = (down: 1 | -1) => {
    if (ui.detail?.tab !== 1) return void dispatch({ type: "detailScroll", delta: down });
    const max = vm.detail ? outputScrollMax(vm.detail, columns, rows) : 0;
    if (down === -1 && ui.detail.scroll >= max) return;
    dispatch({ type: "detailScroll", delta: down === 1 ? -1 : 1 });
  };

  useInput((input, key) => {
    const modal = ui.modal;

    if (modal?.kind === "approval") {
      const approval = vm.approvals[modal.index];
      if (key.escape) {
        if (modal.typing) dispatch({ type: "approvalTyping", typing: false });
        else dispatch({ type: "modal", modal: null });
        return;
      }
      if (modal.typing) return;
      if (!approval) return dispatch({ type: "modal", modal: null });
      if (input === "a") run({ type: "approve", task: approval.task });
      else if (input === "r") dispatch({ type: "approvalTyping", typing: true });
      else if (input === "e") editFile(approval.file);
      else if (input === "v") dispatch({ type: "approvalFull", full: !modal.full });
      else if (key.tab)
        dispatch({
          type: "approvalIndex",
          index: (modal.index + (key.shift ? -1 : 1) + vm.approvals.length) % vm.approvals.length,
        });
      return;
    }

    if (modal?.kind === "palette") {
      const items = buildPaletteItems(vm, ui.recent);
      const matches = matchItems(items, modal.query);
      if (key.escape) dispatch({ type: "modal", modal: null });
      else if (key.upArrow) dispatch({ type: "paletteMove", delta: -1, count: matches.length });
      else if (key.downArrow) dispatch({ type: "paletteMove", delta: 1, count: matches.length });
      else if (key.tab) {
        const choice = matches[modal.selected]?.item;
        if (choice) dispatch({ type: "paletteQuery", query: choice.label });
      }
      return;
    }

    if (modal?.kind === "newTask") {
      if (key.escape) dispatch({ type: "modal", modal: null });
      return;
    }

    if (modal?.kind === "transcript") {
      if (key.escape) return dispatch({ type: "modal", modal: null });
      const page = TRANSCRIPT_ROWS(rows);
      const last = Math.max(0, modal.lines.length - page);
      const step =
        key.downArrow || input === "j"
          ? 1
          : key.upArrow || input === "k"
            ? -1
            : key.pageDown || input === " "
              ? page
              : key.pageUp
                ? -page
                : 0;
      if (step)
        dispatch({
          type: "modal",
          modal: { ...modal, offset: Math.max(0, Math.min(last, modal.offset + step)) },
        });
      return;
    }

    if (modal?.kind === "help") {
      dispatch({ type: "modal", modal: null });
      return;
    }

    // In the box every key is text, so a request can start with any letter.
    if (ui.page === 0 && !ui.detail) {
      if (inBox) {
        if (key.return) return void send(typed);
        if (key.tab) return void setInBox(false);
        if (key.escape) return typed ? void setTyped("") : void setInBox(false);
        if (key.backspace || key.delete) return void setTyped((t) => t.slice(0, -1));
        if (input && !key.ctrl && !key.meta && !key.upArrow && !key.downArrow)
          setTyped((t) => t + input);
        return;
      }
      if (key.return || key.tab) return void setInBox(true);
      const suggestion = /^[1-3]$/.test(input)
        ? vm.startPage.suggestedCommands?.[Number(input) - 1]
        : undefined;
      if (suggestion) return run(suggestion);
      if (input === "d") return void dispatch({ type: "page", page: 1 });
      if (input === "a") return openApprovals();
      if (input === "l") return void dispatch({ type: "page", page: 2 });
      // Anything else is left alone, apart from the keys every screen has.
      if (input !== ":" && input !== "?" && input !== "q") return;
    }

    if (input === ":")
      return void dispatch({ type: "modal", modal: { kind: "palette", query: "", selected: 0 } });
    if (input === "?") return void dispatch({ type: "modal", modal: { kind: "help" } });
    if (input === "q") return exit();

    if (ui.detail) {
      const files = vm.detail?.files.length ?? 0;
      const agents = vm.agents;
      if (key.escape) dispatch({ type: "closeDetail" });
      else if (/^[1-4]$/.test(input)) dispatch({ type: "detailTab", tab: Number(input) });
      else if (input === "j" || key.downArrow) scrollDetail(1);
      else if (input === "k" || key.upArrow) scrollDetail(-1);
      else if (input === "]") dispatch({ type: "detailFile", delta: 1, count: files });
      else if (input === "[") dispatch({ type: "detailFile", delta: -1, count: files });
      else if (key.tab && agents.length) {
        const at = agents.findIndex((a) => a.name === ui.detail?.agent);
        const next = agents[(at + (key.shift ? -1 : 1) + agents.length) % agents.length];
        if (next) dispatch({ type: "detailAgent", agent: next.name });
      } else if (input === "o") {
        const worktree = vm.agents.find((a) => a.name === ui.detail?.agent)?.worktree;
        const file = vm.detail?.files[ui.detail.file]?.path;
        if (vm.repo.root && worktree && file) editFile(`${vm.repo.root}/${worktree}/${file}`);
        else say("No file to open yet.");
      } else if (input === "p") {
        const task = taskOfAgent(ui.detail.agent);
        const state = vm.tasks.find((t) => t.id === task)?.state;
        if (task !== undefined) run({ type: state === "paused" ? "resume" : "pause", task });
      } else if (input === "c") say("Comments to an agent arrive in a later step.");
      return;
    }

    if (ui.page >= 2 && handlePageKey(input, key)) return;
    const tasks = orderedTasks(vm);
    const task = selectedOf(vm, ui.selected);
    // From where the highlight is drawn, which is inside the list even when it has just shrunk.
    const move = (by: number) =>
      dispatch({
        type: "move",
        delta: Math.min(ui.selected, tasks.length - 1) - ui.selected + by,
        count: tasks.length,
      });
    if (/^[0-6]$/.test(input)) dispatch({ type: "page", page: Number(input) });
    else if (key.upArrow || input === "k") move(-1);
    else if (key.downArrow || input === "j") move(1);
    else if (key.return || input === "d") {
      const agent = vm.agents.find((a) => a.task === task?.id);
      if (agent) dispatch({ type: "openDetail", agent: agent.name, tab: input === "d" ? 2 : 1 });
      else say("No agent has worked on this task yet.");
    } else if (input === "a") openApprovals();
    else if (input === "r") {
      const index = vm.approvals.findIndex((a) => a.task === task?.id);
      if (index < 0) say("This task is not waiting on you.");
      else
        dispatch({
          type: "modal",
          modal: { kind: "approval", index, typing: true, feedback: "", full: false },
        });
    } else if (input === "l") dispatch({ type: "page", page: 2 });
    else if (input === "n") run({ type: "newTask" });
    else if (input === "m") say("To merge finished branches, run: owl merge --queue");
    else if (input === "p" && task)
      run({ type: task.state === "paused" ? "resume" : "pause", task: task.id });
  });

  const pageData: PageData = {
    log: logPage,
    logState,
    cost,
    costState,
    settings,
    modules,
    card,
    journal: { entries, state: notes },
  };
  const pageInfo = PAGE_INFO[ui.page]?.(vm, pageData);
  const modal = ui.modal;
  const approval = modal?.kind === "approval" ? vm.approvals[modal.index] : undefined;
  const palette = modal?.kind === "palette" ? modal : undefined;

  return (
    <ThemeProvider theme={themeValue}>
      <LayoutProvider layout={makeLayout(columns, rows)}>
        {modal?.kind === "approval" && approval ? (
          <ApprovalModal
            approval={approval}
            total={vm.approvals.length}
            feedback={modal.feedback}
            typing={modal.typing}
            fullText={modal.full ? readFile(approval.file) : undefined}
            onFeedback={(feedback) => dispatch({ type: "approvalFeedback", feedback })}
            onSubmitFeedback={(feedback) => {
              if (!feedback.trim()) return say("Say what should change, then press enter.");
              attempt(actions.reject(approval.task, feedback), "Rejected with your note.");
              dispatch({ type: "modal", modal: nextApproval(approval.task) });
            }}
          />
        ) : palette ? (
          <Palette
            items={buildPaletteItems(vm, ui.recent)}
            query={palette.query}
            selected={palette.selected}
            onQuery={(query) => dispatch({ type: "paletteQuery", query })}
            onSubmit={() => {
              const choice = matchItems(buildPaletteItems(vm, ui.recent), palette.query)[
                palette.selected
              ]?.item;
              dispatch({ type: "modal", modal: null });
              if (choice) {
                dispatch({ type: "recent", id: choice.id });
                run(choice.command);
              }
            }}
          />
        ) : modal?.kind === "transcript" ? (
          <TranscriptView
            title={modal.title}
            lines={modal.lines}
            offset={modal.offset}
            rows={rows}
          />
        ) : modal?.kind === "help" ? (
          <Help
            screen={
              ui.detail ? "agent" : ui.page === 0 ? "start" : (PAGE_NAMES[ui.page] ?? "dashboard")
            }
            keys={ui.detail ? DETAIL_HELP : ui.page === 0 ? START_HELP : OVERVIEW_HELP}
          />
        ) : modal?.kind === "newTask" ? (
          <NewTask
            text={modal.text}
            onChange={(text) => dispatch({ type: "newTaskText", text })}
            onSubmit={(text) => {
              if (!text.trim()) return;
              attempt(actions.enqueue(text.trim()), "Queued.");
              dispatch({ type: "modal", modal: null });
            }}
          />
        ) : ui.detail ? (
          <DetailScreen vm={vm} detail={ui.detail} toast={ui.toast} />
        ) : ui.page === 0 ? (
          <StartPage
            vm={
              sent
                ? {
                    ...vm,
                    startPage: {
                      ...vm.startPage,
                      lastRequest: sent.request,
                      owllyReply: sent.reply,
                    },
                  }
                : vm
            }
            text={typed}
            inBox={inBox}
            thinking={thinking}
            reducedMotion={reducedMotion}
            onText={setTyped}
            onSubmit={(value) => void send(value)}
          />
        ) : (
          <Shell
            vm={vm}
            page={ui.page}
            {...(ui.toast && { note: ui.toast })}
            {...(pageInfo && { pageInfo })}
            {...(PAGE_KEYS[ui.page] && { keys: PAGE_KEYS[ui.page] })}
          >
            <PageBody page={ui.page} vm={vm} selected={ui.selected} data={pageData} />
          </Shell>
        )}
      </LayoutProvider>
    </ThemeProvider>
  );
}

function DetailScreen({
  vm,
  detail,
  toast,
}: {
  vm: ViewModel;
  detail: NonNullable<ReturnType<typeof initialUi>["detail"]>;
  toast: string | null;
}) {
  const { height, width } = useLayout();
  return (
    <Box flexDirection="column" width={width} height={height}>
      <Detail vm={vm} state={detail} />
      <KeyBar keys={DETAIL_KEYS} face={faceFor(vm)} {...(toast && { note: toast })} />
    </Box>
  );
}
