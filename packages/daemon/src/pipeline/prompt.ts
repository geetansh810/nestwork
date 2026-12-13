import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Task } from "@nestwork/core";
import type { StepDef } from "./schema.js";

/** The user message for an agent step: the task, the files the step reads, and any feedback to act on. */
export function buildPrompt(
  task: Task,
  step: StepDef,
  dir: string,
  feedback?: string,
  prefix?: string,
): string {
  // Stable context first, then what is specific to this task: the stable part can be cached.
  const parts = [...(prefix ? [prefix.trim()] : []), `# Task\n${task.title}`];
  for (const file of step.reads) {
    const path = join(dir, file);
    if (existsSync(path)) parts.push(`# ${file}\n${readFileSync(path, "utf8").trim()}`);
  }
  if (feedback) parts.push(`# Feedback to address\n${feedback.trim()}`);
  return parts.join("\n\n");
}

/** Appended to the system prompt: the step's role text, plus where its output goes. */
export function buildSystemAddition(promptText: string, step: StepDef): string {
  const where = step.writes
    ? `\n\nYour final message is saved as ${step.writes} and read by the next step. Make it complete.`
    : "";
  return `${promptText.trim()}${where}`;
}
