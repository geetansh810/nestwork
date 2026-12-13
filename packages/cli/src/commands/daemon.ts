import { CliError } from "../result.js";
import { spawn } from "node:child_process";
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  RpcClient,
  daemonLogPath,
  defaultServices,
  isDaemonUp,
  runDaemon,
  socketPath,
  type ConfigOverrides,
} from "@nestwork/daemon";
import { findRepoRoot } from "./init.js";

export const STARTUP_TIMEOUT_MS = 10_000;
export const STOP_TIMEOUT_MS = 30_000;
const POLL_MS = 100;

export interface UpOptions {
  maxCpu?: string;
  maxRam?: string;
  maxAgents?: string;
  pace?: string;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `75%` or `75` to 75. */
export function parsePercent(value: string): number {
  const number = Number(value.replace(/%$/, ""));
  if (!Number.isFinite(number) || number <= 0 || number > 100) {
    throw new UsageError(`--max-cpu expects a percentage like 75%, got "${value}"`);
  }
  return number;
}

/** `12G`, `12GB` or `12` to 12 (gigabytes). */
export function parseGigabytes(value: string): number {
  const number = Number(value.replace(/g(b|ib)?$/i, ""));
  if (!Number.isFinite(number) || number <= 0) {
    throw new UsageError(`--max-ram expects a size like 12G, got "${value}"`);
  }
  return number;
}

export function toOverrides(options: UpOptions): ConfigOverrides {
  const overrides: ConfigOverrides = {};
  if (options.maxCpu) overrides.maxCpu = parsePercent(options.maxCpu);
  if (options.maxRam) overrides.maxRamGb = parseGigabytes(options.maxRam);
  if (options.maxAgents) {
    const agents = Number(options.maxAgents);
    if (!Number.isInteger(agents) || agents < 1)
      throw new UsageError("--max-agents expects a whole number");
    overrides.maxAgents = agents;
  }
  if (options.pace) {
    if (options.pace !== "claude" && options.pace !== "off")
      throw new UsageError('--pace expects "claude" or "off"');
    overrides.pacingEnabled = options.pace === "claude";
  }
  return overrides;
}

export interface UpReport {
  repoRoot: string;
  started: boolean;
  pid: number;
  socket: string;
}

/** Starts the daemon detached and waits until it answers. */
const START_FAILED = "daemon failed to start: ";

export async function runUp(
  cwd: string,
  options: UpOptions,
  entry = process.argv[1],
): Promise<UpReport> {
  const repoRoot = findRepoRoot(cwd);
  const socket = socketPath(repoRoot);
  toOverrides(options);

  if (await isDaemonUp(socket))
    return { repoRoot, started: false, pid: await daemonPid(socket), socket };
  if (!entry) throw new Error("Cannot find the owl entry point to start the daemon");

  const log = daemonLogPath(repoRoot);
  mkdirSync(dirname(log), { recursive: true });
  const fd = openSync(log, "a");
  const logged = fstatSync(fd).size;
  const args = [entry, "__daemon", "--repo", repoRoot];
  for (const [flag, value] of Object.entries(options))
    if (value) args.push(`--${toKebab(flag)}`, value);
  const child = spawn(process.execPath, args, { detached: true, stdio: ["ignore", fd, fd] });
  child.unref();
  closeSync(fd);
  let exited = false;
  child.once("exit", () => (exited = true));

  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (!(await isDaemonUp(socket))) {
    if (exited) {
      const reason = readFileSync(log).subarray(logged).toString().split(START_FAILED)[1];
      throw new CliError(`The daemon did not start: ${reason?.split("\n")[0] ?? `see ${log}`}`);
    }
    if (Date.now() > deadline) throw new Error(`The daemon did not start in time. See ${log}`);
    await sleep(POLL_MS);
  }
  return { repoRoot, started: true, pid: await daemonPid(socket), socket };
}

const toKebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

async function daemonPid(socket: string): Promise<number> {
  const client = await RpcClient.connect(socket);
  try {
    return (await client.call<{ pid: number }>("status")).pid;
  } finally {
    client.close();
  }
}

export interface DownReport {
  repoRoot: string;
  stopped: boolean;
}

/** Asks the daemon to pause its runs and exit, then waits for it to go. */
export async function runDown(cwd: string): Promise<DownReport> {
  const repoRoot = findRepoRoot(cwd);
  const socket = socketPath(repoRoot);
  if (!(await isDaemonUp(socket))) return { repoRoot, stopped: false };

  const client = await RpcClient.connect(socket);
  try {
    await client.call("daemon.stop");
  } finally {
    client.close();
  }
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (await isDaemonUp(socket)) {
    if (Date.now() > deadline)
      throw new Error("The daemon is still stopping. Check .nestwork/logs/daemon.log");
    await sleep(POLL_MS);
  }
  return { repoRoot, stopped: true };
}

/** The detached process behind `owl up`: runs until stopped. */
export async function runDaemonProcess(repoRoot: string, options: UpOptions): Promise<void> {
  const log = (message: string) => process.stdout.write(`${new Date().toISOString()} ${message}\n`);
  try {
    const daemon = await runDaemon({
      repoRoot,
      overrides: toOverrides(options),
      services: defaultServices(),
      log,
    });
    await daemon.stopped;
  } catch (error) {
    // `owl up` reads this line back, so the person sees why without opening the log.
    log(`${START_FAILED}${error instanceof Error ? error.message.replace(/\n/g, " ") : error}`);
    process.exitCode = 1;
  }
}
