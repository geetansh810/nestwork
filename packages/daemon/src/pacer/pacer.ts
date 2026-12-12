import type { NestworkEvent, Task } from "@nestwork/core";
import type { DaemonContext, DaemonService, ServiceFactory } from "../context.js";
import { claudeProbe, type Probe } from "./probe.js";
import { inNightWindow, minutesUntilOpen, parseNightWindow } from "./night-window.js";
import {
  initialModel,
  shouldProbe,
  step,
  type PacerInput,
  type PacerModel,
  type Transition,
} from "./state-machine.js";

export const PACER_TICK_MS = 30_000;
const PERCENT = 100;
const MS_PER_SECOND = 1000;

export interface PacerOptions {
  probe?: Probe;
  tickMs?: number;
  now?: () => number;
}

export class PacerService implements DaemonService {
  readonly name = "pacer";
  private model: PacerModel = initialModel();
  private context: DaemonContext | undefined;
  private probe: Probe | undefined;
  private probing = false;
  private unsubscribe: (() => void) | undefined;
  private timer: NodeJS.Timeout | undefined;
  private readonly now: () => number;

  constructor(private readonly options: PacerOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  start(context: DaemonContext): void {
    this.context = context;
    this.probe = this.options.probe ?? claudeProbe(context.repoRoot, context.config);
    this.restore(context);

    context.gates.push((task) => this.allows(task));
    this.unsubscribe = context.store.subscribe((event) => this.onEvent(event));
    this.timer = setInterval(() => void this.tick(), this.options.tickMs ?? PACER_TICK_MS);
    this.timer.unref();
  }

  stop(): Promise<void> {
    this.unsubscribe?.();
    if (this.timer) clearInterval(this.timer);
    return Promise.resolve();
  }

  get state(): PacerModel {
    return this.model;
  }

  statusFields(): Record<string, unknown> {
    return { pacer: this.describe() };
  }

  methods() {
    return { "pacer.get": () => this.describe() };
  }

  /** Whether the scheduler may start this task now. Running tasks are never affected. */
  allows(task: Task): boolean {
    const config = this.context?.config();
    if (!config) return true;
    if (config.pacing.enabled && this.model.state !== "open") return false;
    if (task.night)
      return inNightWindow(parseNightWindow(config.pacing.nightShift), new Date(this.now()));
    return true;
  }

  describe(): Record<string, unknown> {
    const config = this.context?.config();
    const window = config ? parseNightWindow(config.pacing.nightShift) : undefined;
    const now = new Date(this.now());
    return {
      enabled: config?.pacing.enabled ?? true,
      state: this.model.state,
      reason: this.model.reason ?? null,
      // The CLI reports plan utilisation itself, so this is a reading, not our estimate.
      usagePercent: this.model.usage ? Math.round(this.model.usage.percent) : null,
      usageSource: this.model.usage ? "reported by claude" : "no signal yet",
      resetsAt: this.model.usage?.resetsAtMs ?? null,
      nextProbeAt: this.model.nextProbeAt ?? null,
      nightShift: window && {
        window: config?.pacing.nightShift,
        open: inNightWindow(window, now),
        opensInMinutes: minutesUntilOpen(window, now),
      },
    };
  }

  /** Rebuilds the state after a restart from the pacer's own events and the last usage report. */
  private restore(context: DaemonContext): void {
    const { store } = context;
    const last = store.events({ types: ["pacer.paused", "pacer.resumed"] }).at(-1);
    if (last?.type === "pacer.paused") {
      this.model = {
        ...initialModel(),
        state: last.data["state"] === "closed" ? "closed" : "pacing",
        reason: String(last.data["reason"] ?? ""),
        ...(typeof last.data["nextProbeAt"] === "number" && {
          nextProbeAt: last.data["nextProbeAt"],
        }),
      };
    }
    const usage = store.latest("run.usage");
    if (usage)
      this.model.usage = usageFrom(usage.data, usage.at) ??
        this.model.usage ?? { percent: 0, at: usage.at };
  }

  private onEvent(event: NestworkEvent): void {
    // Stamped with our own clock so ticks and events share one time base.
    const input = toPacerInput({ ...event, at: this.now() });
    if (input) this.feed(input);
  }

  private feed(input: PacerInput): void {
    const config = this.context?.config();
    if (!config) return;
    const { model, transition } = step(this.model, input, {
      enabled: config.pacing.enabled,
      pauseAt: config.pacing.pauseAt,
    });
    this.model = model;
    if (transition) this.record(transition);
  }

  private record(transition: Transition): void {
    const store = this.context?.store;
    if (!store) return;
    this.context?.log(`pacer: ${transition.from} -> ${transition.to} (${transition.reason})`);
    store.append(
      transition.to === "open"
        ? { type: "pacer.resumed", data: { state: "open", reason: transition.reason } }
        : {
            type: "pacer.paused",
            data: {
              state: transition.to,
              reason: transition.reason,
              usage: this.model.usage?.percent ?? null,
              nextProbeAt: this.model.nextProbeAt ?? null,
            },
          },
    );
  }

  /** Time passes: pacing can end, and a closed pacer may be due a probe run. */
  async tick(): Promise<void> {
    const now = this.now();
    this.feed({ kind: "tick", at: now });
    if (!this.probing && this.probe && shouldProbe(this.model, now)) {
      this.probing = true;
      try {
        const ok = await this.probe();
        this.context?.store.append({ type: "pacer.probe", data: { ok } });
        this.feed({ kind: "probe", at: this.now(), ok });
      } catch (error) {
        this.context?.log(`pacer probe failed: ${String(error)}`);
        this.feed({ kind: "probe", at: this.now(), ok: false });
      } finally {
        this.probing = false;
      }
    }
  }
}

/** What a stored event means to the pacer, if anything. */
export function toPacerInput(
  event: Pick<NestworkEvent, "type" | "at" | "data">,
): PacerInput | undefined {
  const { at, data } = event;
  if (event.type === "run.usage") {
    const usage = usageFrom(data, at);
    if (!usage) return undefined;
    return {
      kind: "usage",
      at,
      percent: usage.percent,
      status: typeof data["status"] === "string" ? data["status"] : undefined,
      resetsAtMs: usage.resetsAtMs,
    };
  }
  if (event.type === "run.retry" && data["error"] === "rate_limit") return { kind: "retry", at };
  if (event.type === "run.result" && data["usageLimit"] === true) return { kind: "limit", at };
  return undefined;
}

function usageFrom(
  data: Record<string, unknown>,
  at: number,
): { percent: number; at: number; resetsAtMs?: number } | undefined {
  const windows = [data["fiveHour"], data["sevenDay"]].filter(
    (v): v is number => typeof v === "number",
  );
  if (windows.length === 0) return undefined;
  const resetsAt =
    typeof data["resetsAt"] === "number" ? data["resetsAt"] * MS_PER_SECOND : undefined;
  return {
    percent: Math.max(...windows) * PERCENT,
    at,
    ...(resetsAt !== undefined && { resetsAtMs: resetsAt }),
  };
}

export function pacerService(options: PacerOptions = {}): ServiceFactory {
  return () => new PacerService(options);
}
