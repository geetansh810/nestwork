/** A plugin in the repo that does a module's job, so Nestwork leaves the job to it. */
export interface PluginOverlap {
  module: "lean";
  plugin: string;
}

/** What each module did today, for the modules page. */
export interface ModulesReport {
  lean: { duplicates: number; shortcuts: number };
  cost: { tokens: number; savedPercent: number | null };
  map: { files: number | null; reused: number };
  gates: { passed: number; failed: number; escalated: number };
  journal: { added: number; verified: number; stale: number };
  library: { repo: number; user: number; builtin: number; skills: number };
  scheduler: { models: { name: string; runs: number }[]; pausedForUsage: number };
  overlaps: PluginOverlap[];
}
