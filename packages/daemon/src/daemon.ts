import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  NESTWORK_DIR,
  applyPolicy,
  loadConfig,
  stricterMode,
  type Config,
  type Mode,
} from "@nestwork/core";
import { loadOrganisation, type Organisation } from "./organisation/organisation.js";
import { mergeItems } from "./merge/queue.js";
import { GitManager, PortAllocator } from "@nestwork/git";
import { EventStore } from "@nestwork/store";
import type { DaemonContext, DaemonService, ServiceFactory } from "./context.js";
import {
  buildMethods,
  costSince,
  repoFacts,
  startOfToday,
  taskViews,
  tokensSince,
} from "./methods.js";
import { pidPath, socketPath, stateDbPath } from "./paths.js";
import { recover, isAlive, type RecoveryReport } from "./recover.js";
import { isDaemonUp } from "./rpc-client.js";
import { RpcServer } from "./rpc-server.js";

export interface ConfigOverrides {
  maxCpu?: number;
  maxRamGb?: number;
  maxAgents?: number;
  pacingEnabled?: boolean;
}

export interface DaemonOptions {
  repoRoot: string;
  /** Session-only settings from `owl up` flags; not written to config.yaml. */
  overrides?: ConfigOverrides;
  services?: ServiceFactory[];
  log?: (message: string) => void;
}

export class DaemonAlreadyRunningError extends Error {
  constructor(readonly pid: number | undefined) {
    super(`A Nestwork daemon is already running for this repo${pid ? ` (pid ${pid})` : ""}`);
    this.name = "DaemonAlreadyRunningError";
  }
}

function applyOverrides(config: Config, overrides: ConfigOverrides = {}): Config {
  return {
    ...config,
    limits: {
      ...config.limits,
      ...(overrides.maxCpu !== undefined && { maxCpu: overrides.maxCpu }),
      ...(overrides.maxRamGb !== undefined && { maxRamGb: overrides.maxRamGb }),
      ...(overrides.maxAgents !== undefined && { maxAgents: overrides.maxAgents }),
    },
    pacing: {
      ...config.pacing,
      ...(overrides.pacingEnabled !== undefined && { enabled: overrides.pacingEnabled }),
    },
  };
}

export class Daemon {
  private organisation: Organisation = { warnings: [] };
  private server: RpcServer | undefined;
  private store: EventStore | undefined;
  private services: DaemonService[] = [];
  private config: Config | undefined;
  private stopping: Promise<void> | undefined;
  private readonly startedAt = Date.now();
  private resolveStopped: () => void = () => undefined;
  /** Settles when the daemon has fully stopped, however that was triggered. */
  readonly stopped = new Promise<void>((resolve) => {
    this.resolveStopped = resolve;
  });

  recovery: RecoveryReport = { runs: 0, tasks: 0 };

  constructor(private readonly options: DaemonOptions) {}

  get socket(): string {
    return socketPath(this.options.repoRoot);
  }

  get eventStore(): EventStore {
    if (!this.store) throw new Error("Daemon is not started");
    return this.store;
  }

