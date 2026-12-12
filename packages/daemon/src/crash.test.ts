import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Task } from "@nestwork/core";
import { EventStore } from "@nestwork/store";
import { createTempRepo } from "@nestwork/testkit";
import { socketPath, stateDbPath } from "./paths.js";
import { RpcClient } from "./rpc-client.js";
import { writeConfig } from "./test-helpers.js";

const pkgDir = fileURLToPath(new URL("..", import.meta.url));
const bundleDir = join(pkgDir, ".test-tmp");
const bundle = join(bundleDir, "daemon-process.mjs");
const STARTUP_TIMEOUT_MS = 10_000;

beforeAll(async () => {
  mkdirSync(bundleDir, { recursive: true });
  await build({
    entryPoints: [join(pkgDir, "src/daemon-process.ts")],
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["better-sqlite3"],
    alias: Object.fromEntries(
      ["core", "store", "git", "adapter-claude"].map((n) => [
        `@nestwork/${n}`,
        join(pkgDir, `../${n}/src/index.ts`),
      ]),
    ),
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
    },
    logLevel: "silent",
  });
});
afterAll(() => rmSync(bundleDir, { recursive: true, force: true }));

async function startChild(repoRoot: string): Promise<{ child: ChildProcess; client: RpcClient }> {
  const child = spawn(process.execPath, [bundle, repoRoot], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  for (;;) {
    try {
      return { child, client: await RpcClient.connect(socketPath(repoRoot)) };
    } catch {
      if (Date.now() > deadline) throw new Error("daemon did not start");
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

const exited = (child: ChildProcess) => new Promise((resolve) => child.once("exit", resolve));

describe("crash-safe resume", () => {
  it("resumes every task from the store after kill -9", async () => {
    const repo = createTempRepo({ remote: true });
    try {
      writeConfig(repo);
      const first = await startChild(repo.dir);
      const queued = await first.client.call<Task>("run.enqueue", { title: "Still queued" });
      const running = await first.client.call<Task>("run.enqueue", { title: "Was running" });
      const waiting = await first.client.call<Task>("run.enqueue", { title: "Waiting on me" });

      // Another connection writes what the scheduler and pipeline engine will: a running task
      // with a live run, and a task waiting on a person.
      const writer = EventStore.open(stateDbPath(repo.dir));
      writer.append({ type: "task.started", taskId: running.id });
      writer.append({
        type: "run.started",
        taskId: running.id,
        runId: "r1",
        data: {
          run: {
            id: "r1",
            taskId: running.id,
            step: 0,
            agent: "dev-1",
            role: "dev",
            source: "built-in",
            model: "sonnet",
            sessionId: "sess-1",
            startedAt: 1,
            tokensIn: 0,
            tokensOut: 0,
            costUsd: 0,
          },
        },
      });
      writer.append({
        type: "approval.requested",
        taskId: waiting.id,
        data: { approval: { id: 1, step: 0, kind: "plan", summary: "Approve" } },
      });
      writer.close();

      first.client.close();
      first.child.kill("SIGKILL");
      await exited(first.child);

      const second = await startChild(repo.dir);
      try {
        const tasks = await second.client.call<Task[]>("tasks.list");
        expect(tasks.map((t) => [t.id, t.state])).toEqual([
          [queued.id, "queued"],
          [running.id, "queued"],
          [waiting.id, "needs_you"],
        ]);
        const detail = await second.client.call<{
          runs: { endedAt?: number; sessionId?: string }[];
        }>("tasks.get", {
          target: running.id,
        });
        expect(detail.runs[0]).toMatchObject({ sessionId: "sess-1" });
        expect(detail.runs[0]?.endedAt).toBeDefined();
        const status = await second.client.call<{ pendingApprovals: number; agents: number }>(
          "status",
        );
        expect(status).toMatchObject({ pendingApprovals: 1, agents: 0 });
      } finally {
        await second.client.call("daemon.stop");
        await exited(second.child);
      }
    } finally {
      repo.cleanup();
    }
  }, 30_000);
});
