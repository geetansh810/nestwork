import type { EventType, ModulesReport, NestworkEvent } from "@nestwork/core";
import type { EventStore } from "@nestwork/store";
import { listDefinitions, resolveAgent, rolesOf, skillSource } from "./library-lookup.js";
import { modelAlias } from "./models.js";
import { loadPipeline } from "./pipeline/load.js";
import { pluginOverlaps } from "./plugin-overlap.js";
import { savings } from "./routing.js";
import { BUILTIN_PIPELINES, BUILTIN_SKILLS } from "@nestwork/library";

const num = (value: unknown) => (typeof value === "number" ? value : 0);

function libraryCounts(repoRoot: string): ModulesReport["library"] {
  const roles = new Set<string>();
  for (const name of Object.keys(BUILTIN_PIPELINES)) {
    try {
      for (const role of rolesOf(loadPipeline(repoRoot, name).steps)) roles.add(role);
    } catch {
      // A broken pipeline file is reported when a task uses it.
    }
  }
  const sources = [...roles].map((role) => resolveAgent(role, { repoRoot })?.source);
  const count = (source: string) => sources.filter((s) => s === source).length;
  const own = listDefinitions(repoRoot, "skills");
  const skills = new Set([...own.repo, ...own.user, ...Object.keys(BUILTIN_SKILLS)]);
  return {
    repo: count("repo"),
    user: count("user") + count("team"),
    builtin: count("built-in"),
    skills: [...skills].filter((name) => skillSource(name, { repoRoot })).length,
  };
}

export function modulesReport(store: EventStore, repoRoot: string, since: number): ModulesReport {
  const today = (...types: EventType[]): NestworkEvent[] =>
    store.events({ types }).filter((e) => e.at >= since);

  const lean = today("lean.checked");
  const context = today("context.built");
  const latestMap = store.events({ types: ["context.built"] }).at(-1)?.data["files"];
  const runs = store.runs().filter((r) => r.startedAt >= since);
  const byModel = new Map<string, { runs: number; tokens: number }>();
  for (const run of runs) {
    const name = modelAlias(run.model);
    const entry = byModel.get(name) ?? { runs: 0, tokens: 0 };
    entry.runs++;
    entry.tokens += run.tokensIn + run.tokensOut;
    byModel.set(name, entry);
  }
  const models = [...byModel].map(([name, m]) => ({ name, ...m }));

  return {
    lean: {
      duplicates: lean.reduce((n, e) => n + num(e.data["duplicates"]), 0),
      shortcuts: lean.reduce((n, e) => n + num(e.data["shortcuts"]), 0),
    },
    cost: {
      tokens: models.reduce((n, m) => n + m.tokens, 0),
      savedPercent: savings(models).percent,
    },
    map: {
      files: typeof latestMap === "number" ? latestMap : null,
      reused: context.reduce((n, e) => n + num(e.data["summariesReused"]), 0),
    },
    gates: {
      passed: today("gate.passed").length,
      failed: today("gate.failed").length,
      escalated: today("approval.requested").filter(
        (e) => (e.data["approval"] as { kind?: string } | undefined)?.kind === "escalation",
      ).length,
    },
    library: libraryCounts(repoRoot),
    journal: {
      added: today("journal.added").length,
      verified: today("journal.verified").length,
      stale: store.journal().filter((e) => e.stale).length,
    },
    scheduler: {
      models: models.map(({ name, runs: count }) => ({ name, runs: count })),
      pausedForUsage: today("pacer.paused").length,
    },
    overlaps: pluginOverlaps(repoRoot),
  };
}
