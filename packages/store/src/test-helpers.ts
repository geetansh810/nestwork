import type { NestworkEvent, Run } from "@nestwork/core";
import type { NewTask } from "./store.js";

export const sampleTask = (slug = "dark-mode"): NewTask => ({
  slug,
  title: `Task ${slug}`,
  track: "quick",
  pipeline: "quick",
  base: "origin/main @ abc1234",
  branch: `feat/${slug}`,
  worktree: `.nestwork/wt/${slug}`,
  dependsOn: [],
  files: [],
  priority: 0,
  night: false,
});

export const sampleRun = (id: string, taskId: number): Run => ({
  id,
  taskId,
  step: 0,
  agent: "dev-1",
  role: "dev",
  source: "built-in",
  model: "sonnet",
  startedAt: 1,
  tokensIn: 0,
  tokensOut: 0,
  costUsd: 0,
});

export const types = (events: NestworkEvent[]) => events.map((e) => e.type);
