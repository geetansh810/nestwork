import { describe, expect, it } from "vitest";
import { parsePolicy } from "@nestwork/core";
import { BUILTIN_PIPELINES } from "@nestwork/library";
import { parsePipeline } from "../pipeline/load.js";
import { missingSteps, withPersonGates } from "./pipeline-policy.js";

const quick = parsePipeline(BUILTIN_PIPELINES["quick"] ?? "", "quick");

describe("pipeline rules", () => {
  it("adds a person's gate to the steps named, and leaves the others", () => {
    const policy = parsePolicy("personSteps: [Build]");
    const gated = withPersonGates(quick, policy);
    expect(gated.steps.find((s) => s.name === "build")?.gate).toBe("person");
    expect(gated.steps.find((s) => s.name === "summary")?.gate).toBe("none");
    expect(withPersonGates(quick, undefined)).toBe(quick);
  });

  it("names every required step a pipeline lacks", () => {
    const policy = parsePolicy("requiredSteps: [code review, hygiene, build]");
    expect(missingSteps(quick, policy)).toBe(
      'Your organisation requires "code review", "hygiene", which the quick pipeline does not have.',
    );
  });
});
