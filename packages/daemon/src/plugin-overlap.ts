import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PluginOverlap } from "@nestwork/core";

const OVERLAPPING: { pattern: RegExp; module: PluginOverlap["module"] }[] = [
  { pattern: /ponytail/i, module: "lean" },
];

/**
 * Only the repo's committed settings are read: agent runs load project settings alone, so a
 * plugin installed for the developer's own use never doubles up with a module.
 */
export function pluginOverlaps(repoRoot: string): PluginOverlap[] {
  let enabled: Record<string, unknown>;
  try {
    const text = readFileSync(join(repoRoot, ".claude", "settings.json"), "utf8");
    enabled =
      (JSON.parse(text) as { enabledPlugins?: Record<string, unknown> }).enabledPlugins ?? {};
  } catch {
    return [];
  }
  return Object.entries(enabled)
    .filter(([, on]) => on !== false)
    .flatMap(([plugin]) =>
      OVERLAPPING.filter((o) => o.pattern.test(plugin)).map((o) => ({ module: o.module, plugin })),
    );
}

export const leanActive = (repoRoot: string, enabled: boolean): boolean =>
  enabled && !pluginOverlaps(repoRoot).some((o) => o.module === "lean");
