import type { Config, ModelTier } from "@nestwork/core";
import { MODEL_TIERS } from "@nestwork/core";
import type { EventStore } from "@nestwork/store";
import { modelAlias } from "./models.js";

/** Relative price of a token on each model, with Opus as 1. Used only for the savings figure. */
export const COST_WEIGHT: Record<string, number> = { opus: 1, fable: 1, sonnet: 0.2, haiku: 0.07 };
const GOOD_PASS_RATE = 0.9;
const POOR_PASS_RATE = 0.5;

const ROUTINE = /\b(rename|typo|comment|docs?|readme|format|formatting|lint|bump|version)\b/i;
const HARD =
  /\b(architecture|redesign|migrat\w*|security|auth\w*|refactor\w*|concurren\w*|race condition)\b/i;
const MANY_FILES = 12;

export interface AgentBounds {
  floor?: ModelTier | undefined;
  ceiling?: ModelTier | undefined;
  lock?: boolean | undefined;
}

export interface RouteInput {
  /** The model the pipeline step names. */
  stepModel: string;
  role: string;
  title: string;
  plannedFiles: number;
  /** Tries of this step that already failed or were sent back. */
  priorFailures: number;
  agent?: AgentBounds | undefined;
  /** A model the person set for this task: it wins over everything. */
  taskModel?: string | undefined;
  config: Config["routing"];
  learned?: LearnTable | undefined;
}

export interface Route {
  model: ModelTier;
  /** One short sentence for the work log and the agent screen. */
  reason: string;
}

const tierOf = (model: string): ModelTier => {
  const alias = modelAlias(model);
  return (MODEL_TIERS as readonly string[]).includes(alias) ? (alias as ModelTier) : "opus";
};
const clamp = (index: number) => Math.max(0, Math.min(MODEL_TIERS.length - 1, index));
const indexOf = (tier: ModelTier) => MODEL_TIERS.indexOf(tier);

/** Per role and tier: how many runs, and how many held up (their work was not sent back). */
export type LearnTable = Record<string, Record<string, { runs: number; passes: number }>>;

/** This repo's own results, read from the event log: nothing is stored separately. */
export function learnTable(store: EventStore): LearnTable {
  const resets = new Map<number, { n: number; at: number }[]>();
  for (const e of store.events({ types: ["step.reset"] })) {
    if (e.taskId === undefined) continue;
    resets.set(e.taskId, [...(resets.get(e.taskId) ?? []), { n: e.data["n"] as number, at: e.at }]);
  }
  const table: LearnTable = {};
  for (const run of store.runs()) {
    if (run.endedAt === undefined) continue;
    const sentBack = (resets.get(run.taskId) ?? []).some(
      (r) => r.n <= run.step && r.at > run.startedAt,
    );
    const ok = run.exit === 0 && !sentBack;
    const cell = ((table[run.role] ??= {})[tierOf(run.model)] ??= { runs: 0, passes: 0 });
    cell.runs++;
    if (ok) cell.passes++;
  }
  return table;
}

/** The cheapest tier this repo's results say does the job, once there is enough to go on. */
function learnedTier(
  role: string,
  table: LearnTable | undefined,
  min: number,
): { tier: ModelTier; why: string } | undefined {
  const cells = table?.[role];
  if (!cells) return undefined;
  for (const tier of MODEL_TIERS) {
    const cell = cells[tier];
    if (cell && cell.runs >= min && cell.passes / cell.runs >= GOOD_PASS_RATE) {
      return { tier, why: `${tier} passed ${cell.passes} of ${cell.runs} ${role} runs here` };
    }
  }
  return undefined;
}

export function route(input: RouteInput): Route {
  const start = tierOf(input.stepModel);
  if (input.taskModel)
    return { model: tierOf(input.taskModel), reason: `set by you for this task` };
  if (input.config.mode === "fixed")
    return { model: start, reason: `${start} as the step says (routing is fixed)` };
  if (input.agent?.lock)
    return { model: start, reason: `${start}: this agent's file locks its model` };

  const notes: string[] = [];
  let index = indexOf(start);

  // Rate the task with cheap signals.
  if (ROUTINE.test(input.title)) {
    index -= 1;
    notes.push("routine work");
  } else if (HARD.test(input.title) || input.plannedFiles > MANY_FILES) {
    index += 1;
    notes.push("a hard change");
  }

  // This repo's own results.
  const learned = learnedTier(input.role, input.learned, input.config.learnAfterRuns);
  if (learned && learned.tier !== MODEL_TIERS[index]) {
    const cheaper = indexOf(learned.tier) < index;
    if (cheaper) {
      index = indexOf(learned.tier);
      notes.push(learned.why);
    }
  }
  const startCell = input.learned?.[input.role]?.[MODEL_TIERS[clamp(index)] ?? "sonnet"];
  if (
    startCell &&
    startCell.runs >= input.config.learnAfterRuns &&
    startCell.passes / startCell.runs < POOR_PASS_RATE
  ) {
    index += 1;
    notes.push(
      `${MODEL_TIERS[clamp(index - 1)]} passed only ${startCell.passes} of ${startCell.runs} ${input.role} runs here`,
    );
  }

  // Failures move it up, one tier per `escalateAfter`, with the failure attached to the prompt.
  const steps = Math.floor(input.priorFailures / input.config.escalateAfter);
  if (steps > 0) {
    index += steps;
    notes.push(
      `escalated after ${input.priorFailures} failed ${input.priorFailures === 1 ? "try" : "tries"}`,
    );
  }

  // Bounds: the agent's own, then the repo-wide ceiling.
  const floor = input.agent?.floor ? indexOf(input.agent.floor) : 0;
  const ceiling = Math.min(
    input.agent?.ceiling ? indexOf(input.agent.ceiling) : MODEL_TIERS.length - 1,
    indexOf(input.config.neverAbove),
  );
  const bounded = Math.max(floor, Math.min(ceiling, clamp(index)));
  if (bounded !== clamp(index))
    notes.push(bounded > clamp(index) ? "raised to this agent's floor" : "held at the ceiling");

  const model = MODEL_TIERS[bounded] ?? start;
  return {
    model,
    reason: notes.length ? `${model}: ${notes.join(", ")}` : `${model}: the step's default`,
  };
}

export interface Savings {
  /** Tokens counted as if every one had been Opus. */
  baselineTokens: number;
  /** What was actually spent, in the same Opus-equivalent tokens. */
  spentTokens: number;
  savedTokens: number;
  /** Whole percent, or null with no tokens yet. */
  percent: number | null;
}

/** Savings against running everything on Opus: weighted by the relative price of each model. */
export function savings(byModel: readonly { name: string; tokens: number }[]): Savings {
  let baseline = 0;
  let spent = 0;
  for (const { name, tokens } of byModel) {
    baseline += tokens;
    spent += tokens * (COST_WEIGHT[modelAlias(name)] ?? 1);
  }
  const saved = Math.round(baseline - spent);
  return {
    baselineTokens: baseline,
    spentTokens: Math.round(spent),
    savedTokens: saved,
    percent: baseline === 0 ? null : Math.round((saved / baseline) * 100),
  };
}
