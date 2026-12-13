import { execFileSync } from "node:child_process";
import { journalRepo } from "./journal/capture.js";
import { missingSteps } from "./organisation/pipeline-policy.js";
import { answerApproval } from "./approvals.js";
import { goldenNames, loadGolden } from "./golden/files.js";
import { skillHealth } from "./golden/health.js";
import { goldenSummaries } from "./golden/results.js";
import { listIssues } from "./intake/github.js";
import { exportLearnings } from "./journal/export.js";
import { refreshStale, removeEntry, verifyEntry } from "./journal/journal.js";
import { formatEntries, rankEntries } from "./journal/rank.js";
import { explainRun, findRun, replayRun } from "./replay.js";
import { modulesReport } from "./modules-report.js";
import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { parseDocument } from "yaml";
import {
  EVENT_TYPES,
  MODES,
  TRACKS,
  TASK_STATES,
  configPath,
  logKind,
  parseConfig,
  type Config,
  type EventType,
  type LogKind,
  type NestworkEvent,
  type Task,
  stricterMode,
} from "@nestwork/core";
import type { DaemonContext } from "./context.js";
import { ERR, RpcFailure, appError } from "./rpc-protocol.js";
import type { RpcMethods } from "./rpc-server.js";
import { uniqueSlug } from "./slug.js";
import { modelAlias } from "./models.js";
import { savings, type Savings } from "./routing.js";
export { modelAlias };
import { loadPipeline } from "./pipeline/load.js";
import { summariseDiff } from "./diff.js";

export const DEFAULT_LOG_LIMIT = 200;
export const MAX_LOG_LIMIT = 1000;
export const MAX_BACKLOG = 10_000;

const LOG_KINDS = [
  "test",
  "gate",
  "route",
  "git",
  "run",
  "task",
] as const satisfies readonly LogKind[];
const target = z.union([z.number().int().positive(), z.string().min(1)]);

const schemas = {
  tasksList: z.object({ state: z.enum(TASK_STATES).optional() }).default({}),
  tasksGet: z.object({ target }),
  runRef: z.object({
    runId: z.string().optional(),
    target: z.union([z.number().int(), z.string()]).optional(),
    step: z.number().int().min(0).optional(),
  }),
  golden: z.object({ name: z.string().optional() }).default({}),
  intake: z.object({
    label: z.string().min(1).optional(),
    track: z.enum(TRACKS).optional(),
    dryRun: z.boolean().default(false),
  }),
  journalList: z.object({ taskId: z.number().int().optional() }).default({}),
  journalEntry: z.object({ id: z.number().int().positive() }),
  journalSearch: z.object({ query: z.string(), files: z.array(z.string()).default([]) }),
  cost: z.object({ days: z.number().int().min(1).max(90).default(1) }).default({ days: 1 }),
  enqueue: z.object({
    title: z.string().min(1),
    slug: z.string().min(1).optional(),
    track: z.enum(TRACKS).default("quick"),
    /** Defaults to the pipeline named like the track. */
    pipeline: z.string().min(1).optional(),
    dependsOn: z.array(z.number().int().positive()).default([]),
    files: z.array(z.string()).default([]),
    priority: z.number().int().default(0),
    night: z.boolean().default(false),
    model: z.string().min(1).optional(),
  }),
  decide: z.object({
    target,
    feedback: z.string().optional(),
    by: z.string().default("cli"),
  }),
  taskTarget: z.object({ target }),
  redo: z.object({ target, step: z.number().int().min(0).max(16).optional() }),
  stepMode: z.object({ target, mode: z.enum(MODES).default("step") }),
  mode: z.object({ mode: z.enum(MODES) }),
  configSet: z.object({ path: z.string().min(1), value: z.unknown() }),
  subscribe: z.object({ afterSeq: z.number().int().min(0).optional() }).default({}),
  logQuery: z
    .object({
      afterSeq: z.number().int().min(0).optional(),
      taskId: z.number().int().positive().optional(),
      kinds: z.array(z.enum(LOG_KINDS)).optional(),
      types: z.array(z.enum(EVENT_TYPES)).optional(),
      limit: z.number().int().positive().max(MAX_LOG_LIMIT).default(DEFAULT_LOG_LIMIT),
      tail: z.boolean().default(false),
    })
    .default({ limit: DEFAULT_LOG_LIMIT, tail: false }),
};