  async start(): Promise<void> {
    const { repoRoot } = this.options;
    const log = this.options.log ?? (() => undefined);
    mkdirSync(join(repoRoot, NESTWORK_DIR), { recursive: true });
    await this.acquireLock();

    try {
      this.config = applyOverrides(loadConfig(repoRoot), this.options.overrides);
      this.useOrganisation(await loadOrganisation(repoRoot, this.config.organisation.policy), log);
      const store = EventStore.open(stateDbPath(repoRoot));
      this.store = store;

      const context: DaemonContext = {
        repoRoot,
        store,
        git: new GitManager(
          repoRoot,
          { base: this.config.base, copyUncommitted: this.config.git.copyUncommitted },
          (type, data) => {
            // Git events that concern a task's worktree carry its slug; tie them to the task.
            const taskId =
              typeof data["slug"] === "string"
                ? store.tasks().find((t) => t.slug === data["slug"])?.id
                : undefined;
            store.append({ type, data, ...(taskId !== undefined && { taskId }) });
          },
        ),
        ports: new PortAllocator(this.config.limits.ports),
        config: () => this.requireConfig(),
        mode: () => this.currentMode(),
        policy: () => this.organisation.policy,
        refreshOrganisation: async () => {
          const url = this.requireConfig().organisation.policy;
          this.useOrganisation(await loadOrganisation(repoRoot, url), log);
        },
        gates: [],
        log,
      };

      this.recovery = await recover(store);
      store.append({
        type: "daemon.started",
        data: { pid: process.pid, recovered: this.recovery },
      });

      this.services = (this.options.services ?? []).map((make) => make());
      for (const service of this.services) await service.start(context);

      const methods = buildMethods(
        context,
        {
          pid: process.pid,
          startedAt: this.startedAt,
          services: this.services.map((s) => s.name),
          stop: () => void this.stop(),
        },
        (config) => {
          this.config = config;
        },
      );
      for (const service of this.services) Object.assign(methods, service.methods?.());
      const baseStatus = methods["status"];
      if (baseStatus) {
        methods["status"] = async (params, connection) => ({
          ...((await baseStatus(params, connection)) as Record<string, unknown>),
          ...Object.assign({}, ...this.services.map((s) => s.statusFields?.() ?? {})),
        });
      }
      methods["overview"] = async (params, connection) => ({
        status: await methods["status"]?.(params, connection),
        tasks: taskViews(store, repoRoot),
        tokensToday: {
          ...tokensSince(store, startOfToday()),
          savings: costSince(store, startOfToday()).savings,
        },
        repo: repoFacts(repoRoot),
        mergeQueue: mergeItems(store, false),
      });
      this.server = new RpcServer(methods, (error) => log(`rpc error: ${String(error)}`));
      await this.server.listen(this.socket);
      log(`daemon listening on ${this.socket}`);
    } catch (error) {
      await this.cleanup();
      throw error;
    }
  }

  /** Stops new runs, pauses running ones through each service, and exits cleanly. Queued work stays queued. */
  stop(): Promise<void> {
    this.stopping ??= this.shutdown();
    return this.stopping;
  }

  private async shutdown(): Promise<void> {
    for (const service of [...this.services].reverse()) await service.stop();
    this.store?.append({ type: "daemon.stopped", data: { pid: process.pid } });
    await this.cleanup();
    this.resolveStopped();
  }

  private async cleanup(): Promise<void> {
    await this.server?.close();
    this.server = undefined;
    this.store?.close();
    this.store = undefined;
    rmSync(this.socket, { force: true });
    rmSync(pidPath(this.options.repoRoot), { force: true });
  }

  private requireConfig(): Config {
    if (!this.config) throw new Error("Daemon is not started");
    return applyPolicy(this.config, this.organisation.policy);
  }

  private useOrganisation(organisation: Organisation, log: (message: string) => void): void {
    this.organisation = organisation;
    for (const warning of organisation.warnings) log(warning);
  }

  private currentMode(): Mode {
    const last = this.eventStore.events({ types: ["mode.changed"] }).at(-1);
    const config = this.requireConfig();
    return stricterMode((last?.data["mode"] as Mode | undefined) ?? config.mode, config.maxMode);
  }

  /**
   * One daemon per repo. A live daemon answers on the socket; a pid file whose
   * process is gone, or a socket nobody answers on, is left over from a crash.
   */
  private async acquireLock(): Promise<void> {
    const pidFile = pidPath(this.options.repoRoot);
    const existing = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : undefined;

    if (await isDaemonUp(this.socket)) throw new DaemonAlreadyRunningError(existing);
    if (existing !== undefined && existing !== process.pid && isAlive(existing)) {
      throw new DaemonAlreadyRunningError(existing);
    }
    rmSync(this.socket, { force: true });
    mkdirSync(dirname(pidFile), { recursive: true });
    writeFileSync(pidFile, String(process.pid));
  }
}

export type { DaemonService };
