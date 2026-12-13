import {
  Daemon,
  PipelineExecutor,
  pipelineService,
  schedulerService,
  type ResourceSources,
} from "@nestwork/daemon";
import { ConfigSchema, CONFIG_FILE, NESTWORK_DIR } from "@nestwork/core";
import { FAKE_CLAUDE, createTempRepo, type TempRepo } from "@nestwork/testkit";
import { BUILTIN_PIPELINES } from "@nestwork/library";
import { stringify } from "yaml";

export interface CliHarness {
  repo: TempRepo;
  daemon: Daemon;
  /** The repo path, as the commands see it. */
  cwd: string;
  close(): Promise<void>;
}

/** Same readings every run, so status output can be snapshotted. */
const steadySources: ResourceSources = {
  now: Date.now,
  cpuTimes: () => ({ idle: 90, total: 100 }),
  memory: () => Promise.resolve({ usedGb: 3, totalGb: 16 }),
  usage: () => Promise.resolve(new Map()),
  tree: (pid) => Promise.resolve([pid]),
  cores: 8,
};

export function writeRepoConfig(repo: TempRepo, extra: Record<string, unknown> = {}): void {
  const config = ConfigSchema.parse({
    base: "origin/main",
    claude: { binary: FAKE_CLAUDE },
    gates: { test: "true", lint: "true", types: "true" },
    ...extra,
  });
  repo.write(`${NESTWORK_DIR}/${CONFIG_FILE}`, stringify(config));
  for (const [name, yaml] of Object.entries(BUILTIN_PIPELINES))
    repo.write(`${NESTWORK_DIR}/pipelines/${name}.yaml`, yaml);
}

export async function startCliHarness(extra: Record<string, unknown> = {}): Promise<CliHarness> {
  const repo = createTempRepo({ remote: true });
  writeRepoConfig(repo, extra);
  const daemon = new Daemon({
    repoRoot: repo.dir,
    services: [
      pipelineService(),
      schedulerService({
        executor: new PipelineExecutor(),
        sources: steadySources,
        spacingMs: 0,
        sampleMs: 100,
      }),
    ],
  });
  await daemon.start();
  return {
    repo,
    daemon,
    cwd: repo.dir,
    async close() {
      await daemon.stop();
      repo.cleanup();
    },
  };
}
