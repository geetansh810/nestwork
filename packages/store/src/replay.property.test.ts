import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EventStore } from "./store.js";
import { sampleRun, sampleTask } from "./test-helpers.js";

type Op =
  | { kind: "queue" }
  | { kind: "state"; task: number; state: "running" | "paused" | "needs_you" }
  | { kind: "step"; task: number; n: number }
  | { kind: "stepDone"; task: number; n: number }
  | { kind: "run"; task: number; id: number }
  | { kind: "result"; id: number; tokens: number }
  | { kind: "exit"; id: number; code: number }
  | { kind: "approve"; task: number }
  | { kind: "decide"; id: number; ok: boolean }
  | { kind: "snapshot" };

const small = fc.integer({ min: 1, max: 4 });
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.constant<Op>({ kind: "queue" }),
  fc.record({
    kind: fc.constant("state" as const),
    task: small,
    state: fc.constantFrom("running", "paused", "needs_you"),
  }),
  fc.record({ kind: fc.constant("step" as const), task: small, n: fc.integer({ min: 0, max: 3 }) }),
  fc.record({
    kind: fc.constant("stepDone" as const),
    task: small,
    n: fc.integer({ min: 0, max: 3 }),
  }),
  fc.record({ kind: fc.constant("run" as const), task: small, id: small }),
  fc.record({
    kind: fc.constant("result" as const),
    id: small,
    tokens: fc.integer({ min: 0, max: 5000 }),
  }),
  fc.record({
    kind: fc.constant("exit" as const),
    id: small,
    code: fc.integer({ min: 0, max: 2 }),
  }),
  fc.record({ kind: fc.constant("approve" as const), task: small }),
  fc.record({ kind: fc.constant("decide" as const), id: small, ok: fc.boolean() }),
  fc.constant<Op>({ kind: "snapshot" }),
);

function apply(store: EventStore, op: Op, approvalIds: { next: number }): void {
  switch (op.kind) {
    case "queue":
      store.queueTask(sampleTask(`t${store.tasks().length + 1}`));
      return;
    case "state":
      store.append({ type: "task.state", taskId: op.task, data: { state: op.state } });
      return;
    case "step":
      store.append({
        type: "step.started",
        taskId: op.task,
        data: { step: { n: op.n, name: `s${op.n}`, role: "dev", model: "sonnet" } },
      });
      return;
    case "stepDone":
      store.append({ type: "step.done", taskId: op.task, data: { n: op.n, artifact: "x.md" } });
      return;
    case "run":
      store.append({
        type: "run.started",
        taskId: op.task,
        runId: `r${op.id}`,
        data: { run: sampleRun(`r${op.id}`, op.task) },
      });
      return;
    case "result":
      store.append({
        type: "run.result",
        runId: `r${op.id}`,
        data: { tokensIn: op.tokens, tokensOut: 1 },
      });
      return;
    case "exit":
      store.append({ type: "run.exited", runId: `r${op.id}`, data: { exit: op.code } });
      return;
    case "approve":
      store.append({
        type: "approval.requested",
        taskId: op.task,
        data: { approval: { id: approvalIds.next++, step: 0, kind: "plan", summary: "s" } },
      });
      return;
    case "decide":
      store.append({
        type: "approval.given",
        data: { id: op.id, decision: op.ok ? "approved" : "rejected", by: "me" },
      });
      return;
    case "snapshot":
      store.snapshot();
  }
}

describe("replay", () => {
  it("gives the same projections as the live ones, with or without a snapshot", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), (ops) => {
        const dir = mkdtempSync(join(tmpdir(), "nw-prop-"));
        const store = EventStore.open(join(dir, "state.db"));
        try {
          const ids = { next: 1 };
          for (const op of ops) apply(store, op, ids);
          const live = store.dump();
          store.rebuild();
          expect(store.dump()).toEqual(live);
          store.rebuild({ fromSnapshot: true });
          expect(store.dump()).toEqual(live);
        } finally {
          store.close();
          rmSync(dir, { recursive: true, force: true });
        }
      }),
      { numRuns: 60 },
    );
  });
});
