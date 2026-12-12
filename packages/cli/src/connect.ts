import { RpcCallError, RpcClient, isDaemonUp, socketPath } from "@nestwork/daemon";
import { CliError } from "./result.js";
import { findRepoRoot, NotAGitRepoError } from "./commands/init.js";

export interface Session {
  repoRoot: string;
  call<T = unknown>(method: string, params?: unknown): Promise<T>;
  /** Streams notifications named `method` until the connection ends. */
  on(method: string, handler: (params: unknown) => void): void;
  close(): void;
}

/** A connection to this repo's daemon, with its errors turned into sentences. */
export async function connectDaemon(cwd: string): Promise<Session> {
  let repoRoot: string;
  try {
    repoRoot = findRepoRoot(cwd);
  } catch (error) {
    if (error instanceof NotAGitRepoError) throw new CliError(error.message);
    throw error;
  }
  const socket = socketPath(repoRoot);
  if (!(await isDaemonUp(socket)))
    throw new CliError("The daemon is not running. Start it with: owl up");
  const client = await RpcClient.connect(socket);
  return {
    repoRoot,
    call: async <T>(method: string, params?: unknown) => {
      try {
        return await client.call<T>(method, params);
      } catch (error) {
        if (error instanceof RpcCallError) throw new CliError(error.message);
        throw error;
      }
    },
    on: (method, handler) => client.on(method, handler),
    close: () => client.close(),
  };
}

/** Runs `fn` with a daemon connection and always closes it. */
export async function withDaemon<T>(cwd: string, fn: (session: Session) => Promise<T>): Promise<T> {
  const session = await connectDaemon(cwd);
  try {
    return await fn(session);
  } finally {
    session.close();
  }
}
