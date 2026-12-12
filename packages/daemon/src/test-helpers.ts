import { createTempRepo, type TempRepo } from "@nestwork/testkit";
import { ConfigSchema, CONFIG_FILE, NESTWORK_DIR } from "@nestwork/core";
import { stringify } from "yaml";
import { Daemon, type DaemonOptions } from "./daemon.js";
import { RpcClient } from "./rpc-client.js";

export interface Harness {
  repo: TempRepo;
  daemon: Daemon;
  client: RpcClient;
  close(): Promise<void>;
}

export function writeConfig(repo: TempRepo, overrides: Record<string, unknown> = {}): void {
  const config = ConfigSchema.parse({ base: "origin/main", ...overrides });
  repo.write(`${NESTWORK_DIR}/${CONFIG_FILE}`, stringify(config));
}

export async function startHarness(
  options: Partial<DaemonOptions> = {},
  config: Record<string, unknown> = {},
): Promise<Harness> {
  const repo = createTempRepo({ remote: true });
  writeConfig(repo, config);
  const daemon = new Daemon({ repoRoot: repo.dir, ...options });
  await daemon.start();
  const client = await RpcClient.connect(daemon.socket);
  return {
    repo,
    daemon,
    client,
    async close() {
      client.close();
      await daemon.stop();
      repo.cleanup();
    },
  };
}
