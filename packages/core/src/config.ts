import { TRACKS } from "./records.js";
import { z } from "zod";

export const MODES = ["step", "gated", "night"] as const;
export type Mode = (typeof MODES)[number];

export const DEFAULT_BASE = "origin/main";
export const CONFIG_VERSION = 1;
/** A full feature track is about a dozen agent runs of roughly 20k tokens each, so this leaves room. */
export const DEFAULT_TOKEN_BUDGET = 400_000;

const limits = z.object({
  maxCpu: z.number().min(1).max(100).default(75),
  maxRamGb: z.number().positive().default(12),
  maxAgents: z.number().int().positive().default(8),
  ports: z
    .string()
    .regex(/^\d+-\d+$/, "expected a range like 3001-3020")
    .default("3001-3020"),
});

const pacing = z.object({
  enabled: z.boolean().default(true),
  pauseAt: z.number().min(1).max(100).default(80),
  nightShift: z
    .string()
    .regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/, "expected a window like 23:00-07:00")
    .default("23:00-07:00"),
  tokenBudgetPerTask: z.number().int().positive().default(DEFAULT_TOKEN_BUDGET),
});

const git = z.object({
  agentCommits: z.boolean().default(true),
  fetchBeforeTask: z.boolean().default(true),
  refetchMinutes: z.number().positive().default(5),
  copyUncommitted: z.boolean().default(true),
});

const claude = z.object({
  binary: z.string().min(1).default("claude"),
  extraArgs: z.array(z.string()).default([]),
});

/** A second agent CLI a pipeline step can ask for. It uses its own sign-in and its own default model. */
const otherCli = (binary: string) =>
  z.object({
    binary: z.string().min(1).default(binary),
    extraArgs: z.array(z.string()).default([]),
    model: z.string().min(1).optional(),
  });

const look = z.object({
  theme: z.enum(["dark", "light"]).default("dark"),
  mascot: z.boolean().default(true),
  reducedMotion: z.boolean().default(false),
});

export const MODEL_TIERS = ["haiku", "sonnet", "opus"] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

const routing = z.object({
  /** `fixed` uses each step's model as written; `auto` lets the router adjust it. */
  mode: z.enum(["auto", "fixed"]).default("auto"),
  /** Failed tries of a step before it moves up a tier. */
  escalateAfter: z.number().int().min(1).max(10).default(2),
  /** The strongest model the router may pick. */
  neverAbove: z.enum(MODEL_TIERS).default("opus"),
  /** The models that may be used at all. An organisation policy can shorten the list. */
  allowed: z
    .array(z.enum(MODEL_TIERS))
    .min(1)
    .default([...MODEL_TIERS]),
  /** Runs of a role and model needed before this repo's own results steer the choice. */
  learnAfterRuns: z.number().int().min(2).max(100).default(5),
});

const lean = z.object({
  /** Steps that write code are told to make the smallest correct change and to reuse before writing. */
  enabled: z.boolean().default(true),
  /** After a build, look for new functions that already exist elsewhere in the repo. */
  reuseCheck: z.boolean().default(true),
});

/** Modules that have no settings of their own, only a switch. */
const modules = z.object({
  /** Built-in agents and skills fill what the repo does not define. */
  library: z.boolean().default(true),
  /** The pipeline's checks steps run the gate commands. */
  qualityGates: z.boolean().default(true),
});

const journal = z.object({
  /** Agents read and write shared notes about the repo. */
  enabled: z.boolean().default(true),
  /** How many entries go into a prompt: a few relevant ones, never the whole journal. */
  maxInPrompt: z.number().int().min(1).max(20).default(5),
});

export const DEFAULT_PROTECTED = [
  ".github/**",
  ".claude/**",
  ".gitlab-ci.yml",
  "**/migrations/**",
  "*.pem",
  ".env*",
  "Dockerfile",
];

