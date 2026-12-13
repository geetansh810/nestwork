import type { Policy } from "@nestwork/core";
import { writesCode, type Pipeline } from "../pipeline/schema.js";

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

/**
 * The pipeline with a person between the plan and the first step that changes files, for work
 * whose text a stranger may have written. One that already stops there is left alone.
 */
export function gateBeforeBuild(pipeline: Pipeline): Pipeline {
  const build = pipeline.steps.findIndex(writesCode);
  if (build < 0) return pipeline;
  const before = pipeline.steps.slice(0, build);
  if (before.some((s) => s.gate === "person")) return pipeline;
  const last = before.findLast((s) => s.kind === "agent");
  if (!last) return pipeline;
  return {
    ...pipeline,
    steps: pipeline.steps.map((s) => (s === last ? { ...s, gate: "person" as const } : s)),
  };
}
