import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NESTWORK_DIR } from "@nestwork/core";

// macOS and Linux limit a Unix socket path to roughly 104 bytes.
const MAX_SOCKET_PATH = 100;

export const stateDbPath = (repoRoot: string) => join(repoRoot, NESTWORK_DIR, "state.db");
export const pidPath = (repoRoot: string) => join(repoRoot, NESTWORK_DIR, "daemon.pid");
export const logsDir = (repoRoot: string) => join(repoRoot, NESTWORK_DIR, "logs");
export const daemonLogPath = (repoRoot: string) => join(logsDir(repoRoot), "daemon.log");

/** `.nestwork/daemon.sock`, or a short path in the temp dir when the repo path is too deep. */
export function socketPath(repoRoot: string): string {
  const preferred = join(repoRoot, NESTWORK_DIR, "daemon.sock");
  if (preferred.length <= MAX_SOCKET_PATH) return preferred;
  const id = createHash("sha1").update(repoRoot).digest("hex").slice(0, 12);
  return join(tmpdir(), `nestwork-${id}.sock`);
}