function parse<T extends z.ZodType>(schema: T, params: unknown): z.output<T> {
  const result = schema.safeParse(params ?? undefined);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue?.path.join(".") || "params";
  throw new RpcFailure(ERR.invalidParams, `${where}: ${issue?.message ?? "invalid"}`);
}

/** A task by id, slug or the name of an agent that is running on it. */
/** Said at queue time, so the answer arrives before any agent has spent a token. */
function policyRefusal(context: DaemonContext, name: string): string | undefined {
  const policy = context.policy();
  if (!policy?.requiredSteps.length) return undefined;
  return missingSteps(loadPipeline(context.repoRoot, name), policy);
}

export function resolveTask(context: DaemonContext, value: string | number): Task {
  const { store } = context;
  const asNumber =
    typeof value === "number" ? value : /^\d+$/.test(value) ? Number(value) : undefined;
  if (asNumber !== undefined) {
    const task = store.task(asNumber);
    if (task) return task;
  }
  if (typeof value === "string") {
    const bySlug = store.tasks().find((t) => t.slug === value);
    if (bySlug) return bySlug;
    const run = store.runs().find((r) => r.agent === value && r.endedAt === undefined);
    const byAgent = run && store.task(run.taskId);
    if (byAgent) return byAgent;
  }
  throw appError(`No task or agent matches "${value}"`);
}

function backlog(context: DaemonContext, afterSeq: number): NestworkEvent[] {
  return context.store.events({ afterSeq, limit: MAX_BACKLOG });
}

export interface TaskView extends Task {
  /** Step numbers the task's pipeline has; the dashboard draws the rest as skipped. */
  pipelineSteps: {
    n: number;
    name: string;
    role: string | null;
    model: string | null;
    writes: string | null;
    gate: "none" | "person";
  }[];
  lastRun: {
    routedBecause: string | null;
    source: string;
    agent: string;
    role: string;
    model: string;
    tokensIn: number;
    tokensOut: number;
    startedAt: number;
    endedAt: number | null;
  } | null;
  step: { n: number; name: string; status: string } | null;
  /** The run in progress, if any. */
  run: {
    id: string;
    agent: string;
    role: string;
    model: string;
    port: number | null;
    startedAt: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
  } | null;
  approval: { id: number; kind: string; step: number; summary: string; requestedAt: number } | null;
}

/** Each task with what a dashboard row needs: its current step, live run and pending approval. */
export function taskViews(store: DaemonContext["store"], repoRoot?: string): TaskView[] {
  const stepsOf = new Map<string, TaskView["pipelineSteps"]>();
  const pipelineSteps = (name: string): TaskView["pipelineSteps"] => {
    if (!repoRoot) return [];
    if (!stepsOf.has(name)) {
      try {
        stepsOf.set(
          name,
          loadPipeline(repoRoot, name).steps.map((s) => ({
            n: s.n,
            name: s.name,
            role: s.role ?? null,
            model: s.model ?? null,
            writes: s.writes ?? null,
            gate: s.gate,
          })),
        );
      } catch {
        stepsOf.set(name, []);
      }
    }
    return stepsOf.get(name) ?? [];
  };
  const active = new Map(
    store
      .runs()
      .filter((r) => r.endedAt === undefined)
      .map((r) => [r.taskId, r]),
  );
  return store.tasks().map((task) => {
    const step = store.steps(task.id).find((s) => s.n === task.currentStep);
    const run = active.get(task.id);
    const approval = store.approvals({ taskId: task.id, pending: true })[0];
    const last = store.runs(task.id).at(-1);
    return {
      ...task,
      pipelineSteps: pipelineSteps(task.pipeline),
      lastRun: last
        ? {
            source: last.source,
            routedBecause: last.routedBecause ?? null,
            agent: last.agent,
            role: last.role,
            model: last.model,
            tokensIn: last.tokensIn,
            tokensOut: last.tokensOut,
            startedAt: last.startedAt,
            endedAt: last.endedAt ?? null,
          }
        : null,
      step: step ? { n: step.n, name: step.name, status: step.status } : null,
      run: run
        ? {
            id: run.id,
            agent: run.agent,
            role: run.role,
            model: run.model,
            port: run.port ?? null,
            startedAt: run.startedAt,
            tokensIn: run.tokensIn,
            tokensOut: run.tokensOut,
            costUsd: run.costUsd,
          }
        : null,
      approval: approval
        ? {
            id: approval.id,
            kind: approval.kind,
            step: approval.step,
            summary: approval.summary,
            requestedAt: approval.requestedAt,
          }
        : null,
    };
  });
}

