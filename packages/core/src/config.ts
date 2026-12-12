import { z } from "zod";

export const MODES = ["step", "gated", "night"] as const;
export type Mode = (typeof MODES)[number];

export const DEFAULT_BASE = "origin/main";
export const CONFIG_VERSION = 1;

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
  tokenBudgetPerTask: z.number().int().positive().default(60_000),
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

const look = z.object({
  theme: z.enum(["dark", "light"]).default("dark"),
  mascot: z.boolean().default(true),
  reducedMotion: z.boolean().default(false),
});

const gates = z.object({
  test: z.string().default("pnpm test"),
  lint: z.string().default("pnpm lint"),
  types: z.string().default("pnpm tsc --noEmit"),
});

export const ConfigSchema = z.object({
  version: z.literal(CONFIG_VERSION).default(CONFIG_VERSION),
  base: z.string().min(1).default(DEFAULT_BASE),
  limits: limits.prefault({}),
  pacing: pacing.prefault({}),
  mode: z.enum(MODES).default("gated"),
  git: git.prefault({}),
  longCommands: z.enum(["run", "hand-over"]).default("run"),
  claude: claude.prefault({}),
  look: look.prefault({}),
  gates: gates.prefault({}),
});

export type Config = z.infer<typeof ConfigSchema>;