const safety = z.object({
  /** Files agents may not change without a person looking. A comma-separated string also works. */
  protected: z
    .preprocess(
      (value) =>
        typeof value === "string"
          ? value
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : value,
      z.array(z.string().min(1)),
    )
    .default(DEFAULT_PROTECTED),
  /** Block a push or merge whose changes look like they hold a secret. */
  secretScan: z.boolean().default(true),
  /** A risk score from here up is high: the merge queue will not land it unasked. */
  highRiskAt: z.number().int().min(1).max(100).default(60),
});

export const PERMISSION_PROFILES = ["full", "tests", "read-only"] as const;
export type PermissionProfile = (typeof PERMISSION_PROFILES)[number];

const DEFAULT_ROLE_PROFILES: Record<string, PermissionProfile> = {
  architect: "read-only",
  "spec-writer": "read-only",
  "ui-designer": "read-only",
  reviewer: "read-only",
  git: "read-only",
  qa: "tests",
};

const permissions = z.object({
  /** What each role may change. A role not listed gets `full`. */
  roles: z
    .record(z.string(), z.enum(PERMISSION_PROFILES))
    .default({})
    .transform((own) => ({ ...DEFAULT_ROLE_PROFILES, ...own })),
  /** Where the `tests` profile may edit. */
  testPaths: z
    .array(z.string().min(1))
    .default([
      "**/*.test.*",
      "**/*.spec.*",
      "**/*_test.*",
      "**/*Test.java",
      "**/*Tests.java",
      "**/test_*.py",
      "**/test/**",
      "**/tests/**",
      "**/__tests__/**",
      "**/e2e/**",
    ]),
});

const context = z.object({
  /** Off stops both the repo map and the file summaries. */
  enabled: z.boolean().default(true),
  /** Put a short map of the repo at the start of every agent prompt. */
  repoMap: z.boolean().default(true),
  /** Summarise the files a plan names, once per file version, so agents do not re-read them. */
  summaries: z.boolean().default(true),
  maxSummaries: z.number().int().min(1).max(100).default(12),
});

const gates = z
  .object({
    test: z.string().default("pnpm test"),
    lint: z.string().default("pnpm lint"),
    types: z.string().default("pnpm tsc --noEmit"),
  })
  // Teams add their own named checks, which a pipeline step can then ask for.
  .catchall(z.string());

const intake = z.object({
  /** Only issues carrying this label are queued: who may label is who may give agents work. */
  label: z.string().min(1).default("owl"),
  track: z.enum(TRACKS).default("quick"),
  limit: z.number().int().min(1).max(100).default(20),
  /** GitHub's CLI, signed in by the developer. */
  gh: z.string().min(1).default("gh"),
});

const organisation = z.object({
  /** Git repo holding the organisation's `policy.yaml`. */
  policy: z.string().min(1).optional(),
});

export const ConfigSchema = z.object({
  version: z.literal(CONFIG_VERSION).default(CONFIG_VERSION),
  base: z.string().min(1).default(DEFAULT_BASE),
  limits: limits.prefault({}),
  pacing: pacing.prefault({}),
  mode: z.enum(MODES).default("gated"),
  /** The most unattended mode that may be chosen, from `step` up to `night`. */
  maxMode: z.enum(MODES).default("night"),
  organisation: organisation.prefault({}),
  intake: intake.prefault({}),
  git: git.prefault({}),
  longCommands: z.enum(["run", "hand-over"]).default("run"),
  claude: claude.prefault({}),
  codex: otherCli("codex").prefault({}),
  gemini: otherCli("gemini").prefault({}),
  look: look.prefault({}),
  gates: gates.prefault({}),
  routing: routing.prefault({}),
  lean: lean.prefault({}),
  context: context.prefault({}),
  modules: modules.prefault({}),
  journal: journal.prefault({}),
  safety: safety.prefault({}),
  permissions: permissions.prefault({}),
});

export type Config = z.infer<typeof ConfigSchema>;
