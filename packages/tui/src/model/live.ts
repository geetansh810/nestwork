import { homedir } from "node:os";
import type { EventType, MergeItem, MergeState, NestworkEvent } from "@nestwork/core";
import { buildStartPage, emptyHome, suggest, type HomeState } from "./start.js";
import type { AgentVm, ApprovalVm, DetailVm, ViewModel, VmState, WorkLogVm } from "./types.js";

const ALL_STEPS = 17;
const MINUTE_MS = 60_000;
const MAX_WORK_LOG = 14;
const MAX_PLAN_LINES = 8;

// ---- what the daemon's `overview` RPC returns ----------------------------------------------

export interface OverviewTask {
  id: number;
  slug: string;
  title: string;
  track: string;
  pipeline: string;
  state: "queued" | "running" | "needs_you" | "paused" | "done" | "failed";
  currentStep: number;
  base: string;
  branch: string;
  worktree: string;
  dependsOn: number[];
  night: boolean;
  pipelineSteps: {
    n: number;
    name: string;
    role: string | null;
    model: string | null;
    writes?: string | null;
    gate?: "none" | "person";
  }[];
  lastRun: {
    routedBecause?: string | null;
    source?: string;
    agent: string;
    role: string;
    model: string;
    tokensIn: number;
    tokensOut: number;
    startedAt: number;
    endedAt: number | null;
  } | null;
  step: { n: number; name: string; status: string } | null;
  run: { agent: string; port: number | null; startedAt: number } | null;
  approval: { id: number; kind: string; step: number; summary: string; requestedAt: number } | null;
}

export interface Overview {
  mergeQueue?: MergeItem[];
  status: {
    mode: string;
    counts: Record<string, number>;
    agents: number;
    pendingApprovals: number;
    blockedBy?: string | null;
    resources?: { cpuAvgPercent: number; ramUsedGb: number; ramTotalGb: number };
    library?: { problems: { file: string; error: string }[] };
    pacer?: {
      enabled: boolean;
      state: string;
      usagePercent: number | null;
      nightShift?: { open: boolean };
    };
  };
  tasks: OverviewTask[];
  tokensToday: {
    in: number;
    out: number;
    savings?: { percent: number | null; savedTokens: number };
  };
  repo: { root: string; branch: string; user: string };
}

export interface LiveConfig {
  base: string;
  limits: { maxCpu: number; maxRamGb: number; maxAgents: number };
  pacing: { enabled: boolean; pauseAt: number };
}

export interface BuildInput {
  overview: Overview;
  config: LiveConfig;
  /** Recent events for the work log, oldest first. */
  events: NestworkEvent[];
  /** Number of `task.done` events since midnight. */
  doneToday: number;
  now?: number;
  home?: string;
  /** What the agent screen shows, if one is open. */
  detail?: DetailVm | null;
  /** What the start page remembers from last time. */
  homeState?: HomeState;
  /** The whole config as the daemon holds it, for the settings page. */
  rawConfig?: Record<string, unknown>;
  /** Finished and failed events since the person last closed the dashboard. */
  sinceEvents?: NestworkEvent[];
}

const STATE: Record<OverviewTask["state"], VmState> = {
  queued: "queued",
  running: "running",
  needs_you: "needsYou",
  paused: "paused",
  done: "done",
  failed: "failed",
};

/** The event types the work log shows, and nothing else. */
export const WORK_LOG_TYPES: EventType[] = [
  "gate.passed",
  "gate.failed",
  "approval.requested",
  "approval.given",
  "pacer.paused",
  "pacer.resumed",
  "git.fetched",
  "git.checkpoint",
  "git.drift",
  "mode.changed",
  "task.done",
  "task.failed",
  "run.denied",
  "library.changed",
];

