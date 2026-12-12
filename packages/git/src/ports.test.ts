import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { PortAllocator, PortsExhaustedError, isPortFree, parsePortRange } from "./ports.js";

describe("PortAllocator", () => {
  const free = () => Promise.resolve(true);

  it("gives each task its own port and the run environment", async () => {
    const ports = new PortAllocator("3001-3003", free);
    const a = await ports.allocate("dark-mode");
    const b = await ports.allocate("login-fix");
    expect([a.port, b.port]).toEqual([3001, 3002]);
    expect(a.env).toEqual({
      PORT: "3001",
      NESTWORK_DB: "nestwork_dark_mode",
      NESTWORK_TASK: "dark-mode",
    });
  });

  it("returns the same allocation for the same task", async () => {
    const ports = new PortAllocator("3001-3003", free);
    expect((await ports.allocate("a")).port).toBe((await ports.allocate("a")).port);
  });

  it("skips ports another process is using", async () => {
    const ports = new PortAllocator("3001-3003", (p) => Promise.resolve(p !== 3001));
    expect((await ports.allocate("a")).port).toBe(3002);
  });

  it("reuses a released port and fails when the range is full", async () => {
    const ports = new PortAllocator("3001-3002", free);
    await ports.allocate("a");
    await ports.allocate("b");
    await expect(ports.allocate("c")).rejects.toBeInstanceOf(PortsExhaustedError);
    ports.release("a");
    expect((await ports.allocate("c")).port).toBe(3001);
  });

  it("re-registers ports after a restart", async () => {
    const ports = new PortAllocator("3001-3002", free);
    ports.reserve(3001, "a");
    expect((await ports.allocate("b")).port).toBe(3002);
  });

  it("rejects a bad range", () => {
    expect(() => parsePortRange("3005-3001")).toThrow();
    expect(() => parsePortRange("abc")).toThrow();
  });
});

describe("isPortFree", () => {
  it("is false for a port that is listening", async () => {
    const server = createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    expect(await isPortFree(port)).toBe(false);
    await new Promise((r) => server.close(r));
    expect(await isPortFree(port)).toBe(true);
  });
});
