import { afterEach, describe, expect, it, vi } from "vitest";
import type { NestworkEvent, Task } from "@nestwork/core";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import { PipelineExecutor } from "./pipeline/engine.js";
import { pipelineService } from "./pipeline/reconcile.js";
import { schedulerService } from "./scheduler/scheduler.js";
import { startHarness, type Harness } from "./test-helpers.js";

/**
 * The accelerated load test (plan P1.18). By default it runs for a few seconds so it fits in the
 * normal suite; for the real two-hour run, set LOAD_SECONDS=7200 and run only this file.
 */
const SECONDS = Number(process.env["LOAD_SECONDS"] ?? 6);
const AGENTS = 15;
const SCENARIOS = ["plain", "plain", "plain", "retry", "crash", "denied", "tool"];

let h: Harness | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
  await h?.close();
  h = undefined;
});

describe("load: 15 fake agents with CPU load, rate-limit bursts and crashes", () => {
  it(
    "never deadlocks, loses no event, and respects the agent cap",
    async () => {
      vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "15");
      vi.stubEnv("FAKE_CLAUDE_CPU_MS", "2");
      h = await startHarness(
        {
          services: [
            pipelineService(),
            schedulerService({ executor: new PipelineExecutor(), spacingMs: 0, sampleMs: 200 }),
          ],
        },
        {
          claude: { binary: FAKE_CLAUDE },
          gates: { test: "true", lint: "true", types: "true" },
          limits: { maxAgents: AGENTS, maxCpu: 100, maxRamGb: 100_000 },
        },
      );
      const store = h.daemon.eventStore;

      let active = 0;
      let peak = 0;
      store.subscribe((e: NestworkEvent) => {
        if (e.type === "run.started") peak = Math.max(peak, ++active);
        if (e.type === "run.exited") active--;
      });

      const deadline = Date.now() + SECONDS * 1000;
      let n = 0;
      const enqueue = () => {
        const scenario = SCENARIOS[n % SCENARIOS.length];
        return h?.client.call<Task>("run.enqueue", { title: `Load ${n++} [fake:${scenario}]` });
      };
      for (let i = 0; i < AGENTS; i++) await enqueue();

      // Keep the machine full, and answer every approval, until time is up.
      while (Date.now() < deadline) {
        for (const approval of store.approvals({ pending: true })) {
          await h.client.call("approve", { target: approval.taskId }).catch(() => undefined);
        }
        const open = store.tasks().filter((t) => t.state !== "done" && t.state !== "failed").length;
        for (let i = open; i < AGENTS; i++) await enqueue();
        await new Promise((r) => setTimeout(r, 50));
      }

      // Stop adding work and let what is running finish.
      const settleBy = Date.now() + 30_000;
      while (Date.now() < settleBy) {
        for (const approval of store.approvals({ pending: true })) {
          await h.client.call("approve", { target: approval.taskId }).catch(() => undefined);
        }
        if (store.tasks().every((t) => ["done", "failed"].includes(t.state))) break;
        await new Promise((r) => setTimeout(r, 100));
      }

      const stuck = store.tasks().filter((t) => !["done", "failed"].includes(t.state));
      expect(
        stuck.map((t) => `${t.slug}:${t.state}`),
        "tasks that never finished (deadlock?)",
      ).toEqual([]);
      expect(peak).toBeGreaterThan(1);
      expect(peak).toBeLessThanOrEqual(AGENTS);

      const seqs = store.events().map((e) => e.seq);
      expect(seqs).toEqual(seqs.map((_, i) => i + 1));

      const live = store.dump();
      store.rebuild();
      expect(store.dump()).toEqual(live);
      expect(store.runs().every((r) => r.endedAt !== undefined)).toBe(true);
      expect(store.tasks().filter((t) => t.state === "done").length).toBeGreaterThan(0);
    },
    (SECONDS + 60) * 1000,
  );
});