const clock = (at: number) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** A bare time would mislead for anything from an earlier day. */
const stamp = (at: number, now: number) => {
  const d = new Date(at);
  return d.toDateString() === new Date(now).toDateString()
    ? clock(at)
    : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

/** One line of the work log, or undefined for events that are not worth a row. */
export function toWorkLogRow(
  event: NestworkEvent,
  tasks: Map<number, OverviewTask>,
): WorkLogVm | undefined {
  const task = event.taskId === undefined ? undefined : tasks.get(event.taskId);
  const d = event.data;
  const base = {
    time: clock(event.at),
    agent: task?.lastRun?.agent ?? "owlly",
    task: task ? `T-${task.id}` : null,
    step: task?.currentStep ?? 0,
    tokens: null,
    ...((event.runId || event.taskId !== undefined) && {
      ref: {
        ...(event.runId && { runId: event.runId }),
        ...(event.taskId !== undefined && { taskId: event.taskId }),
      },
    }),
  };
  switch (event.type) {
    case "gate.passed":
    case "gate.failed": {
      const failed = event.type === "gate.failed";
      const first = String(d["output"] ?? "")
        .split("\n")
        .find(Boolean);
      return {
        ...base,
        kind: "test",
        ok: !failed,
        text: `${String(d["command"])}${failed && first ? ` · ${first}` : ""}`,
        event: event.type,
        detail: {
          ran: String(d["command"]),
          ...(failed && {
            saw: String(d["output"] ?? "")
              .trim()
              .split("\n")
              .slice(-4)
              .join("\n"),
          }),
          meta: `${String(d["gate"])} · exit ${String(d["exitCode"])}`,
        },
      };
    }
    case "approval.requested":
      return {
        ...base,
        kind: "gate",
        waiting: true,
        text: `${(d["approval"] as { kind: string }).kind} for ${task?.slug ?? "task"} waits for you`,
      };
    case "approval.given":
      return {
        ...base,
        kind: "gate",
        ok: d["decision"] === "approved",
        text: `${String(d["decision"])} by ${String(d["by"] ?? "you")}`,
      };
    case "pacer.paused":
      return {
        ...base,
        agent: "owlly",
        kind: "gate",
        paused: true,
        text: `paused · ${String(d["reason"])}`,
      };
    case "pacer.resumed":
      return { ...base, agent: "owlly", kind: "route", text: `resumed · ${String(d["reason"])}` };
    case "git.fetched":
      return {
        ...base,
        agent: "owlly",
        kind: "git",
        text: `fetched ${String(d["ref"])}${d["stale"] ? " · offline, stale" : ""}`,
      };
    case "git.checkpoint":
      return { ...base, kind: "git", text: `checkpoint after step ${String(d["n"])}` };
    case "git.drift":
      return {
        ...base,
        kind: "git",
        text: `base changed ${((d["files"] as string[]) ?? []).length} file(s) this task touches`,
      };
    case "run.denied":
      return {
        ...base,
        kind: "gate",
        ok: false,
        text: `denied ${String(d["name"])} · not allowed on this run`,
        event: event.type,
        detail: { ran: String(d["name"]), saw: String(d["message"] ?? "") },
      };
    case "library.changed":
      return {
        ...base,
        agent: "owlly",
        task: null,
        kind: "route",
        ...(d["ok"] === false && { ok: false }),
        text:
          d["ok"] === false
            ? `${String(d["name"])} (${String(d["scope"])}) is broken: ${String(d["error"])}; using the last good version`
            : `${String(d["kind"])} ${String(d["name"])} ${String(d["change"])} (${String(d["scope"])})`,
        event: event.type,
      };
    case "mode.changed":
      return {
        ...base,
        agent: "owlly",
        kind: "route",
        text: `mode ${String(d["previous"])} → ${String(d["mode"])}`,
      };
    case "task.done":
      return { ...base, kind: "gate", ok: true, text: `${task?.slug ?? "task"} finished` };
    case "task.failed":
      return {
        ...base,
        kind: "gate",
        ok: false,
        text: `${task?.slug ?? "task"} failed · ${String(d["reason"] ?? "")}`,
      };
    default:
      return undefined;
  }
}

/** The step after the current one, and who runs it. */
function nextStep(task: OverviewTask): { next: string } | Record<string, never> {
  const next = task.pipelineSteps.find((s) => s.n > task.currentStep);
  return next ? { next: `${next.n} ${next.name}${next.role ? ` by ${next.role}` : ""}` } : {};
}

function waitsFor(task: OverviewTask, tasks: Map<number, OverviewTask>, o: Overview): string {
  if (task.dependsOn.some((id) => tasks.get(id)?.state !== "done"))
    return `task ${task.dependsOn.find((id) => tasks.get(id)?.state !== "done")}`;
  if (o.status.pacer?.enabled && o.status.pacer.state !== "open") return "usage";
  if (task.night && o.status.pacer?.nightShift && !o.status.pacer.nightShift.open) return "night";
  if (o.status.blockedBy)
    return o.status.blockedBy === "agents" ? "a free agent slot" : o.status.blockedBy;
  return "a free slot";
}

function approvalVm(
  task: OverviewTask,
  index: number,
  total: number,
  mode: string,
  now: number,
  repoRoot: string,
): ApprovalVm {
  const approval = task.approval as NonNullable<OverviewTask["approval"]>;
  const last = task.lastRun;
  const later = task.pipelineSteps.filter((s) => s.n > approval.step);
  // The text the person is approving: the step's own file, or the one before it for a push.
  const index2 = task.pipelineSteps.findIndex((s) => s.n === approval.step);
  const source =
    task.pipelineSteps[index2]?.writes ?? task.pipelineSteps[index2 - 1]?.writes ?? null;
  const file = source
    ? `${repoRoot}/.nestwork/tasks/${String(task.id).padStart(3, "0")}-${task.slug}/${source}`
    : undefined;
  const lines = approval.summary
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, MAX_PLAN_LINES);
  return {
    kind: approval.kind,
    task: task.id,
    slug: task.slug,
    agent: last?.agent ?? "owlly",
    step: approval.step,
    track: task.track,
    mode,
    model: last?.model ?? "",
    tokens: (last?.tokensIn ?? 0) + (last?.tokensOut ?? 0),
    minutes: last
      ? Math.max(0, Math.round(((last.endedAt ?? now) - last.startedAt) / MINUTE_MS))
      : 0,
    files: 0,
    modules: 0,
    waiting: `${index + 1} of ${total}`,
    plan: lines,
    onApproval: later.map((s) => `step ${s.n}: ${s.name}${s.model ? ` (${s.model})` : ""}`),
    feedbackDraft: "",
    ...(file && { file }),
  };
}

