import { Daemon, type DaemonOptions } from "./daemon.js";

/** Runs the daemon in this process until it is stopped by RPC or a signal. */
export async function runDaemon(options: DaemonOptions): Promise<Daemon> {
  const daemon = new Daemon(options);
  await daemon.start();
  const shutdown = () => void daemon.stop();
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return daemon;
}