export interface CostReport {
  since: number;
  tasks: {
    id: number;
    name: string;
    models: string[];
    tokens: number;
    tries: number;
    result: Task["state"];
  }[];
  models: { name: string; tokens: number }[];
  agents: { name: string; tokens: number }[];
  totals: { tokens: number; tasks: number; merged: number };
  savings: Savings;
}

/** Tokens by task, model and agent for runs that started since `since`, most tokens first. */
export function costSince(store: DaemonContext["store"], since: number): CostReport {
  const byTask = new Map<number, CostReport["tasks"][number]>();
  const byModel = new Map<string, number>();
  const byAgent = new Map<string, number>();
  for (const run of store.runs()) {
    if (run.startedAt < since) continue;
    const tokens = run.tokensIn + run.tokensOut;
    const model = modelAlias(run.model);
    const task = store.task(run.taskId);
    const entry = byTask.get(run.taskId) ?? {
      id: run.taskId,
      name: task?.slug ?? `task ${run.taskId}`,
      models: [],
      tokens: 0,
      tries: 0,
      result: task?.state ?? "queued",
    };
    entry.tokens += tokens;
    entry.tries++;
    if (!entry.models.includes(model)) entry.models.push(model);
    byTask.set(run.taskId, entry);
    byModel.set(model, (byModel.get(model) ?? 0) + tokens);
    byAgent.set(run.agent, (byAgent.get(run.agent) ?? 0) + tokens);
  }
  const sorted = <T extends { tokens: number }>(rows: T[]) =>
    rows.sort((a, b) => b.tokens - a.tokens);
  const tasks = sorted([...byTask.values()]);
  const models = sorted([...byModel].map(([name, tokens]) => ({ name, tokens })));
  return {
    savings: savings(models),
    since,
    tasks,
    models,
    agents: sorted([...byAgent].map(([name, tokens]) => ({ name, tokens }))),
    totals: {
      tokens: tasks.reduce((n, t) => n + t.tokens, 0),
      tasks: tasks.length,
      merged: tasks.filter((t) => t.result === "done").length,
    },
  };
}

