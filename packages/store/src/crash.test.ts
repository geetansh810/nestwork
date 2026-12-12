import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EventStore } from "./store.js";

const pkgDir = fileURLToPath(new URL("..", import.meta.url));
const bundleDir = join(pkgDir, ".test-tmp");
const bundle = join(bundleDir, "crash-writer.mjs");
const ACKS_BEFORE_KILL = 200;

let dir: string;
beforeAll(async () => {
  mkdirSync(bundleDir, { recursive: true });
  await build({
    entryPoints: [join(pkgDir, "src/crash-writer.ts")],
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["better-sqlite3"],
    alias: { "@nestwork/core": join(pkgDir, "../core/src/index.ts") },
    logLevel: "silent",
  });
  dir = mkdtempSync(join(tmpdir(), "nw-crash-"));
});
afterAll(() => {
  rmSync(bundleDir, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
});

function killAfterAcks(dbPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bundle, dbPath], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    let acked = 0;
    let buffer = "";
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) acked = Number(line);
      if (acked >= ACKS_BEFORE_KILL) child.kill("SIGKILL");
    });
    child.on("error", reject);
    child.on("exit", () => resolve(acked));
  });
}

describe("crash safety", () => {
  it("loses no acknowledged event when the writer is killed with SIGKILL", async () => {
    const dbPath = join(dir, "state.db");
    const acked = await killAfterAcks(dbPath);
    expect(acked).toBeGreaterThanOrEqual(ACKS_BEFORE_KILL);

    const store = EventStore.open(dbPath);
    try {
      const seqs = store.events().map((e) => e.seq);
      expect(seqs.length).toBeGreaterThanOrEqual(acked);
      expect(seqs).toEqual(seqs.map((_, i) => i + 1));

      const live = store.dump();
      store.rebuild();
      expect(store.dump()).toEqual(live);
    } finally {
      store.close();
    }
  }, 30_000);

  it("keeps writing after the restart", async () => {
    const dbPath = join(dir, "state.db");
    const store = EventStore.open(dbPath);
    const before = store.lastSeq();
    store.append({ type: "daemon.started" });
    expect(store.lastSeq()).toBe(before + 1);
    store.close();
  });
});
