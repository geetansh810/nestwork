import type { Task } from "@nestwork/core";
import type { DaemonContext, DaemonService, ServiceFactory } from "../context.js";
import { pickNext, roomForAnother, type Blocked, type Candidate } from "./admission.js";
import { DirectExecutor } from "./direct-executor.js";
import type { Executor } from "./executor.js";
import {
  ResourceMonitor,
  SAMPLE_INTERVAL_MS,
  systemSources,
  type ResourceSnapshot,
  type ResourceSources,
} from "./resources.js";

/** A new agent is only admitted once the last one has had time to show up in the CPU numbers. */
export const ADMISSION_SPACING_MS = SAMPLE_INTERVAL_MS;

export interface SchedulerOptions {
  executor?: Executor;
  sources?: ResourceSources;
  spacingMs?: number;
  sampleMs?: number;
  /** Extra start conditions, e.g. the usage pacer or the night-shift window. */
  allow?: (task: Task) => boolean;
  now?: () => number;
}

export class SchedulerService implements DaemonService {
  readonly name = "scheduler";
  private context: DaemonContext | undefined;
  private monitor: ResourceMonitor | undefined;
  private unsubscribe: (() => void) | undefined;
  private readonly inflight = new Map<number, Promise<void>>();
  private readonly executor: Executor;
  private readonly now: () => number;
  private nextAdmitAt = 0;
  private wake: NodeJS.Timeout | undefined;
  private kicked = false;
  private stopped = false;
  private blocked: Blocked | undefined;

  constructor(private readonly options: SchedulerOptions = {}) {
    this.executor = options.executor ?? new DirectExecutor();
    this.now = options.now ?? Date.now;
  }

  async start(context: DaemonContext): Promise<void> {
    this.context = context;
    this.monitor = new ResourceMonitor(
      () =>
        context.store
          .runs()
          .filter((r) => r.endedAt === undefined && r.pid !== undefined)
          .map((r) => ({ runId: r.id, taskId: r.taskId, pid: r.pid ?? 0 })),
      () => context.config().limits,
      this.options.sources ?? systemSources,
      () => this.kick(),
    );
    await this.monitor.sample();
    this.monitor.start(this.options.sampleMs);

    this.unsubscribe = context.store.subscribe((event) => {
      if (
        event.type === "task.state" &&
        event.data["state"] === "paused" &&
        event.taskId !== undefined
      ) {
        if (this.inflight.has(event.taskId)) void this.executor.pause(event.taskId);
      }
      if (
        [
          "task.queued",
          "task.state",
          "task.done",
          "task.failed",
          "config.changed",
          "pacer.resumed",
        ].includes(event.type)
      ) {
        this.kick();
      }
    });
    this.kick();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.unsubscribe?.();
    this.monitor?.stop();
    if (this.wake) clearTimeout(this.wake);
    await this.executor.stopAll();
    await Promise.allSettled([...this.inflight.values()]);
  }

  statusFields(): Record<string, unknown> {
    return { blockedBy: this.blocked ?? null, resources: this.monitor?.snapshot() };
  }

  methods() {
    return { "resources.get": (): ResourceSnapshot | undefined => this.monitor?.snapshot() };
  }

  /** Runs one admission pass soon; many calls in the same tick make one pass. */
  kick(): void {
    if (this.kicked || this.stopped) return;
    this.kicked = true;
    queueMicrotask(() => {
      this.kicked = false;
      this.admit();
    });
  }

  private admit(): void {
    const context = this.context;
    const monitor = this.monitor;
    if (!context || !monitor || this.stopped) return;
    const { store } = context;

    for (;;) {
      const now = this.now();
      if (now < this.nextAdmitAt) {
        this.wakeAt(this.nextAdmitAt - now);
        return;
      }
      const snapshot = monitor.snapshot();
      const room = roomForAnother(
        {
          runningAgents: this.inflight.size,
          cpuAvgPercent: snapshot.cpuAvgPercent,
          ramUsedGb: snapshot.ramUsedGb,
        },
        context.config().limits,
      );
      this.blocked = room.ok ? undefined : room.reason;
      if (!room.ok) return;

      const all = new Map(store.tasks().map((t) => [t.id, t]));
      // A launched task stays `queued` in the store until its executor writes `task.started`.
      const candidates: Candidate[] = store
        .tasks("queued")
        .filter((task) => !this.inflight.has(task.id))
        .map((task) => ({ task, queuedSince: this.queuedSince(task, store) }));
      const running = [...this.inflight.keys()].flatMap((id) => all.get(id) ?? []);
      const next = pickNext(candidates, {
        now,
        running,
        all,
        allow: (task) =>
          (this.options.allow?.(task) ?? true) && context.gates.every((gate) => gate(task)),
      });
      if (!next) return;

      this.launch(next, context);
      this.nextAdmitAt = now + (this.options.spacingMs ?? ADMISSION_SPACING_MS);
    }
  }

  private launch(task: Task, context: DaemonContext): void {
    const done = this.executor
      .execute(task, context)
      .catch((error: unknown) => {
        context.log(`${task.slug}: executor failed: ${String(error)}`);
        context.store.append({
          type: "task.failed",
          taskId: task.id,
          data: { reason: error instanceof Error ? error.message : String(error) },
        });
      })
      .finally(() => {
        this.inflight.delete(task.id);
        this.kick();
      });
    this.inflight.set(task.id, done);
  }

  private wakeAt(delayMs: number): void {
    if (this.wake) return;
    this.wake = setTimeout(() => {
      this.wake = undefined;
      this.kick();
    }, delayMs);
    this.wake.unref();
  }

  /** When the task last entered the queue: its `task.queued`, or the latest return to `queued`. */
  private queuedSince(task: Task, store: DaemonContext["store"]): number {
    const events = store.events({ taskId: task.id, types: ["task.queued", "task.state"] });
    const entered = events
      .filter((e) => e.type === "task.queued" || e.data["state"] === "queued")
      .at(-1);
    return entered?.at ?? this.now();
  }
}

export function schedulerService(options: SchedulerOptions = {}): ServiceFactory {
  return () => new SchedulerService(options);
}
