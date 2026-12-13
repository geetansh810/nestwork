import type { Policy } from "@nestwork/core";
import type { Pipeline } from "../pipeline/schema.js";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Why the organisation will not allow this pipeline, or undefined when it will. */
export function missingSteps(pipeline: Pipeline, policy: Policy | undefined): string | undefined {
  const missing = (policy?.requiredSteps ?? []).filter(
    (name) => !pipeline.steps.some((s) => same(s.name, name)),
  );
  return missing.length
    ? `Your organisation requires ${missing.map((m) => `"${m}"`).join(", ")}, which the ${pipeline.name} pipeline does not have.`
    : undefined;
}

/** The same pipeline with a person's gate on every step the organisation names. */
export function withPersonGates(pipeline: Pipeline, policy: Policy | undefined): Pipeline {
  const names = policy?.personSteps ?? [];
  if (names.length === 0) return pipeline;
  return {
    ...pipeline,
    steps: pipeline.steps.map((step) =>
      names.some((n) => same(step.name, n)) ? { ...step, gate: "person" as const } : step,
    ),
  };
}
