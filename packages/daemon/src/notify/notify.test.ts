import { mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "@nestwork/core";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import { startHarness, type Harness } from "../test-helpers.js";
import { schedulerService } from "../scheduler/scheduler.js";
import { PipelineExecutor } from "../pipeline/engine.js";
import { pipelineService } from "../pipeline/reconcile.js";
import { notifyService } from "./service.js";
import { NotifySchema, loadNotify, notifyPath, setupNotify } from "./settings.js";

interface Sent {
  topic: string;
  title: string;
  message: string;
  actions?: { label: string; url: string; body: string }[];
}

let h: Harness | undefined;
let home: string;
let server: Server;
let url: string;
let sent: Sent[];
let replies: string[];

beforeEach(async () => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
  home = mkdtempSync(join(tmpdir(), "nw-notify-"));
  sent = [];
  replies = [];
  // Stands in for ntfy: keeps what is published and hands back the replies.
  server = createServer((req, res) => {
    if (req.method === "GET") {
      res.end(replies.map((m) => JSON.stringify({ event: "message", message: m })).join("\n"));
      return;
    }
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      sent.push(JSON.parse(body) as Sent);
      res.end("{}");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await h?.close();
  h = undefined;
  await new Promise((done) => server.close(done));
  rmSync(home, { recursive: true, force: true });
});

async function start() {
  h = await startHarness(
    {
      services: [
        notifyService({ home, pollMs: 100 }),
        pipelineService(),
        schedulerService({ executor: new PipelineExecutor(), spacingMs: 0, sampleMs: 100 }),
      ],
    },
    { claude: { binary: FAKE_CLAUDE }, gates: { test: "true", lint: "true", types: "true" } },
  );
  return h;
}

describe("notify settings", () => {
  it("keeps the topic in a private file and across a second setup", () => {
    const first = setupNotify({}, home);
    expect(statSync(notifyPath(home)).mode & 0o777).toBe(0o600);
    expect(setupNotify({ detail: true }, home)).toMatchObject({ topic: first.topic, detail: true });
    expect(loadNotify(home)?.topic).toBe(first.topic);
  });

  it("refuses a plain http server elsewhere", () => {
    const base = { topic: "owl-0123456789abcdef", secret: "x".repeat(32) };
    expect(() => NotifySchema.parse({ ...base, server: "http://ntfy.example.com" })).toThrow(
      "https",
    );
  });
});

describe("approvals by phone", () => {
  it("sends the question without the text, and takes a signed answer once", async () => {
    const settings = setupNotify({ server: url }, home);
    const harness = await start();
    const store = harness.daemon.eventStore;
    const task = await harness.client.call<Task>("run.enqueue", {
      title: "Add dark mode [fake:plain]",
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1), 45_000);
    const note = sent[0];
    expect(note).toMatchObject({ topic: settings.topic });
    expect(note?.message).toContain("plan needs you: Add dark mode");
    const plan = store.approvals({ taskId: task.id, pending: true })[0];
    expect(note?.message).not.toContain(plan?.summary ?? "missing");
    const [approve] = note?.actions ?? [];
    expect(approve?.url).toBe(`${url}/${settings.topic}-reply`);

    // A forged answer, then an altered one, then the real button.
    replies.push(`approve ${plan?.id} ${"0".repeat(32)}`);
    replies.push((approve?.body ?? "").replace("approve", "reject"));
    await new Promise((r) => setTimeout(r, 400));
    expect(store.approvals({ taskId: task.id, pending: true })).toHaveLength(1);

    replies.push(approve?.body ?? "");
    await vi.waitFor(() => {
      expect(store.approvals({ taskId: task.id })[0]?.decision).toBe("approved");
    }, 30_000);
    // The push asks next; the old button, still on the server, does not answer it.
    await vi.waitFor(() => expect(sent).toHaveLength(2), 45_000);
    await new Promise((r) => setTimeout(r, 400));
    expect(store.approvals({ taskId: task.id, pending: true })[0]?.kind).toBe("push");
  });

  it("does nothing until it is set up", async () => {
    const harness = await start();
    const task = await harness.client.call<Task>("run.enqueue", {
      title: "Add a thing [fake:plain]",
    });
    await vi.waitFor(
      () => expect(harness.daemon.eventStore.task(task.id)?.state).toBe("needs_you"),
      45_000,
    );
    expect(sent).toEqual([]);
  });
});