export function startOfToday(now = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

/** Tokens used by runs that started since `since`. */
export function tokensSince(
  store: DaemonContext["store"],
  since: number,
): { in: number; out: number } {
  let tokensIn = 0;
  let tokensOut = 0;
  for (const run of store.runs()) {
    if (run.startedAt < since) continue;
    tokensIn += run.tokensIn;
    tokensOut += run.tokensOut;
  }
  return { in: tokensIn, out: tokensOut };
}

const REPO_FACTS_TTL_MS = 5000;
let repoFactsCache:
  { at: number; root: string; value: { root: string; branch: string; user: string } } | undefined;

/** The checkout's branch and the developer's name, for the dashboard header. Cached for a few seconds. */
export function repoFacts(root: string): { root: string; branch: string; user: string } {
  const now = Date.now();
  if (
    repoFactsCache &&
    repoFactsCache.root === root &&
    now - repoFactsCache.at < REPO_FACTS_TTL_MS
  ) {
    return repoFactsCache.value;
  }
  const run = (args: string[]) => {
    try {
      return execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      return "";
    }
  };
  const value = {
    root,
    branch: run(["branch", "--show-current"]) || "HEAD",
    user: run(["config", "user.name"]),
  };
  repoFactsCache = { at: now, root, value };
  return value;
}

const SEARCH_RESULTS = 8;

export function buildMethods(
  context: DaemonContext,
  lifecycle: { pid: number; startedAt: number; services: string[]; stop: () => void },
  setConfig: (config: Config) => void,
): RpcMethods {
  const { store } = context;

  const decide = (decision: "approved" | "rejected") => (params: unknown) => {
    const input = parse(schemas.decide, params);
    const task = resolveTask(context, input.target);
    const approval = store.approvals({ taskId: task.id, pending: true })[0];
    if (!approval) throw appError(`Nothing is waiting on ${task.slug}`);
    answerApproval(store, task, approval, { ...input, decision });
    return {
      approval: store.approvals({ taskId: task.id }).find((a) => a.id === approval.id),
      task: store.task(task.id),
    };
  };

  const askedRun = (params: unknown) => {
    const { runId, target, step } = parse(schemas.runRef, params);
    const task = target === undefined ? undefined : resolveTask(context, target);
    const run = findRun(store, {
      ...(runId && { runId }),
      ...(task && { taskId: task.id }),
      ...(step !== undefined && { step }),
    });
    if (!run) throw appError("No agent run to show for that");
    return run;
  };

  return {
    status: () => {
      const tasks = store.tasks();
      const counts = Object.fromEntries(TASK_STATES.map((s) => [s, 0])) as Record<
        (typeof TASK_STATES)[number],
        number
      >;
      for (const task of tasks) counts[task.state]++;
      return {
        pid: lifecycle.pid,
        startedAt: lifecycle.startedAt,
        repoRoot: context.repoRoot,
        mode: context.mode(),
        counts,
        agents: store.runs().filter((r) => r.endedAt === undefined).length,
        pendingApprovals: store.approvals({ pending: true }).length,
        lastSeq: store.lastSeq(),
        services: lifecycle.services,
      };
    },

    "tasks.list": (params) => store.tasks(parse(schemas.tasksList, params).state),

    "tasks.get": (params) => {
      const task = resolveTask(context, parse(schemas.tasksGet, params).target);
      return {
        task,
        steps: store.steps(task.id),
        runs: store.runs(task.id),
        approvals: store.approvals({ taskId: task.id }),
      };
    },

    "golden.run": (params) => {
      const { name } = parse(schemas.golden, params);
      const names = name ? [name] : goldenNames(context.repoRoot);
      if (names.length === 0) throw appError("No golden tasks yet. See owl golden add.");
      let loaded;
      try {
        loaded = names.map((n) => loadGolden(context.repoRoot, n));
      } catch (error) {
        throw appError(error instanceof Error ? error.message : "cannot read the golden task");
      }
      const queued = loaded.map((golden) => {
        const refused = policyRefusal(context, golden.track);
        if (refused) throw appError(refused);
        return store.queueTask({
          slug: uniqueSlug(`golden-${golden.name}`, new Set(store.tasks().map((t) => t.slug))),
          title: golden.task,
          track: golden.track,
          pipeline: golden.track,
          base: context.config().base,
          branch: "",
          worktree: "",
          dependsOn: [],
          files: [],
          priority: 0,
          night: false,
          golden: golden.name,
        });
      });
      return { queued };
    },

    "golden.list": () => ({ golden: goldenSummaries(store, context.repoRoot) }),

    "health.skills": () => ({ skills: skillHealth(store) }),

    "intake.github": async (params) => {
      const input = parse(schemas.intake, params);
      const config = context.config();
      const label = input.label ?? config.intake.label;
      const track = input.track ?? config.intake.track;
      const found = await listIssues(context.repoRoot, { ...config.intake, label }).catch(
        (error: unknown) => {
          throw appError(error instanceof Error ? error.message : "could not list issues");
        },
      );
      // Queued once, ever: a task that failed or finished is not silently started again.
      const known = new Set(store.tasks().map((t) => t.source?.url));
      const fresh = found.filter((issue) => !known.has(issue.url));
      const skipped = found.filter((issue) => known.has(issue.url)).map((i) => i.number);
      if (input.dryRun) return { found: fresh, queued: [], skipped };
      const refused = fresh.length ? policyRefusal(context, track) : undefined;
      if (refused) throw appError(refused);
      const queued = fresh.map(({ title, ...issue }) =>
        store.queueTask({
          slug: uniqueSlug(
            `issue-${issue.number}-${title}`,
            new Set(store.tasks().map((t) => t.slug)),
          ),
          title: `#${issue.number} ${title}`,
          track,
          pipeline: track,
          base: config.base,
          branch: "",
          worktree: "",
          dependsOn: [],
          files: [],
          priority: 0,
          night: false,
          source: { kind: "github", ...issue },
        }),
      );
      return { found: fresh, queued, skipped };
    },

    "run.enqueue": (params) => {
      const input = parse(schemas.enqueue, params);
      for (const id of input.dependsOn) {
        if (!store.task(id)) throw appError(`Depends on task ${id}, which does not exist`);
      }
      const refused = policyRefusal(context, input.pipeline ?? input.track);
      if (refused) throw appError(refused);
      const slug = uniqueSlug(input.slug ?? input.title, new Set(store.tasks().map((t) => t.slug)));
      return store.queueTask({
        slug,
        title: input.title,
        track: input.track,
        pipeline: input.pipeline ?? input.track,
        base: context.config().base,
        branch: "",
        worktree: "",
        dependsOn: input.dependsOn,
        files: input.files,
        priority: input.priority,
        night: input.night,
        ...(input.model && { model: input.model }),
      });
    },

    approve: decide("approved"),
    reject: decide("rejected"),

    pause: (params) => {
      const task = resolveTask(context, parse(schemas.taskTarget, params).target);
      if (!["queued", "running", "needs_you"].includes(task.state)) {
        throw appError(
          `${task.slug} is ${task.state}; only queued, running or waiting tasks can pause`,
        );
      }
      store.append({
        type: "task.state",
        taskId: task.id,
        data: { state: "paused", from: task.state },
      });
      return store.task(task.id);
    },

    resume: (params) => {
      const task = resolveTask(context, parse(schemas.taskTarget, params).target);
      if (task.state !== "paused") throw appError(`${task.slug} is ${task.state}, not paused`);
      store.append({
        type: "task.state",
        taskId: task.id,
        data: { state: "queued", from: "paused" },
      });
      return store.task(task.id);
    },

    "mode.set": (params) => {
      const { mode } = parse(schemas.mode, params);
      const previous = context.mode();
      const { maxMode } = context.config();
      if (stricterMode(mode, maxMode) !== mode)
        throw appError(`Your organisation allows at most ${maxMode} mode.`);
      if (mode !== previous) store.append({ type: "mode.changed", data: { mode, previous } });
      return { mode, previous };
    },

    "config.get": () => context.config(),

    "config.set": (params) => {
      const { path, value } = parse(schemas.configSet, params);
      const file = configPath(context.repoRoot);
      let text = "";
      try {
        text = readFileSync(file, "utf8");
      } catch {
        // No file yet: the setting becomes the first line of a new one.
      }
      const doc = parseDocument(text);
      doc.setIn(path.split("."), value);
      let next: Config;
      try {
        next = parseConfig(doc.toString(), file);
      } catch (error) {
        throw new RpcFailure(
          ERR.invalidParams,
          error instanceof Error ? error.message : "invalid config",
        );
      }
      writeFileSync(file, doc.toString());
      setConfig(next);
      store.append({ type: "config.changed", data: { path, value } });
      return next;
    },

    "events.subscribe": (params, connection) => {
      const { afterSeq } = parse(schemas.subscribe, params);
      // Backlog and live listener are both synchronous, so no event falls between them.
      const replay = afterSeq === undefined ? [] : backlog(context, afterSeq);
      for (const event of replay) connection.notify("event", event);
      const off = store.subscribe((event) => connection.notify("event", event));
      connection.onClose(off);
      return { lastSeq: store.lastSeq(), replayed: replay.length };
    },

    "log.query": (params) => {
      const query = parse(schemas.logQuery, params);
      const kinds = query.kinds ? new Set<LogKind>(query.kinds) : undefined;
      const types: EventType[] | undefined =
        query.types ?? (kinds ? EVENT_TYPES.filter((t) => kinds.has(logKind(t))) : undefined);
      const events = store.events({
        ...(query.afterSeq !== undefined && { afterSeq: query.afterSeq }),
        ...(query.taskId !== undefined && { taskId: query.taskId }),
        ...(types && { types }),
        limit: query.limit,
        tail: query.tail,
      });
      return { events: events.map((event) => ({ ...event, kind: logKind(event.type) })) };
    },

    "cost.get": (params) => {
      const { days } = parse(schemas.cost, params);
      const since = days === 1 ? startOfToday() : Date.now() - days * 24 * 60 * 60 * 1000;
      return costSince(store, since);
    },

    "run.replay": (params) => replayRun(context.repoRoot, askedRun(params)),

    "run.why": (params) => explainRun(store, context.repoRoot, askedRun(params)),

    "journal.list": async (params) => {
      const { taskId } = parse(schemas.journalList, params);
      await refreshStale(journalRepo(context));
      const entries = store
        .journal()
        .filter((e) => taskId === undefined || e.taskId === taskId)
        .reverse();
      return { entries };
    },

    "journal.verify": async (params) => {
      const { id } = parse(schemas.journalEntry, params);
      const entry = await verifyEntry(journalRepo(context), id, "approved by you");
      if (!entry) throw appError(`No journal entry ${id}`);
      return { id };
    },

    "journal.remove": (params) => {
      const { id } = parse(schemas.journalEntry, params);
      if (!removeEntry(journalRepo(context), id)) throw appError(`No journal entry ${id}`);
      return { id };
    },

    "journal.export": async () => {
      await refreshStale(journalRepo(context));
      try {
        return exportLearnings(context.repoRoot, store.journal());
      } catch (error) {
        throw appError(error instanceof Error ? error.message : "could not export");
      }
    },

    "journal.search": async (params) => {
      const { query, files } = parse(schemas.journalSearch, params);
      await refreshStale(journalRepo(context));
      const found = rankEntries(store.journal(), { text: query, files }, SEARCH_RESULTS);
      return { text: found.length ? formatEntries(found) : "Nothing in the journal about that." };
    },

    "modules.get": () => modulesReport(store, context.repoRoot, startOfToday()),

    "diff.get": async (params) => {
      const task = resolveTask(context, parse(schemas.taskTarget, params).target);
      if (!context.git.getWorktree(task.slug)) return { files: [], totalAdd: 0, totalDel: 0 };
      const { diff, untracked } = await context.git.diffAgainstBase(task.slug);
      return summariseDiff(diff, untracked);
    },

    "tasks.redo": (params) => {
      const input = parse(schemas.redo, params);
      const task = resolveTask(context, input.target);
      if (task.state === "running") throw appError(`${task.slug} is running. Pause it first.`);
      const from = input.step ?? task.currentStep;
      const steps = store.steps(task.id);
      if (!steps.some((s) => s.n === from)) throw appError(`${task.slug} has no step ${from} yet`);
      for (const step of steps.filter((s) => s.n >= from)) {
        store.append({ type: "step.reset", taskId: task.id, data: { n: step.n } });
      }
      for (const approval of store.approvals({ taskId: task.id, pending: true })) {
        store.append({
          type: "approval.given",
          taskId: task.id,
          data: { id: approval.id, decision: "rejected", by: "redo", feedback: "redo" },
        });
      }
      store.append({
        type: "task.state",
        taskId: task.id,
        data: { state: "queued", reason: `redo from step ${from}` },
      });
      return { task: store.task(task.id), from };
    },

    "tasks.step": (params) => {
      const { target: value, mode } = parse(schemas.stepMode, params);
      const task = resolveTask(context, value);
      store.append({ type: "task.mode", taskId: task.id, data: { mode } });
      if (task.state === "paused")
        store.append({
          type: "task.state",
          taskId: task.id,
          data: { state: "queued", from: "paused" },
        });
      return { task: store.task(task.id), mode };
    },

    "tasks.undo": async (params) => {
      const task = resolveTask(context, parse(schemas.taskTarget, params).target);
      if (task.state === "running") throw appError(`${task.slug} is running. Pause it first.`);
      let restoredTo: number | "base";
      try {
        ({ restoredTo } = await context.git.undo(task.slug));
      } catch (error) {
        throw appError(error instanceof Error ? error.message : "undo failed");
      }
      const keep = restoredTo === "base" ? -1 : restoredTo;
      for (const step of store.steps(task.id).filter((s) => s.n > keep)) {
        store.append({ type: "step.reset", taskId: task.id, data: { n: step.n } });
      }
      // An approval for work that no longer exists would only confuse the next reader.
      for (const approval of store.approvals({ taskId: task.id, pending: true })) {
        store.append({
          type: "approval.given",
          taskId: task.id,
          data: { id: approval.id, decision: "rejected", by: "undo", feedback: "undone" },
        });
      }
      store.append({
        type: "task.state",
        taskId: task.id,
        data: { state: "paused", reason: "undo" },
      });
      return { restoredTo, task: store.task(task.id) };
    },

    "daemon.stop": () => {
      setImmediate(lifecycle.stop);
      return { stopping: true };
    },
  };
}
