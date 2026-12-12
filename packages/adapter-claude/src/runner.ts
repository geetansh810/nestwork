import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import { join } from "node:path";
import { buildArgs, type ArgsConfig, type RunOptions } from "./args.js";
import type { AdapterEvent, RunExit } from "./events.js";
import { StreamParser } from "./parser.js";

/** SIGINT first, then SIGTERM if the process has not exited (plan P1.05). */
export const STOP_GRACE_MS = 10_000;

export interface RunnerConfig extends ArgsConfig {
  binary?: string;
  stopGraceMs?: number;
  /** Receives lines the parser skipped, for the daemon's own log. */
  onUnknown?: (reason: string, line: string) => void;
}

export interface RunHandle {
  readonly pid: number | undefined;
  readonly sessionId: string | undefined;
  /** Every event, ending with a `run.exited`. Safe to iterate once. */
  readonly events: AsyncIterable<AdapterEvent>;
  readonly done: Promise<RunExit>;
  /** SIGINT, then SIGTERM after the grace period. Resolves when the process is gone. */
  stop(): Promise<RunExit>;
  /** Stops the run and returns the session id to resume with. */
  pause(): Promise<string | undefined>;
}

class Channel<T> implements AsyncIterable<T> {
  private readonly queue: T[] = [];
  private waiting: ((result: IteratorResult<T>) => void) | undefined;
  private closed = false;

  push(item: T): void {
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = undefined;
      resolve({ value: item, done: false });
    } else {
      this.queue.push(item);
    }
  }

  close(): void {
    this.closed = true;
    this.waiting?.({ value: undefined, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.queue.shift();
        if (item !== undefined) return Promise.resolve({ value: item, done: false });
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => {
          this.waiting = resolve;
        });
      },
    };
  }
}

function openLogs(options: RunOptions): { out?: WriteStream; err?: WriteStream } {
  if (!options.logDir || !options.runId) return {};
  mkdirSync(options.logDir, { recursive: true });
  return {
    out: createWriteStream(join(options.logDir, `${options.runId}.stdout.log`)),
    err: createWriteStream(join(options.logDir, `${options.runId}.stderr.log`)),
  };
}

export class ClaudeRunner {
  constructor(private readonly config: RunnerConfig = {}) {}

  start(options: RunOptions): RunHandle {
    const binary = this.config.binary ?? "claude";
    const child = spawn(binary, buildArgs(options, this.config), {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      // stdin must be closed: otherwise `claude -p` waits for it before starting.
      stdio: ["ignore", "pipe", "pipe"],
    });
    return new Run(child, options, this.config);
  }
}

class Run implements RunHandle {
  readonly events = new Channel<AdapterEvent>();
  readonly done: Promise<RunExit>;

  private readonly parser: StreamParser;
  private buffer = "";
  private exited = false;

  constructor(
    private readonly child: ChildProcess,
    options: RunOptions,
    private readonly config: RunnerConfig,
  ) {
    this.parser = new StreamParser(config.onUnknown ? { onUnknown: config.onUnknown } : {});
    const logs = openLogs(options);

    child.stdout?.on("data", (chunk: Buffer) => {
      logs.out?.write(chunk);
      this.buffer += chunk.toString("utf8");
      const lines = this.buffer.split("\n");
      this.buffer = lines.pop() ?? "";
      for (const line of lines) this.emitLine(line);
    });
    child.stderr?.on("data", (chunk: Buffer) => logs.err?.write(chunk));

    this.done = new Promise<RunExit>((resolve) => {
      let spawnError: Error | undefined;
      child.on("error", (error) => {
        spawnError = error;
      });
      child.on("close", (code, signal) => {
        this.exited = true;
        // A last line without a newline is either a result we can still use, or a torn write.
        if (this.buffer.trim()) this.emitLine(this.buffer);
        const exit: RunExit = {
          exit: code,
          signal,
          sessionId: this.parser.sessionId,
          sawResult: this.parser.sawResult,
          crashed: spawnError !== undefined || !this.parser.sawResult,
        };
        this.events.push({
          type: "run.exited",
          data: {
            exit: code ?? -1,
            signal,
            sessionId: exit.sessionId,
            crashed: exit.crashed,
            ...(spawnError && { error: spawnError.message }),
          },
        });
        this.events.close();
        logs.out?.end();
        logs.err?.end();
        resolve(exit);
      });
    });
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  get sessionId(): string | undefined {
    return this.parser.sessionId;
  }

  stop(): Promise<RunExit> {
    if (this.exited) return this.done;
    this.child.kill("SIGINT");
    const timer = setTimeout(
      () => this.child.kill("SIGTERM"),
      this.config.stopGraceMs ?? STOP_GRACE_MS,
    );
    return this.done.finally(() => clearTimeout(timer));
  }

  async pause(): Promise<string | undefined> {
    const exit = await this.stop();
    return exit.sessionId;
  }

  private emitLine(line: string): void {
    for (const event of this.parser.parse(line)) this.events.push(event);
  }
}
