export const RETRY_THRESHOLD = 3;
export const RETRY_WINDOW_MS = 5 * 60_000;
/** Usage must fall this many points under `pauseAt` before pacing ends, so it does not flap. */
export const RESUME_MARGIN_POINTS = 10;
/** A reading with no reset time is out of date after the shorter of the plan's windows. */
export const USAGE_STALE_MS = 5 * 60 * 60_000;
export const PROBE_BACKOFF_MS = [5, 10, 20, 40, 60].map((minutes) => minutes * 60_000);

export type PacerState = "open" | "pacing" | "closed";

export interface Usage {
  /** The larger of the 5-hour and 7-day windows, 0 to 100. */
  percent: number;
  at: number;
  resetsAtMs?: number | undefined;
}

export interface PacerModel {
  state: PacerState;
  usage?: Usage;
  /** Times of recent rate-limit retries, newest last. */
  retries: number[];
  reason?: string;
  probeAttempts: number;
  nextProbeAt?: number;
}

export type PacerInput =
  | {
      kind: "usage";
      at: number;
      percent: number;
      status?: string | undefined;
      resetsAtMs?: number | undefined;
    }
  | { kind: "retry"; at: number }
  | { kind: "limit"; at: number }
  | { kind: "probe"; at: number; ok: boolean }
  | { kind: "tick"; at: number };

export interface PacerSettings {
  enabled: boolean;
  pauseAt: number;
}

export interface Transition {
  from: PacerState;
  to: PacerState;
  reason: string;
}

export const initialModel = (): PacerModel => ({ state: "open", retries: [], probeAttempts: 0 });

const probeDelay = (attempts: number) =>
  PROBE_BACKOFF_MS[Math.min(attempts, PROBE_BACKOFF_MS.length - 1)] ?? PROBE_BACKOFF_MS[0] ?? 0;

/** Statuses the CLI reports while the plan still has room. */
const OK_STATUSES = new Set(["allowed", "allowed_warning"]);

function pruneRetries(retries: number[], now: number): number[] {
  return retries.filter((at) => now - at <= RETRY_WINDOW_MS);
}

/**
 * The pacer's whole behaviour as a pure function, so it can be tested with
 * recorded fixtures and no clock.
 *
 *   open    runs start
 *   pacing  new runs wait, running ones continue
 *   closed  limit reached; new runs wait, one small probe run tries on a back-off
 */
export function step(
  model: PacerModel,
  input: PacerInput,
  settings: PacerSettings,
): { model: PacerModel; transition?: Transition } {
  let next: PacerModel = { ...model, retries: pruneRetries(model.retries, input.at) };
  const move = (to: PacerState, reason: string): { model: PacerModel; transition?: Transition } => {
    if (to === next.state)
      return { model: { ...next, reason: to === "open" ? undefined : reason } as PacerModel };
    const reopened = to === "open";
    next = {
      ...next,
      state: to,
      reason,
      ...(reopened && { probeAttempts: 0, retries: [] }),
    };
    if (reopened) delete next.nextProbeAt;
    return { model: next, transition: { from: model.state, to, reason } };
  };

  if (!settings.enabled) return move("open", "pacing is off");

  switch (input.kind) {
    case "usage": {
      next.usage = { percent: input.percent, at: input.at, resetsAtMs: input.resetsAtMs };
      if (input.status && !OK_STATUSES.has(input.status)) {
        return /reject|exceed|limit/i.test(input.status)
          ? closeAt(next, input.at, `plan ${input.status}`, move)
          : move(next.state === "closed" ? "closed" : "pacing", `plan status ${input.status}`);
      }
      const resumeBelow = settings.pauseAt - RESUME_MARGIN_POINTS;
      if (input.percent >= settings.pauseAt) {
        if (next.state === "open")
          return move("pacing", `usage ${Math.round(input.percent)}% reached ${settings.pauseAt}%`);
        return { model: next };
      }
      // A report from a run that is still going, saying the plan has room, beats our guess.
      if (next.state !== "open" && input.percent < resumeBelow && next.retries.length === 0) {
        return move("open", `usage ${Math.round(input.percent)}%`);
      }
      return { model: next };
    }
    case "retry": {
      next.retries = [...next.retries, input.at];
      if (next.state === "open" && next.retries.length >= RETRY_THRESHOLD) {
        return move("pacing", `${next.retries.length} rate-limit retries in 5 minutes`);
      }
      return { model: next };
    }
    case "limit":
      return closeAt(next, input.at, "usage limit reached", move);
    case "probe":
      if (input.ok) return move("open", "probe run succeeded");
      next.probeAttempts += 1;
      next.nextProbeAt = input.at + probeDelay(next.probeAttempts);
      return { model: next };
    case "tick": {
      // Only runs report usage, so a paused queue never hears that the window moved on.
      const expired =
        next.usage !== undefined &&
        input.at >= (next.usage.resetsAtMs ?? next.usage.at + USAGE_STALE_MS);
      if (expired) delete next.usage;
      if (next.state === "pacing" && next.retries.length === 0) {
        const quiet =
          next.usage === undefined || next.usage.percent < settings.pauseAt - RESUME_MARGIN_POINTS;
        if (quiet)
          return move("open", expired ? "the usage window reset" : "rate limits have stopped");
      }
      return { model: next };
    }
  }
}

function closeAt(
  model: PacerModel,
  at: number,
  reason: string,
  move: (to: PacerState, reason: string) => { model: PacerModel; transition?: Transition },
): { model: PacerModel; transition?: Transition } {
  const result = move("closed", reason);
  // Already closed: a second failure must not push the next probe further out.
  if (!result.transition && model.nextProbeAt !== undefined) return result;
  const resetsAt = model.usage?.resetsAtMs;
  const backoff = at + probeDelay(result.model.probeAttempts);
  result.model.nextProbeAt =
    resetsAt !== undefined && resetsAt > at ? Math.min(resetsAt, backoff) : backoff;
  return result;
}

export const shouldProbe = (model: PacerModel, now: number): boolean =>
  model.state === "closed" && model.nextProbeAt !== undefined && now >= model.nextProbeAt;
