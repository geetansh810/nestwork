import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { StreamParser } from "@nestwork/adapter-claude";
import { FIXTURES_DIR, FIXTURE_CLI_VERSION } from "@nestwork/testkit";
import { toPacerInput } from "./pacer.js";
import {
  PROBE_BACKOFF_MS,
  RETRY_THRESHOLD,
  RETRY_WINDOW_MS,
  initialModel,
  shouldProbe,
  step,
  type PacerInput,
  type PacerModel,
  type PacerSettings,
  USAGE_STALE_MS,
} from "./state-machine.js";

const settings: PacerSettings = { enabled: true, pauseAt: 80 };
const MINUTE = 60_000;

function run(inputs: PacerInput[], start: PacerModel = initialModel(), config = settings) {
  let model = start;
  const transitions: string[] = [];
  for (const input of inputs) {
    const result = step(model, input, config);
    model = result.model;
    if (result.transition) transitions.push(`${result.transition.from}>${result.transition.to}`);
  }
  return { model, transitions };
}

/** Feeds a recorded fixture through the real parser, then through the pacer's own event mapping. */
function inputsFrom(name: string, startAt = 1_000_000): PacerInput[] {
  const parser = new StreamParser();
  const lines = readFileSync(
    join(FIXTURES_DIR, `claude-${FIXTURE_CLI_VERSION}`, `${name}.jsonl`),
    "utf8",
  )
    .split("\n")
    .filter(Boolean);
  return lines
    .flatMap((line) => parser.parse(line))
    .flatMap((event, i) => toPacerInput({ ...event, at: startAt + i }) ?? []);
}

describe("pacer on recorded fixtures", () => {
  it("stays open on a normal run that reports 48% usage", () => {
    const inputs = inputsFrom("plain");
    expect(inputs[0]).toMatchObject({ kind: "usage", percent: 48 });
    const { model, transitions } = run(inputs);
    expect(model.state).toBe("open");
    expect(transitions).toEqual([]);
    expect(model.usage?.percent).toBe(48);
  });

  it("does not pace on two retries from one run, but does on three across runs", () => {
    const one = run(inputsFrom("synthetic-retry"));
    expect(one.model.state).toBe("open");
    expect(one.model.retries).toHaveLength(2);

    const across = run([
      ...inputsFrom("synthetic-retry", 1_000),
      ...inputsFrom("synthetic-retry", 5_000),
    ]);
    expect(across.model.state).toBe("pacing");
    expect(across.transitions).toEqual(["open>pacing"]);
  });

  it("closes on a usage-limit failure and plans a probe", () => {
    const { model, transitions } = run(inputsFrom("synthetic-usage-limit", 1_000_000));
    expect(model.state).toBe("closed");
    expect(transitions).toEqual(["open>closed"]);
    expect(model.nextProbeAt).toBeGreaterThan(1_000_000);
  });
});

describe("usage thresholds", () => {
  const usage = (percent: number, at = 0): PacerInput => ({ kind: "usage", at, percent });

  it("starts pacing at pauseAt and resumes only well below it", () => {
    const paced = run([usage(79), usage(80)]);
    expect(paced.model.state).toBe("pacing");
    expect(paced.model.reason).toMatch(/80%/);

    expect(run([usage(85), usage(75)]).model.state).toBe("pacing");
    expect(run([usage(85), usage(69)]).transitions).toEqual(["open>pacing", "pacing>open"]);
  });

  it("does not resume while rate-limit retries are recent", () => {
    const { model } = run([
      usage(85, 0),
      ...Array.from({ length: RETRY_THRESHOLD }, (_, i): PacerInput => ({ kind: "retry", at: i })),
      usage(10, 10),
    ]);
    expect(model.state).toBe("pacing");
  });

  it("closes when the plan reports it is rejecting requests, and paces on an unknown status", () => {
    expect(run([{ kind: "usage", at: 0, percent: 50, status: "rejected" }]).model.state).toBe(
      "closed",
    );
    expect(run([{ kind: "usage", at: 0, percent: 50, status: "mystery" }]).model.state).toBe(
      "pacing",
    );
    expect(
      run([{ kind: "usage", at: 0, percent: 50, status: "allowed_warning" }]).model.state,
    ).toBe("open");
  });

  it("does nothing when pacing is switched off", () => {
    const off = { ...settings, enabled: false };
    expect(run([usage(99), { kind: "limit", at: 0 }], initialModel(), off).model.state).toBe(
      "open",
    );
  });
});

