import { ConfigSchema, type JournalEntry, type ModulesReport } from "@nestwork/core";
import type { DetailVm, DiffLineVm, ViewModel } from "../model/types.js";
import { SAMPLE_STATE } from "./sample-state.js";

// The hunk drawn in the detail design (02-detail.png).
const THEME_TOGGLE: DiffLineVm[] = [
  { kind: " ", oldNo: 12, newNo: 12, text: "import { useTheme } from '../theme';" },
  { kind: "-", oldNo: 13, text: "const [dark, setDark] = useState(false);" },
  { kind: "+", newNo: 13, text: "const { theme, setTheme } = useTheme();" },
  { kind: "+", newNo: 14, text: "const modes = ['light', 'dark', 'system'] as const;" },
  { kind: " ", oldNo: 14, newNo: 15, text: "" },
  { kind: " ", oldNo: 15, newNo: 16, text: "return (" },
  { kind: "-", oldNo: 16, text: "  <Switch checked={dark} onChange={setDark} />" },
  { kind: "+", newNo: 17, text: "  <Segmented value={theme} onChange={setTheme}>" },
  { kind: "+", newNo: 18, text: "    {modes.map(m => <Segmented.Item key={m} value={m} />)}" },
  { kind: "+", newNo: 19, text: "  </Segmented>" },
  { kind: " ", oldNo: 17, newNo: 20, text: ");" },
];

function demoDetail(
  vm: ViewModel & { detailDiff?: never },
  raw: typeof SAMPLE_STATE.detailDiff,
): DetailVm {
  const named = raw.files.map((f) => ({ ...f }));
  const extra = [
    { name: "index.ts", add: 20, del: 0 },
    { name: "tokens.test.ts", add: 10, del: 0 },
    { name: "README.md", add: 7, del: 0 },
  ];
  const files = [
    { ...named[0], path: raw.file, lines: THEME_TOGGLE },
    ...named.slice(1),
    ...extra,
  ] as DetailVm["files"];
  void vm;
  return {
    agent: raw.agent,
    files,
    totalAdd: raw.totalAdd,
    totalDel: raw.totalDel,
    checks: raw.checks.map((c) => ({
      ok: c.ok,
      text: c.text,
      ...("note" in c && { note: c.note }),
    })),
    output: [{ text: "running vitest --changed" }, { text: "18 passed", ok: true }],
    routedBecause: "feature work",
    journal: demoJournal().slice(1, 3),
  };
}

/** The story drawn in the designs, for `owl dash --demo` and snapshot tests. */
export function demoModel(): ViewModel {
  const { approvalExample, detailDiff, ...rest } = structuredClone(
    SAMPLE_STATE,
  ) as unknown as ViewModel & {
    approvalExample: ViewModel["approvals"][number];
    detailDiff: typeof SAMPLE_STATE.detailDiff;
  };
  const base = {
    ...rest,
    daemon: "on" as const,
    problems: [],
    approvals: [
      approvalExample,
      {
        ...approvalExample,
        kind: "push",
        task: 410,
        slug: "settings-tabs",
        agent: "git-1",
        step: 16,
        plan: [
          "Push feat/settings-tabs (6 files, +212 -14)",
          "All checks passed",
          "No secrets found",
        ],
        onApproval: [],
        feedbackDraft: "",
      },
    ],
    // The narrow design (05) shows the selected agent's output; the sample state has none.
    output: { "fe-dev-1": [{ text: "running vitest --changed" }, { text: "18 passed", ok: true }] },
  };
  const tasks = base.tasks.map((t) =>
    t.id === 412 ? { ...t, next: "8 code review by arch-1" } : t,
  );
  const startPage = {
    ...base.startPage,
    // What 1 to 3 do for the suggestions drawn in the design.
    suggestedCommands: [
      { type: "retry" as const, title: "export CSV" },
      { type: "approve" as const, task: 415 },
      { type: "page" as const, page: 1 },
    ],
  };
  return {
    ...base,
    startPage,
    tasks,
    detail: demoDetail(base as never, detailDiff),
    config: { ...ConfigSchema.parse({ base: base.repo.base }) } as unknown as Record<
      string,
      unknown
    >,
  };
}

import type { Actions } from "../model/actions.js";
import { noActions } from "../model/actions.js";
import type { CostVm, WorkLogVm } from "../model/types.js";

// The cost page as drawn in 12-cost.png.
export const DEMO_COST: CostVm = {
  tasks: [
    { name: "search-v2 plan", models: ["opus"], tokens: 27000, tries: 2, result: "needs_you" },
    { name: "settings tabs", models: ["sonnet", "haiku"], tokens: 45000, tries: 1, result: "done" },
    { name: "rate limit /login", models: ["sonnet"], tokens: 31000, tries: 1, result: "running" },
    { name: "export CSV", models: ["sonnet", "opus"], tokens: 29000, tries: 3, result: "running" },
    { name: "flaky checkout test", models: ["haiku"], tokens: 18000, tries: 1, result: "running" },
    { name: "empty states", models: ["sonnet"], tokens: 12000, tries: 1, result: "running" },
    { name: "7 test fixes", models: ["haiku"], tokens: 21000, tries: 1, result: "done" },
  ],
  models: [
    { name: "haiku", tokens: 61000 },
    { name: "sonnet", tokens: 289000 },
    { name: "opus", tokens: 62000 },
  ],
  agents: [{ name: "fe-dev-1", tokens: 42000 }],
  totals: { tokens: 412000, tasks: 41, merged: 13 },
};