/** The dashboard's view of the daemon: counts, meters, tasks, agents, queues and the work log. */
const MERGE_STATUS: Record<MergeState, string> = {
  waiting: "ready · owl merge --queue",
  rebasing: "rebasing",
  checking: "QA running",
  landed: "landed",
  blocked: "blocked",
};

export function buildViewModel(input: BuildInput): ViewModel {
  const { overview, config, events } = input;
  const now = input.now ?? Date.now();
  const home = input.home ?? homedir();
  const tasks = new Map(overview.tasks.map((t) => [t.id, t]));
  const active = overview.tasks.filter((t) => t.state !== "done" && t.state !== "failed");
  const pacer = overview.status.pacer;
  const res = overview.status.resources;

  // Events arrive oldest first, so the last one for a task wins.
  const lastEventAt = new Map(events.map((e) => [e.taskId, e.at]));

  const taskVms = active
    .filter((t) => t.state !== "queued")
    .map((t) => {
      const known = new Set(t.pipelineSteps.map((s) => s.n));
      const lastAt = lastEventAt.get(t.id) ?? t.lastRun?.endedAt ?? t.lastRun?.startedAt;
      return {
        id: t.id,
        slug: t.slug,
        title: t.title.split("\n")[0] ?? t.slug,
        track: t.track,
        step: t.currentStep,
        stepName: t.step?.name ?? t.pipelineSteps.find((s) => s.n === t.currentStep)?.name ?? "",
        skipped: known.size
          ? Array.from({ length: ALL_STEPS }, (_, n) => n).filter((n) => !known.has(n))
          : [],
        who: t.lastRun?.agent ?? "-",
        state: STATE[t.state],
        ...(lastAt !== undefined && { at: stamp(lastAt, now) }),
        ...nextStep(t),
        ...(t.state === "paused" && pacer && pacer.state !== "open"
          ? { note: "usage pacing" }
          : {}),
      };
    });

  const agents: AgentVm[] = active.flatMap((t) => {
    if (!t.lastRun || t.state === "queued") return [];
    const state = STATE[t.state];
    const text =
      t.state === "needs_you"
        ? `${t.approval?.kind ?? "step"} ready · needs you`
        : t.state === "paused"
          ? pacer && pacer.state !== "open"
            ? "paused · usage pacing"
            : "paused"
          : t.title;
    return [
      {
        name: t.lastRun.agent,
        role: t.lastRun.role,
        model: t.lastRun.model,
        task: t.id,
        text,
        state,
        tokens: t.lastRun.tokensIn + t.lastRun.tokensOut,
        minutes:
          t.state === "running"
            ? Math.max(0, Math.round((now - t.lastRun.startedAt) / MINUTE_MS))
            : null,
        source: t.lastRun.source ?? "built-in",
        ...(t.lastRun.routedBecause && { routedBecause: t.lastRun.routedBecause }),
        ...(t.worktree && { worktree: t.worktree }),
        ...(t.branch && { branch: t.branch }),
        ...(t.run?.port && { port: t.run.port }),
      },
    ];
  });

  const waiting = active.filter((t) => t.approval);
  const queued = active.filter((t) => t.state === "queued");
  const queue = queued
    .slice(0, 3)
    .map((t) => ({ title: t.title, waitsFor: waitsFor(t, tasks, overview) }));

  const rows = events
    .map((e) => toWorkLogRow(e, tasks))
    .filter((r): r is WorkLogVm => r !== undefined)
    .reverse()
    .slice(0, MAX_WORK_LOG);

  const dir = overview.repo.root.startsWith(home)
    ? `~${overview.repo.root.slice(home.length)}`
    : overview.repo.root;
  const tokens = overview.tokensToday.in + overview.tokensToday.out;

  return {
    daemon: "on",
    problems: overview.status.library?.problems ?? [],
    repo: {
      dir,
      root: overview.repo.root,
      branch: overview.repo.branch,
      base: config.base,
      mode: overview.status.mode,
      user: overview.repo.user.split(" ")[0] ?? "",
    },
    counts: {
      running: active.filter((t) => t.state === "running").length,
      needsYou: waiting.length,
      paused: active.filter((t) => t.state === "paused").length,
      queued: queued.length,
      doneToday: input.doneToday,
    },
    resources: {
      cpu: { value: res?.cpuAvgPercent ?? 0, cap: config.limits.maxCpu },
      ramGb: {
        value: res?.ramUsedGb ?? 0,
        cap: config.limits.maxRamGb,
        total: res?.ramTotalGb ?? 0,
      },
    },
    usage: {
      percent: pacer?.usagePercent ?? null,
      estimate: false,
      pacing: config.pacing.enabled ? "on" : "off",
      pauseAt: config.pacing.pauseAt,
    },
    tokensToday: {
      total: tokens,
      savedVsAllOpusPercent: overview.tokensToday.savings?.percent ?? null,
      savedTokens: overview.tokensToday.savings?.savedTokens ?? null,
    },
    tasks: taskVms,
    agents,
    needsYou: waiting.map((t) => ({
      agent: t.lastRun?.agent ?? "owlly",
      kind: t.approval?.kind ?? "",
      task: t.id,
      label: `approve ${t.approval?.kind ?? "step"}`,
      detail: `${t.slug} · step ${t.approval?.step ?? t.currentStep}`,
    })),
    approvals: waiting.map((t, i) =>
      approvalVm(t, i, waiting.length, overview.status.mode, now, overview.repo.root),
    ),
    output: {},
    queue,
    queueMore: Math.max(0, queued.length - queue.length),
    mergeQueue: [
      ...(overview.mergeQueue ?? []).map((m) => ({
        branch: m.branch,
        status: MERGE_STATUS[m.state] + (m.state === "blocked" ? ` · ${m.detail}` : ""),
      })),
      ...waiting
        .filter((t) => t.approval?.kind === "push")
        .map((t) => ({ branch: t.branch, status: "✓ checks · push waits" })),
    ],
    workLog: rows,
    workLogTotals: {
      eventsToday: events.length,
      tasks: overview.tasks.length,
      agents: agents.length,
      matching: rows.length,
    },
    startPage: startPage(input, overview, tasks, waiting, queued, agents.length, now),
    detail: input.detail ?? null,
    config: input.rawConfig ?? (input.config as unknown as Record<string, unknown>),
  };
}