describe("retries and ticks", () => {
  it("forgets retries older than the window", () => {
    const retry = (at: number): PacerInput => ({ kind: "retry", at });
    const { model } = run([retry(0), retry(1), retry(RETRY_WINDOW_MS + 10)]);
    expect(model.state).toBe("open");
    expect(model.retries).toHaveLength(1);
  });

  it("ends pacing on a tick once rate limits have stopped", () => {
    const start = run(
      Array.from({ length: RETRY_THRESHOLD }, (_, i): PacerInput => ({ kind: "retry", at: i })),
    ).model;
    expect(start.state).toBe("pacing");
    expect(run([{ kind: "tick", at: 10 }], start).model.state).toBe("pacing");
    expect(run([{ kind: "tick", at: RETRY_WINDOW_MS + 100 }], start).transitions).toEqual([
      "pacing>open",
    ]);
  });
});

describe("closed state and probes", () => {
  const closed = () => run([{ kind: "limit", at: 0 }]).model;

  it("probes after the first back-off, and not before", () => {
    const model = closed();
    expect(shouldProbe(model, (PROBE_BACKOFF_MS[0] ?? 0) - 1)).toBe(false);
    expect(shouldProbe(model, PROBE_BACKOFF_MS[0] ?? 0)).toBe(true);
  });

  it("backs off further after each failed probe, up to a cap", () => {
    let model = closed();
    const delays: number[] = [];
    let now = PROBE_BACKOFF_MS[0] ?? 0;
    for (let i = 0; i < 7; i++) {
      model = step(model, { kind: "probe", at: now, ok: false }, settings).model;
      delays.push((model.nextProbeAt ?? 0) - now);
      now = model.nextProbeAt ?? now;
    }
    expect(delays.slice(0, 5)).toEqual(
      PROBE_BACKOFF_MS.slice(1).concat(PROBE_BACKOFF_MS.at(-1) ?? 0),
    );
    expect(Math.max(...delays)).toBe(60 * MINUTE);
    expect(model.state).toBe("closed");
  });

  it("reopens when a probe succeeds, and starts the back-off over", () => {
    const failed = step(closed(), { kind: "probe", at: 10, ok: false }, settings).model;
    const result = step(failed, { kind: "probe", at: 20, ok: true }, settings);
    expect(result.transition).toMatchObject({ from: "closed", to: "open" });
    expect(result.model).toMatchObject({ state: "open", probeAttempts: 0 });
    expect(result.model.nextProbeAt).toBeUndefined();
  });

  it("probes at the reported reset time when that is sooner than the back-off", () => {
    const resetAt = 2 * MINUTE;
    const model = run([
      { kind: "usage", at: 0, percent: 100, resetsAtMs: resetAt },
      { kind: "limit", at: 1000 },
    ]).model;
    expect(model.nextProbeAt).toBe(resetAt);
  });

  it("a second limit failure does not push the probe further out", () => {
    const first = closed();
    const again = step(first, { kind: "limit", at: 60_000 }, settings).model;
    expect(again.nextProbeAt).toBe(first.nextProbeAt);
  });

  it("reopens when a run reports the plan has room", () => {
    const { transitions } = run([
      { kind: "limit", at: 0 },
      { kind: "usage", at: 5, percent: 20 },
    ]);
    expect(transitions).toEqual(["open>closed", "closed>open"]);
  });
});

describe("a paused queue with no running agents", () => {
  const settings = { enabled: true, pauseAt: 80 };
  const paused = (resetsAtMs?: number) =>
    step(initialModel(), { kind: "usage", at: 0, percent: 94, resetsAtMs }, settings).model;

  it("opens once the reported window has reset", () => {
    const model = paused(1000);
    expect(step(model, { kind: "tick", at: 999 }, settings).model.state).toBe("pacing");
    const after = step(model, { kind: "tick", at: 1000 }, settings);
    expect(after.transition).toMatchObject({ to: "open", reason: "the usage window reset" });
    expect(after.model.usage).toBeUndefined();
  });

  it("does not trust a reading older than the window when no reset time was given", () => {
    const model = paused();
    const tick = (at: number) => step(model, { kind: "tick", at }, settings).model.state;
    expect(tick(USAGE_STALE_MS - 1)).toBe("pacing");
    expect(tick(USAGE_STALE_MS)).toBe("open");
  });
});