// The modules page as drawn in 10-modules.png.
export const DEMO_MODULES: ModulesReport = {
  lean: { duplicates: 14, shortcuts: 5 },
  cost: { tokens: 412000, savedPercent: 38 },
  map: { files: 1284, reused: 212 },
  gates: { passed: 23, failed: 2, escalated: 1 },
  library: { repo: 5, user: 0, builtin: 3, skills: 14 },
  journal: { added: 6, verified: 3, stale: 1 },
  scheduler: {
    models: [
      { name: "haiku", runs: 3 },
      { name: "sonnet", runs: 9 },
      { name: "opus", runs: 2 },
    ],
    pausedForUsage: 1,
  },
  overlaps: [],
};

// The journal page as drawn in 11-journal.png: kind, text, from, minutes ago, status.
const DEMO_NOTES: [JournalEntry["kind"], string, string, number, "v" | "u" | "s"][] = [
  ["finding", "Auth tokens are checked in AuthFilter, not in controllers", "be-dev-1", 2880, "v"],
  ["failure", "Theme reset after logout: state wasn't persisted", "fe-dev-1", 60, "v"],
  ["finding", "Use cursor paging, not offsets (your feedback)", "owlly", 20, "v"],
  ["finding", "Checkout tests share one fake clock", "qa-1", 7, "u"],
  ["output", "plan.md for search-v2, waiting for your approval", "arch-1", 16, "u"],
  ["failure", "mvn verify fails unless Docker is running", "be-dev-1", 4320, "v"],
  ["finding", "Paging helper lives in utils/paginate.ts", "fe-dev-2", 7200, "s"],
  ["output", "PR #57 feat/settings-tabs, 14 files", "git-1", 2, "v"],
  ["finding", "Feature flags live in config/flags.yaml, not env vars", "be-dev-2", 5760, "v"],
  ["failure", "Vitest needs --pool=forks for the canvas tests", "qa-1", 8640, "v"],
];

export const demoJournal = (now = Date.now()): JournalEntry[] =>
  DEMO_NOTES.map(([kind, text, agent, minutes, status], i) => ({
    id: i + 1,
    kind,
    text,
    files: i === 0 ? [{ path: "src/auth/AuthFilter.java", seen: "", base: "" }] : [],
    commit: "3f2a1c9",
    agent,
    ...(i === 0 && { taskId: 416, proof: "AuthFilterTest passed at 3f2a1c9" }),
    createdAt: now - minutes * 60_000,
    verified: status === "v",
    stale: status === "s",
    uses: i === 0 ? 7 : 0,
  }));

const DEMO_ENTRY: NonNullable<WorkLogVm["detail"]> = {
  ran: "npx vitest checkout.spec --repeat 20",
  saw: "clock shared between tests",
  did: "opened T-419 for fe-dev-2",
  meta: "model haiku · 1.2k tokens · 38s",
};

/** Actions for `owl dash --demo`: the pages that load data get the sample story. */
export function demoActions(vm: ViewModel): Actions {
  return {
    ...noActions,
    loadLog: ({ text, kinds, agent, limit }) => {
      const needle = text?.trim().toLowerCase();
      const rows = vm.workLog
        .map((r) =>
          r.agent === "qa-1" && r.text.startsWith("checkout.spec")
            ? { ...r, detail: DEMO_ENTRY }
            : r,
        )
        .filter((r) => !kinds?.length || kinds.includes(r.kind))
        .filter((r) => !agent || r.agent === agent)
        .filter(
          (r) => !needle || `${r.text} ${r.agent} ${r.task ?? ""}`.toLowerCase().includes(needle),
        );
      return Promise.resolve({
        rows: rows.slice(0, limit),
        total: rows.length === vm.workLog.length ? vm.workLogTotals.matching : rows.length,
      });
    },
    loadCost: () => Promise.resolve(DEMO_COST),
    loadModules: () => Promise.resolve(DEMO_MODULES),
    loadJournal: () => Promise.resolve(demoJournal()),
    loadTranscript: (kind) =>
      Promise.resolve({
        title: `qa-1 · step 10 · haiku · ${kind}`,
        lines: [`> ${DEMO_ENTRY.ran}`, `  = ${DEMO_ENTRY.saw}`, DEMO_ENTRY.did ?? ""],
      }),
    exportCsv: (name) => Promise.resolve(`.nestwork/exports/${name}.csv`),
  };
}
