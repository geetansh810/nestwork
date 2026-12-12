import { execFileSync } from "node:child_process";
import { RpcClient, isDaemonUp, socketPath } from "@nestwork/daemon";
import type { Actions } from "./actions.js";
import {
  WORK_LOG_TYPES,
  buildViewModel,
  offlineModel,
  type LiveConfig,
  type Overview,
} from "./live.js";
import type { DashboardStore } from "./store.js";

const RECONNECT_MS = 2000;
const POLL_MS = 2000;
const REFRESH_DEBOUNCE_MS = 120;
const LOG_TAIL = 60;
const DONE_TAIL = 300;

function repoRootOf(cwd: string): string {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/** Keeps the dashboard store current from the daemon: events trigger a refresh, a poll covers the meters, and a lost daemon shows as off. */
export class LiveSource {
  private client: RpcClient | undefined;
  private stopped = false;
  private dirty = false;
  private refreshing = false;
  private timer: NodeJS.Timeout | undefined;
  private poll: NodeJS.Timeout | undefined;
  readonly repoRoot: string;

  constructor(
    cwd: string,
    private readonly store: DashboardStore,
  ) {
    this.repoRoot = repoRootOf(cwd);
  }

  async start(): Promise<void> {
    this.store.set(offlineModel(this.repoRoot));
    await this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.poll) clearInterval(this.poll);
    this.client?.close();
  }

  private async connect(): Promise<void> {
    while (!this.stopped) {
      const socket = socketPath(this.repoRoot);
      if (await isDaemonUp(socket)) {
        try {
          this.client = await RpcClient.connect(socket);
          this.client.on("event", () => this.schedule());
          await this.client.call("events.subscribe");
          this.poll = setInterval(() => this.schedule(), POLL_MS);
          this.poll.unref();
          await this.refresh();
          // The connection ends when the daemon goes; the next failed call finds out.
          return;
        } catch {
          this.client?.close();
        }
      }
      this.store.set(offlineModel(this.repoRoot));
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS));
    }
  }

  /** Many events in a burst make one refresh. */
  private schedule(): void {
    if (this.stopped) return;
    if (this.refreshing) {
      this.dirty = true;
      return;
    }
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.refresh();
    }, REFRESH_DEBOUNCE_MS);
  }

  private async refresh(): Promise<void> {
    const client = this.client;
    if (!client || this.refreshing) return;
    this.refreshing = true;
    try {
      const [overview, config, log, done] = await Promise.all([
        client.call<Overview>("overview"),
        client.call<LiveConfig>("config.get"),
        client.call<{ events: never[] }>("log.query", {
          types: WORK_LOG_TYPES,
          tail: true,
          limit: LOG_TAIL,
        }),
        client.call<{ events: { at: number }[] }>("log.query", {
          types: ["task.done"],
          tail: true,
          limit: DONE_TAIL,
        }),
      ]);
      const midnight = new Date().setHours(0, 0, 0, 0);
      this.store.set(
        buildViewModel({
          overview,
          config,
          events: log.events,
          doneToday: done.events.filter((e) => e.at >= midnight).length,
        }),
      );
    } catch {
      this.client?.close();
      this.client = undefined;
      if (this.poll) clearInterval(this.poll);
      this.store.set(offlineModel(this.repoRoot));
      void this.connect();
    } finally {
      this.refreshing = false;
      if (this.dirty) {
        this.dirty = false;
        this.schedule();
      }
    }
  }

  actions(): Actions {
    const call = async (method: string, params: unknown) => {
      if (!this.client) throw new Error("The daemon is not running. Start it with: owl up");
      try {
        await this.client.call(method, params);
      } finally {
        this.schedule();
      }
    };
    return {
      approve: (target) => call("approve", { target }),
      reject: (target, feedback) => call("reject", { target, feedback }),
      pause: (target) => call("pause", { target }),
      resume: (target) => call("resume", { target }),
      enqueue: (title) => call("run.enqueue", { title }),
      setMode: (mode) => call("mode.set", { mode }),
      setConfig: (path, value) => call("config.set", { path, value }),
    };
  }
}
