import type { Config, Mode, Policy, Task } from "@nestwork/core";
import type { GitManager, PortAllocator } from "@nestwork/git";
import type { EventStore } from "@nestwork/store";
import type { RpcMethods } from "./rpc-server.js";

/** A condition a queued task must pass before the scheduler may start it. */
export type TaskGate = (task: Task) => boolean;

/** What every service and RPC method can reach. */
export interface DaemonContext {
  readonly repoRoot: string;
  readonly store: EventStore;
  readonly git: GitManager;
  readonly ports: PortAllocator;
  /** Current config, including changes made through `config.set` and `owl up` flags. */
  config(): Config;
  /** The autonomy mode now in force: the last `mode.changed` event, else the config. */
  mode(): Mode;
  /** The organisation's policy, when the repo names one. `config()` already applies it. */
  policy(): Policy | undefined;
  /** Fetches the policy again. The last good one stays in force if this fails. */
  refreshOrganisation(): Promise<void>;
  /** Gates every queued task must pass to start. Services add theirs (usage pacer, night window). */
  readonly gates: TaskGate[];
  log(message: string): void;
}

/** A part of the daemon with its own lifecycle: scheduler, pacer, pipeline engine. */
export interface DaemonService {
  readonly name: string;
  start(context: DaemonContext): void | Promise<void>;
  /** RPC methods this service adds, e.g. `resources.get`. */
  methods?(): RpcMethods;
  /** Fields merged into the `status` answer. */
  statusFields?(): Record<string, unknown>;
  /** Stop new work and pause running runs with SIGINT; never kill for resources. */
  stop(): Promise<void>;
}

export type ServiceFactory = () => DaemonService;
