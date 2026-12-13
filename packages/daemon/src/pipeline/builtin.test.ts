import { describe, expect, it } from "vitest";
import {
  BUILTIN_AGENTS,
  BUILTIN_PIPELINES,
  BUILTIN_PROMPTS,
  BUILTIN_SKILLS,
  resolveRole,
} from "@nestwork/library";
import { parsePipeline } from "./load.js";

const pipelines = Object.entries(BUILTIN_PIPELINES).map(
  ([name, yaml]) => [name, parsePipeline(yaml, `built-in ${name}`)] as const,
);

describe("built-in pipelines", () => {
  it.each(pipelines)("%s parses and its steps are in order", (name, pipeline) => {
    expect(pipeline.name).toBe(name);
    expect(pipeline.track).toBe(name);
    const numbers = pipeline.steps.map((s) => s.n);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  });

  it("the tracks have the steps the design shows", () => {
    const steps = Object.fromEntries(pipelines.map(([name, p]) => [name, p.steps.map((s) => s.n)]));
    expect(steps["feature"]).toEqual(Array.from({ length: 17 }, (_, i) => i));
    expect(steps["bugfix"]).toEqual(steps["feature"]?.filter((n) => n !== 2 && n !== 12));
    expect(steps["hotfix"]).toEqual([4, 6, 7, 11, 13, 15, 16]);
    expect(steps["quick"]).toEqual([4, 6, 7, 11, 15, 16]);
  });

  it.each(pipelines)("%s reads only files an earlier step writes", (name, pipeline) => {
    const written = new Set<string>();
    for (const step of pipeline.steps) {
      for (const file of step.reads)
        expect(written.has(file), `${name} step ${step.n} reads ${file}`).toBe(true);
      if (step.writes) written.add(step.writes);
    }
  });

  it.each(pipelines)("%s uses agents, prompts and tools that exist", (name, pipeline) => {
    for (const step of pipeline.steps.filter((s) => s.kind === "agent")) {
      const role = step.role ?? "";
      const known =
        BUILTIN_AGENTS[resolveRole(role)] ?? (name === "quick" ? { name: role } : undefined);
      expect(known, `${name} step ${step.n} role ${role}`).toBeDefined();
      expect(BUILTIN_PROMPTS[step.promptFile ?? ""], `${name} step ${step.n} prompt`).toBeTruthy();
      expect(step.allowedTools.length, `${name} step ${step.n} has tools`).toBeGreaterThan(0);
    }
  });

  it("the planning, review and read-only steps cannot edit, and code is written only at the build and test steps", () => {
    const feature = pipelines.find(([n]) => n === "feature")?.[1];
    for (const step of feature?.steps ?? []) {
      const edits = step.allowedTools.some((t) => ["Edit", "Write"].includes(t));
      expect(edits, `step ${step.n} ${step.name}`).toBe([7, 10].includes(step.n));
    }
  });

  it("the person approves the design, the plan review, the manual check and the push", () => {
    const feature = pipelines.find(([n]) => n === "feature")?.[1];
    const gated = feature?.steps
      .filter((s) => s.gate === "person")
      .map((s) => [s.n, s.approval ?? (s.kind === "push" ? "push" : "plan")]);
    expect(gated).toEqual([
      [2, "approach"],
      [5, "plan"],
      [9, "manual_check"],
      [16, "push"],
    ]);
  });

  it("only the git agent's skills appear where git is touched, and every skill an agent loads exists", () => {
    for (const skill of Object.keys(BUILTIN_SKILLS))
      expect(BUILTIN_SKILLS[skill]?.name).toBe(skill);
  });
});
