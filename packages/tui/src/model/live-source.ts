import { execFileSync } from "node:child_process";
import { RpcClient, isDaemonUp, socketPath } from "@nestwork/daemon";
import type { JournalEntry, ModulesReport, Transcript } from "@nestwork/core";
import type { Actions } from "./actions.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CostVm, DetailVm, DiffFileVm, LogPage, LogQuery } from "./types.js";
import { describeReply, emptyHome, readHome, writeHome, type HomeState } from "./start.js";
import {
  WORK_LOG_TYPES,
  buildViewModel,
  offlineModel,
  toWorkLogRow,
  type LiveConfig,
  type Overview,
  type OverviewTask,
} from "./live.js";
import type { DashboardStore } from "./store.js";

const RECONNECT_MS = 2000;
const POLL_MS = 2000;
const REFRESH_DEBOUNCE_MS = 120;
const LOG_TAIL = 60;
const DONE_TAIL = 300;
const OUTPUT_TAIL = 40;
const CHECK_TAIL = 30;
const LOG_PAGE_MAX = 1000;

function outputLine(e: {
  type: string;
  data: Record<string, unknown>;
}): { text: string; ok?: boolean } | undefined {
  const d = e.data;
  if (e.type === "run.message") return { text: String(d["text"] ?? "").split("\n")[0] ?? "" };
  if (d["phase"] === "call")
    return { text: `${String(d["name"])} ${JSON.stringify(d["input"] ?? "").slice(0, 80)}` };
  if (d["phase"] === "denied") return { text: `denied ${String(d["name"])}`, ok: false };
  if (d["phase"] === "result")
    return { text: d["isError"] ? "tool error" : "done", ok: d["isError"] !== true };
  return undefined;
}

