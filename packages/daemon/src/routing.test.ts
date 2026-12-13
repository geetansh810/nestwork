import { describe, expect, it } from "vitest";
import { ConfigSchema } from "@nestwork/core";
import { COST_WEIGHT, route, savings, type LearnTable, type RouteInput } from "./routing.js";

const config = ConfigSchema.parse({}).routing;
const base: RouteInput = {
  stepModel: "sonnet",
  role: "developer",
  title: "Add a search page",
  plannedFiles: 3,
  priorFailures: 0,
  config,
};
const pick = (extra: Partial<RouteInput> = {}) => route({ ...base, ...extra });

describe("route: the starting tier", () => {
  it("is the step's own model for ordinary work", () => {
    expect(pick()).toEqual({ model: "sonnet", reason: "sonnet: the step's default" });
  });
  it("accepts full model ids", () => {
    expect(pick({ stepModel: "claude-haiku-5-5" }).model).toBe("haiku");
  });
  it("goes a tier down for routine work and a tier up for hard changes", () => {
    expect(pick({ title: "Rename the Button prop" })).toMatchObject({
      model: "haiku",
      reason: "haiku: routine work",
    });
    expect(pick({ title: "Fix a typo in the readme", stepModel: "opus" }).model).toBe("sonnet");
    expect(pick({ title: "Migrate the auth tables" })).toMatchObject({
      model: "opus",
      reason: "opus: a hard change",
    });
    expect(pick({ plannedFiles: 20 }).model).toBe("opus");
  });
});

describe("route: overrides and bounds", () => {
  it("a model set for the task wins over everything", () => {
    expect(
      pick({ taskModel: "haiku", title: "Migrate the auth tables", priorFailures: 9 }),
    ).toEqual({ model: "haiku", reason: "set by you for this task" });
  });
  it("fixed routing and a locked agent keep the step's model", () => {
    expect(pick({ title: "Rename x", config: { ...config, mode: "fixed" } }).model).toBe("sonnet");
    expect(pick({ title: "Rename x", agent: { lock: true } }).reason).toContain("locks its model");
  });
  it("an agent's floor and ceiling hold, and so does neverAbove", () => {
    expect(
      pick({ stepModel: "opus", title: "Rename x", agent: { floor: "sonnet" } }),
    ).toMatchObject({ model: "sonnet" });
    expect(pick({ title: "Migrate the db", agent: { ceiling: "sonnet" } }).reason).toContain(
      "held at the ceiling",
    );
    expect(
      pick({ title: "Migrate the db", config: { ...config, neverAbove: "sonnet" } }).model,
    ).toBe("sonnet");
    expect(pick({ title: "Rename x", agent: { floor: "sonnet" } }).reason).toContain(
      "raised to this agent's floor",
    );
  });
});

describe("route: escalation", () => {
  it("moves up one tier per two failed tries, and says why", () => {
    expect(pick({ priorFailures: 1 }).model).toBe("sonnet");
    expect(pick({ priorFailures: 2 })).toEqual({
      model: "opus",
      reason: "opus: escalated after 2 failed tries",
    });
    expect(pick({ stepModel: "haiku", priorFailures: 4 }).model).toBe("opus");
  });
  it("respects escalateAfter", () => {
    expect(pick({ priorFailures: 1, config: { ...config, escalateAfter: 1 } }).model).toBe("opus");
  });
  it("never goes past the strongest tier", () => {
    expect(pick({ stepModel: "opus", priorFailures: 8 }).model).toBe("opus");
  });
});

describe("route: learning from this repo", () => {
  const table = (role: string, tier: string, runs: number, passes: number): LearnTable => ({
    [role]: { [tier]: { runs, passes } },
  });
  it("uses a cheaper tier that has held up for enough runs", () => {
    const out = pick({ learned: table("developer", "haiku", 10, 10) });
    expect(out).toMatchObject({ model: "haiku" });
    expect(out.reason).toContain("haiku passed 10 of 10 developer runs here");
  });
  it("ignores too few runs, and a tier that did not hold up", () => {
    expect(pick({ learned: table("developer", "haiku", 3, 3) }).model).toBe("sonnet");
    expect(pick({ learned: table("developer", "haiku", 10, 6) }).model).toBe("sonnet");
  });
  it("moves up when the starting tier keeps failing here", () => {
    const out = pick({ learned: table("developer", "sonnet", 10, 3) });
    expect(out.model).toBe("opus");
    expect(out.reason).toContain("sonnet passed only 3 of 10 developer runs here");
  });
});

describe("savings against an all-Opus baseline", () => {
  it("weights each model by its relative price", () => {
    const out = savings([
      { name: "opus", tokens: 100 },
      { name: "claude-sonnet-5-5", tokens: 500 },
      { name: "haiku", tokens: 1000 },
    ]);
    const spent =
      100 * (COST_WEIGHT["opus"] ?? 0) +
      500 * (COST_WEIGHT["sonnet"] ?? 0) +
      1000 * (COST_WEIGHT["haiku"] ?? 0);
    expect(out).toEqual({
      baselineTokens: 1600,
      spentTokens: Math.round(spent),
      savedTokens: Math.round(1600 - spent),
      percent: Math.round(((1600 - spent) / 1600) * 100),
    });
    expect(out.percent).toBeGreaterThan(70);
  });
  it("is zero for all-Opus and null with no tokens", () => {
    expect(savings([{ name: "opus", tokens: 50 }]).percent).toBe(0);
    expect(savings([]).percent).toBeNull();
  });
});
