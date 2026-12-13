import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NESTWORK_DIR } from "@nestwork/core";
import { BUILTIN_PIPELINES } from "@nestwork/library";
import { isMap, isSeq, parse, parseDocument, type YAMLMap } from "yaml";

const GATES_RULE = "Bash(gates)";

interface BuiltinStep {
  name: string;
  role?: string;
  onlyIf?: string;
  allowedTools?: string[];
}

export interface PipelineUpgrade {
  /** Path inside the repo. */
  file: string;
  changes: string[];
  text: string;
}

/** Adds to one step what the built-in step of the same name has gained since the copy was made. */
function upgradeStep(step: YAMLMap, builtin: BuiltinStep): string[] {
  const changes: string[] = [];
  const tools = step.get("allowedTools");
  if (builtin.allowedTools?.includes(GATES_RULE) && isSeq(tools)) {
    if (!(tools.toJSON() as string[]).includes(GATES_RULE)) {
      tools.add(GATES_RULE);
      changes.push(`${builtin.name} can run the repo's checks`);
    }
  }
  if (builtin.onlyIf && !step.has("onlyIf")) {
    step.set("onlyIf", builtin.onlyIf);
    changes.push(`${builtin.name} is skipped when nothing a person sees changes`);
  }
  return changes;
}

/**
 * What the repo's copies of the built-in pipelines are missing. A file is the team's to edit, so
 * nothing is removed or reordered, and only steps that still have their built-in name and role
 * are touched. A file that cannot be read is left for the daemon to report.
 */
export function pipelineUpgrades(repoRoot: string): PipelineUpgrade[] {
  return Object.entries(BUILTIN_PIPELINES).flatMap(([name, builtin]) => {
    const file = join(NESTWORK_DIR, "pipelines", `${name}.yaml`);
    const path = join(repoRoot, file);
    if (!existsSync(path)) return [];
    const doc = parseDocument(readFileSync(path, "utf8"));
    const steps = doc.get("steps");
    if (doc.errors.length || !isSeq(steps)) return [];
    const known = (parse(builtin) as { steps: BuiltinStep[] }).steps;
    const changes = steps.items.flatMap((step) => {
      if (!isMap(step)) return [];
      const match = known.find((k) => k.name === step.get("name") && k.role === step.get("role"));
      return match ? upgradeStep(step, match) : [];
    });
    if (changes.length === 0) return [];
    return [{ file, changes, text: doc.toString({ lineWidth: 0, flowCollectionPadding: false }) }];
  });
}

export function upgradePipelines(repoRoot: string): PipelineUpgrade[] {
  const upgrades = pipelineUpgrades(repoRoot);
  for (const { file, text } of upgrades) writeFileSync(join(repoRoot, file), text);
  return upgrades;
}

export function formatUpgrades(upgrades: PipelineUpgrade[]): string {
  if (upgrades.length === 0) return "The pipelines are up to date.";
  return [
    ...upgrades.flatMap((u) => [`Updated ${u.file}`, ...u.changes.map((c) => `  ${c}`)]),
    "Check the change with git diff, then commit it.",
  ].join("\n");
}