function repoRootOf(cwd: string): string {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/** Keeps the dashboard store current from the daemon: events trigger a refresh, a poll covers the meters, and a lost daemon shows as off. */
export class LiveSource {
  private client: RpcClient | undefined;
  private stopped = false;
  private dirty = false;
  private refreshing = false;
  private timer: NodeJS.Timeout | undefined;
  private poll: NodeJS.Timeout | undefined;
  readonly repoRoot: string;
  /** The agent the detail screen shows, or null. */
  private watched: string | null = null;
  private home: HomeState = emptyHome();
  private tasks = new Map<number, OverviewTask>();

  constructor(
    cwd: string,
    private readonly store: DashboardStore,
  ) {
    this.repoRoot = repoRootOf(cwd);
    this.home = readHome(this.repoRoot);
  }

  async start(): Promise<void> {
    this.store.set(offlineModel(this.repoRoot));
    await this.connect();
  }

  stop(): void {
    this.stopped = true;
    // The next start page counts what happened from here.
    writeHome(this.repoRoot, { ...this.home, lastSeen: Date.now() });
    if (this.timer) clearTimeout(this.timer);
    if (this.poll) clearInterval(this.poll);
    this.client?.close();
  }

  private async connect(): Promise<void> {
    while (!this.stopped) {
      const socket = socketPath(this.repoRoot);
      if (await isDaemonUp(socket)) {
        try {
          this.client = await RpcClient.connect(socket);
          this.client.on("event", () => this.schedule());
          await this.client.call("events.subscribe");
          this.poll = setInterval(() => this.schedule(), POLL_MS);
          this.poll.unref();
          await this.refresh();
          // The connection ends when the daemon goes; the next failed call finds out.
          return;
        } catch {
          this.client?.close();
        }
      }
      this.store.set(offlineModel(this.repoRoot));
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS));
    }
  }

  /** Many events in a burst make one refresh. */
  private schedule(): void {
    if (this.stopped) return;
    if (this.refreshing) {
      this.dirty = true;
      return;
    }
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.refresh();
    }, REFRESH_DEBOUNCE_MS);
  }

  private async refresh(): Promise<void> {
    const client = this.client;
    if (!client || this.refreshing) return;
    this.refreshing = true;
    try {
      const [overview, config, log, done, failed, denied] = await Promise.all([
        client.call<Overview>("overview"),
        client.call<LiveConfig>("config.get"),
        client.call<{ events: never[] }>("log.query", {
          types: WORK_LOG_TYPES,
          tail: true,
          limit: LOG_TAIL,
        }),
        client.call<{ events: { at: number }[] }>("log.query", {
          types: ["task.done"],
          tail: true,
          limit: DONE_TAIL,
        }),
        client.call<{ events: never[] }>("log.query", {
          types: ["task.failed"],
          tail: true,
          limit: DONE_TAIL,
        }),
        client.call<{ events: never[] }>("log.query", {
          types: ["run.denied"],
          tail: true,
          limit: DONE_TAIL,
        }),
      ]);
      const midnight = new Date().setHours(0, 0, 0, 0);
      this.tasks = new Map(overview.tasks.map((t) => [t.id, t]));
      const detail = this.watched ? await this.loadDetail(client, overview) : null;
      this.store.set(
        buildViewModel({
          overview,
          config,
          events: log.events,
          doneToday: done.events.filter((e) => e.at >= midnight).length,
          detail,
          homeState: this.home,
          rawConfig: config as unknown as Record<string, unknown>,
          sinceEvents: [...(done.events as never[]), ...failed.events, ...denied.events],
        }),
      );
    } catch {
      this.client?.close();
      this.client = undefined;
      if (this.poll) clearInterval(this.poll);
      this.store.set(offlineModel(this.repoRoot));
      void this.connect();
    } finally {
      this.refreshing = false;
      if (this.dirty) {
        this.dirty = false;
        this.schedule();
      }
    }
  }

  /** Diff, checks and recent output for the watched agent's task. */
  private async loadDetail(client: RpcClient, overview: Overview): Promise<DetailVm | null> {
    const name = this.watched;
    const task = overview.tasks.find((t) => t.lastRun?.agent === name);
    if (!name || !task) return null;
    const [diff, tail, gates, notes] = await Promise.all([
      client.call<{
        files: {
          path: string;
          name: string;
          add: number;
          del: number;
          lines: DiffFileVm["lines"];
        }[];
        totalAdd: number;
        totalDel: number;
      }>("diff.get", { target: task.id }),
      client.call<{ events: { type: string; data: Record<string, unknown> }[] }>("log.query", {
        taskId: task.id,
        types: ["run.message", "run.tool"],
        tail: true,
        limit: OUTPUT_TAIL,
      }),
      client.call<{ events: { data: Record<string, unknown>; type: string }[] }>("log.query", {
        taskId: task.id,
        types: ["gate.passed", "gate.failed"],
        tail: true,
        limit: CHECK_TAIL,
      }),
      client.call<{ entries: JournalEntry[] }>("journal.list", { taskId: task.id }),
    ]);
    const latest = new Map<string, { ok: boolean; text: string }>();
    for (const e of gates.events)
      latest.set(String(e.data["gate"]), {
        ok: e.type === "gate.passed",
        text: String(e.data["command"]),
      });
    return {
      agent: name,
      files: diff.files.map((f) => ({
        name: f.name,
        path: f.path,
        add: f.add,
        del: f.del,
        ...(f.lines && { lines: f.lines }),
      })),
      totalAdd: diff.totalAdd,
      totalDel: diff.totalDel,
      checks: [...latest.values()],
      journal: notes.entries,
      output: tail.events
        .map(outputLine)
        .filter((l): l is { text: string; ok?: boolean } => l !== undefined),
    };
  }

  /** Work-log rows matching the filters, newest first. Text matches the line, the agent or the task id. */
  private async loadLog(query: LogQuery): Promise<LogPage> {
    const client = this.client;
    if (!client) return { rows: [], total: 0 };
    const kinds = query.kinds?.length ? { kinds: query.kinds } : { types: WORK_LOG_TYPES };
    const { events } = await client.call<{ events: never[] }>("log.query", {
      ...kinds,
      tail: true,
      limit: LOG_PAGE_MAX,
    });
    const text = query.text?.trim().toLowerCase();
    const rows = events
      .map((e) => toWorkLogRow(e, this.tasks))
      .filter((r): r is NonNullable<typeof r> => r !== undefined)
      .filter((r) => !query.agent || r.agent === query.agent)
      .filter((r) => !text || `${r.text} ${r.agent} ${r.task ?? ""}`.toLowerCase().includes(text))
      .reverse();
    return { rows: rows.slice(0, query.limit), total: rows.length };
  }

  private async loadCost(days: number): Promise<CostVm> {
    const client = this.client;
    if (!client)
      return { tasks: [], models: [], agents: [], totals: { tokens: 0, tasks: 0, merged: 0 } };
    const cost = await client.call<{
      tasks: { name: string; models: string[]; tokens: number; tries: number; result: string }[];
      models: { name: string; tokens: number }[];
      agents: { name: string; tokens: number }[];
      totals: { tokens: number; tasks: number; merged: number };
    }>("cost.get", { days });
    return cost;
  }

  private exportCsv(name: string, header: string[], rows: string[][]): string {
    const dir = join(this.repoRoot, ".nestwork", "exports");
    mkdirSync(dir, { recursive: true });
    const quote = (cell: string) =>
      /[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
    const file = join(
      dir,
      `${name}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`,
    );
    writeFileSync(file, `${[header, ...rows].map((r) => r.map(quote).join(",")).join("\n")}\n`);
    return file;
  }

  actions(): Actions {
    const call = async (method: string, params: unknown) => {
      if (!this.client) throw new Error("The daemon is not running. Start it with: owl up");
      try {
        await this.client.call(method, params);
      } finally {
        this.schedule();
      }
    };
    return {
      approve: (target) => call("approve", { target }),
      reject: (target, feedback) => call("reject", { target, feedback }),
      pause: (target) => call("pause", { target }),
      resume: (target) => call("resume", { target }),
      enqueue: async (title) => {
        const client = this.client;
        if (!client) throw new Error("The daemon is not running. Start it with: owl up");
        try {
          const task = await client.call<{ id: number; slug: string; track: string }>(
            "run.enqueue",
            { title },
          );
          const overview = await client.call<Overview>("overview");
          const steps = overview.tasks.find((t) => t.id === task.id)?.pipelineSteps ?? [];
          const stops = steps
            .filter((s) => s.gate === "person")
            .map((s) => `step ${s.n} ${s.name}`);
          const reply = { slug: task.slug, track: task.track, stops };
          this.home = { ...this.home, lastRequest: title, reply: describeReply(reply) };
          writeHome(this.repoRoot, this.home);
          return reply;
        } finally {
          this.schedule();
        }
      },
      setMode: (mode) => call("mode.set", { mode }),
      setConfig: (path, value) => call("config.set", { path, value }),
      loadLog: (query) => this.loadLog(query),
      loadCost: (days) => this.loadCost(days),
      loadJournal: async () =>
        (await this.client?.call<{ entries: JournalEntry[] }>("journal.list"))?.entries ?? [],
      verifyNote: (id) => call("journal.verify", { id }),
      removeNote: (id) => call("journal.remove", { id }),
      exportJournal: async () => {
        if (!this.client) throw new Error("The daemon is not running. Start it with: owl up");
        return (await this.client.call<{ file: string }>("journal.export")).file;
      },
      loadTranscript: (kind, ref) =>
        this.client?.call<Transcript>(`run.${kind}`, {
          ...(ref.runId ? { runId: ref.runId } : { target: ref.taskId }),
        }) ?? Promise.resolve(undefined),
      loadModules: () =>
        this.client?.call<ModulesReport>("modules.get") ?? Promise.resolve(undefined),
      exportCsv: (name, header, rows) => Promise.resolve(this.exportCsv(name, header, rows)),
      undo: (target) => call("tasks.undo", { target }),
      watchAgent: (name) => {
        this.watched = name;
        this.schedule();
      },
    };
  }
}