function startPage(
  input: BuildInput,
  overview: Overview,
  tasks: Map<number, OverviewTask>,
  waiting: OverviewTask[],
  queued: OverviewTask[],
  agentCount: number,
  now: number,
) {
  const home = input.homeState ?? emptyHome();
  const events = (input.sinceEvents ?? []).filter((e) => e.at > home.lastSeen);
  const name = (id: number | undefined) => (id === undefined ? undefined : tasks.get(id));
  const doneEvents = events.filter((e) => e.type === "task.done");
  const failedEvents = events.filter((e) => e.type === "task.failed");
  const deniedEvents = events.filter((e) => e.type === "run.denied");
  const since = [
    ...doneEvents.map((e) => ({ ok: true, text: name(e.taskId)?.slug ?? "task", note: "done" })),
    ...failedEvents.map((e) => ({
      ok: false,
      text: name(e.taskId)?.slug ?? "task",
      note: String(e.data["reason"] ?? "failed"),
    })),
    ...deniedEvents.map((e) => ({
      ok: false,
      text: `denied ${String(e.data["name"])}`,
      note: name(e.taskId)?.slug ?? "",
    })),
  ].slice(0, 5);
  const failed = overview.tasks.filter((t) => t.state === "failed");
  const pacer = overview.status.pacer;
  const percent = pacer?.usagePercent ?? null;
  const blocked = overview.status.blockedBy ?? null;
  return buildStartPage({
    name: overview.repo.user.split(" ")[0] ?? "",
    now,
    home,
    tasks: overview.tasks.map((t) => ({ title: t.title, slug: t.slug, state: t.state })),
    doneSince: doneEvents.length,
    failedSince: failedEvents.length,
    waiting: waiting.map((t) => ({
      text: `${t.approval?.kind ?? "step"} for ${t.slug}`,
      agent: t.lastRun?.agent ?? "owlly",
    })),
    since,
    status: `Claude usage ${percent === null ? "unknown" : `${percent}%`} · ${agentCount} agents running · ${blocked ? `new runs are held: ${blocked} cap` : "nothing is blocked on the machine."}`,
    branchesReady: waiting.filter((t) => t.approval?.kind === "push").length,
    suggestion: suggest({
      approvals: waiting.map((t) => ({ task: t.id, kind: t.approval?.kind ?? "", slug: t.slug })),
      failed: failed.map((t) => ({ title: t.title, slug: t.slug })),
      queued: queued.length,
      usage: {
        percent,
        pauseAt: input.config.pacing.pauseAt,
        pacing: input.config.pacing.enabled ? "on" : "off",
      },
      blockedBy: blocked,
    }),
  });
}

/** An empty dashboard for when no daemon answers. */
export function offlineModel(cwd: string): ViewModel {
  return {
    ...buildViewModel({
      overview: {
        status: { mode: "gated", counts: {}, agents: 0, pendingApprovals: 0 },
        tasks: [],
        tokensToday: { in: 0, out: 0 },
        repo: { root: cwd, branch: "", user: "" },
      },
      config: {
        base: "",
        limits: { maxCpu: 75, maxRamGb: 12, maxAgents: 8 },
        pacing: { enabled: true, pauseAt: 80 },
      },
      events: [],
      doneToday: 0,
    }),
    daemon: "off",
  };
}
