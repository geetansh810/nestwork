import { z } from "zod";
import { TRACKS, APPROVAL_KINDS } from "@nestwork/core";

export const STEP_KINDS = ["agent", "base", "gates", "push"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export const StepDefSchema = z
  .object({
    n: z.number().int().min(0).max(16),
    name: z.string().min(1),
    kind: z.enum(STEP_KINDS).default("agent"),
    role: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
    /** Which agent CLI does this step; claude when left out. */
    cli: z.enum(["claude", "codex", "gemini"]).optional(),
    /** `ui`: skipped, with its approval, when the requirements end with "UI: no". */
    onlyIf: z.enum(["ui"]).optional(),
    promptFile: z.string().min(1).optional(),
    reads: z.array(z.string()).default([]),
    writes: z.string().min(1).optional(),
    /** `person`: a human approves. The push step asks before it acts; every other step asks after. */
    gate: z.enum(["none", "person"]).default("none"),
    approval: z.enum(APPROVAL_KINDS).optional(),
    /** For a gated step that asks before it acts: the step to reopen when the person rejects. */
    onReject: z.number().int().min(0).max(16).optional(),
    /** For a checks step: the step to reopen, with the failure output, when a check fails. */
    retryStep: z.number().int().min(0).max(16).optional(),
    allowedTools: z.array(z.string()).default([]),
    /** For a checks step: which of the config's gates to run; all of them when left out. */
    checks: z.array(z.string().min(1)).min(1).optional(),
    /** `create`: write the project map into the task when the repo has none; `update`: refresh it after the work. */
    projectMap: z.enum(["create", "update"]).optional(),
    /** A reviewing step: it answers APPROVE, CHANGES_NEEDED or WRONG_REQUIREMENT, and the engine loops back. */
    review: z
      .object({
        /** The step to reopen, with the reviewer's issues, on CHANGES_NEEDED. */
        changesTo: z.number().int().min(0).max(16),
        /** The step to reopen on WRONG_REQUIREMENT; the first step of the pipeline when left out. */
        wrongTo: z.number().int().min(0).max(16).optional(),
        /** How many reviews before the person is asked. */
        max: z.number().int().min(1).max(10).default(3),
      })
      .optional(),
  })
  .superRefine((step, ctx) => {
    if (step.checks && step.kind !== "gates")
      ctx.addIssue({ code: "custom", path: ["checks"], message: "only a gates step has checks" });
    if (step.kind === "agent") {
      const needed =
        step.cli && step.cli !== "claude"
          ? (["role", "promptFile"] as const)
          : (["role", "model", "promptFile"] as const);
      for (const field of needed) {
        if (!step[field])
          ctx.addIssue({ code: "custom", path: [field], message: `required for an agent step` });
      }
    }
  });
export type StepDef = z.output<typeof StepDefSchema>;

export const PipelineSchema = z
  .object({
    name: z.string().min(1),
    track: z.enum(TRACKS),
    steps: z.array(StepDefSchema).min(1),
  })
  .superRefine((pipeline, ctx) => {
    const seen = new Set<number>();
    pipeline.steps.forEach((step, index) => {
      if (seen.has(step.n))
        ctx.addIssue({
          code: "custom",
          path: ["steps", index, "n"],
          message: `step ${step.n} appears twice`,
        });
      seen.add(step.n);
      const previous = pipeline.steps[index - 1];
      if (previous && step.n <= previous.n) {
        ctx.addIssue({
          code: "custom",
          path: ["steps", index, "n"],
          message: "steps must be in increasing order",
        });
      }
      if (
        step.review &&
        !pipeline.steps.some((s) => s.n === step.review?.changesTo && s.n < step.n)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["steps", index, "review", "changesTo"],
          message: `step ${step.review.changesTo} must come before step ${step.n}`,
        });
      }
      for (const field of ["retryStep", "onReject"] as const) {
        const target = step[field];
        if (target !== undefined && !pipeline.steps.some((s) => s.n === target && s.n < step.n)) {
          ctx.addIssue({
            code: "custom",
            path: ["steps", index, field],
            message: `step ${target} must come before step ${step.n}`,
          });
        }
      }
    });
  });
export type Pipeline = z.output<typeof PipelineSchema>;

/** Steps that change files are the ones lean mode applies to. */
export const writesCode = (def: StepDef) =>
  def.kind === "agent" && def.allowedTools.some((t) => t === "Edit" || t === "Write");
