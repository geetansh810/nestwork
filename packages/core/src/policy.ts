import { parse } from "yaml";
import { z } from "zod";
import {
  MODEL_TIERS,
  MODES,
  PERMISSION_PROFILES,
  type Config,
  type Mode,
  type ModelTier,
  type PermissionProfile,
} from "./config.js";

export const POLICY_FILE = "policy.yaml";

/**
 * An organisation's limits. Unknown keys are refused: a misspelt rule that was silently
 * ignored would look enforced and not be.
 */
export const PolicySchema = z
  .object({
    version: z.literal(1).default(1),
    maxMode: z.enum(MODES).optional(),
    allowedModels: z.array(z.enum(MODEL_TIERS)).min(1).optional(),
    tokenBudgetPerTask: z.number().int().positive().optional(),
    pauseAt: z.number().min(1).max(100).optional(),
    /** Step names every pipeline must have, e.g. `code review`. */
    requiredSteps: z.array(z.string().min(1)).default([]),
    /** Step names that always wait for a person. */
    personSteps: z.array(z.string().min(1)).default([]),
    protected: z.array(z.string().min(1)).default([]),
    secretScan: z.boolean().optional(),
    highRiskAt: z.number().int().min(1).max(100).optional(),
    roles: z.record(z.string(), z.enum(PERMISSION_PROFILES)).default({}),
    /** Git repo of shared agents and skills. */
    registry: z.string().min(1).optional(),
    /** Git repo that receives one file per approval. */
    audit: z.string().min(1).optional(),
  })
  .strict();

export type Policy = z.output<typeof PolicySchema>;

export class PolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PolicyError";
  }
}

export function parsePolicy(text: string): Policy {
  let value: unknown;
  try {
    value = parse(text) ?? {};
  } catch (error) {
    throw new PolicyError(`${POLICY_FILE}: ${String(error).split("\n")[0]}`);
  }
  const result = PolicySchema.safeParse(value);
  if (result.success) return result.data;
  throw new PolicyError(
    result.error.issues
      .map((i) => `${POLICY_FILE}: ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n"),
  );
}

/** From most to least supervised. */
const MODE_ORDER: readonly Mode[] = ["step", "gated", "night"];
export const stricterMode = (a: Mode, b: Mode): Mode =>
  MODE_ORDER.indexOf(a) <= MODE_ORDER.indexOf(b) ? a : b;

const PROFILE_ORDER: readonly PermissionProfile[] = ["read-only", "tests", "full"];
const stricterProfile = (a: PermissionProfile, b: PermissionProfile) =>
  PROFILE_ORDER.indexOf(a) <= PROFILE_ORDER.indexOf(b) ? a : b;

const least = (own: number, limit: number | undefined) =>
  limit === undefined ? own : Math.min(own, limit);

/** The repo's config with the organisation's limits on top. Nothing here can loosen a rule. */
export function applyPolicy(config: Config, policy: Policy | undefined): Config {
  if (!policy) return config;
  const maxMode = stricterMode(config.maxMode, policy.maxMode ?? config.maxMode);
  const both = config.routing.allowed.filter((m) => policy.allowedModels?.includes(m) ?? true);
  const roles = { ...config.permissions.roles };
  for (const [role, profile] of Object.entries(policy.roles)) {
    roles[role] = stricterProfile(roles[role] ?? "full", profile);
  }
  return {
    ...config,
    maxMode,
    mode: stricterMode(config.mode, maxMode),
    routing: {
      ...config.routing,
      // With nothing in common the organisation's list stands.
      allowed: both.length ? both : (policy.allowedModels ?? config.routing.allowed),
    },
    pacing: {
      ...config.pacing,
      enabled: config.pacing.enabled || policy.pauseAt !== undefined,
      pauseAt: least(config.pacing.pauseAt, policy.pauseAt),
      tokenBudgetPerTask: least(config.pacing.tokenBudgetPerTask, policy.tokenBudgetPerTask),
    },
    safety: {
      protected: [...new Set([...config.safety.protected, ...policy.protected])],
      secretScan: config.safety.secretScan || Boolean(policy.secretScan),
      highRiskAt: least(config.safety.highRiskAt, policy.highRiskAt),
    },
    permissions: { ...config.permissions, roles },
  };
}

/** The strongest allowed model no stronger than the one asked for, else the weakest allowed. */
export function allowedModel(model: ModelTier, allowed: readonly ModelTier[]): ModelTier {
  const rank = (m: ModelTier) => MODEL_TIERS.indexOf(m);
  const sorted = [...allowed].sort((a, b) => rank(a) - rank(b));
  return sorted.filter((m) => rank(m) <= rank(model)).at(-1) ?? sorted[0] ?? model;
}
