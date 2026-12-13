import { describe, expect, it } from "vitest";
import { ConfigSchema } from "./config.js";
import { allowedModel, applyPolicy, parsePolicy } from "./policy.js";

const strict = parsePolicy(`
maxMode: gated
allowedModels: [sonnet]
tokenBudgetPerTask: 1000
protected: [deploy/**]
highRiskAt: 30
roles: { developer: tests }
`);

describe("applyPolicy", () => {
  it("tightens every rule the organisation sets", () => {
    const config = applyPolicy(ConfigSchema.parse({ mode: "night" }), strict);
    expect(config).toMatchObject({ mode: "gated", maxMode: "gated" });
    expect(config.routing.allowed).toEqual(["sonnet"]);
    expect(config.pacing.tokenBudgetPerTask).toBe(1000);
    expect(config.safety.protected).toEqual(expect.arrayContaining([".env*", "deploy/**"]));
    expect(config.safety.highRiskAt).toBe(30);
    expect(config.permissions.roles["developer"]).toBe("tests");
  });

  it("never loosens what a repo has made stricter", () => {
    const own = ConfigSchema.parse({
      mode: "step",
      pacing: { tokenBudgetPerTask: 500, pauseAt: 50 },
      safety: { highRiskAt: 10 },
      permissions: { roles: { developer: "read-only" } },
    });
    const loose = parsePolicy(
      "maxMode: night\ntokenBudgetPerTask: 9999999\npauseAt: 99\nhighRiskAt: 90\nsecretScan: false\nroles: { developer: full }",
    );
    expect(applyPolicy(own, loose)).toEqual(own);
  });

  it("refuses a rule it does not know", () => {
    expect(() => parsePolicy("maxmode: gated")).toThrow("maxmode");
  });

  it("picks an allowed model near the one asked for", () => {
    expect(allowedModel("opus", ["haiku", "sonnet"])).toBe("sonnet");
    expect(allowedModel("haiku", ["sonnet", "opus"])).toBe("sonnet");
    expect(allowedModel("sonnet", ["sonnet"])).toBe("sonnet");
  });
});
