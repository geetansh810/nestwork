import { describe, expect, it } from "vitest";
import { CPU_WINDOW_MS, ResourceMonitor, type ResourceSources } from "./resources.js";

function fakeSources(): ResourceSources & {
  clock: number;
  busy: number;
  usedGb: number;
  stats: Map<number, { cpu: number; memory: number }>;
  idleTicks: number;
  totalTicks: number;
} {
  const s = {
    clock: 0,
    busy: 0,
    usedGb: 4,
    idleTicks: 0,
    totalTicks: 0,
    stats: new Map<number, { cpu: number; memory: number }>(),
    cores: 4,
    now: () => s.clock,
    cpuTimes: () => ({ idle: s.idleTicks, total: s.totalTicks }),
    memory: () => Promise.resolve({ usedGb: s.usedGb, totalGb: 16 }),
    usage: (pids: number[]) =>
      Promise.resolve(
        new Map(pids.flatMap((p) => (s.stats.has(p) ? [[p, s.stats.get(p)] as const] : []))),
      ) as never,
    tree: (pid: number) => Promise.resolve([pid, pid + 1]),
  };
  return s;
}

/** Advances the fake clock by `ms`, with the machine `percent` busy over that time. */
function advance(s: ReturnType<typeof fakeSources>, ms: number, percent: number) {
  s.clock += ms;
  s.totalTicks += 1000;
  s.idleTicks += 1000 * (1 - percent / 100);
}

const caps = { maxCpu: 80, maxRamGb: 8, maxAgents: 4 };

describe("ResourceMonitor", () => {
  it("averages machine CPU over the last 5 seconds", async () => {
    const s = fakeSources();
    const monitor = new ResourceMonitor(
      () => [],
      () => caps,
      s,
    );
    monitor.prime();
    advance(s, 2000, 100);
    await monitor.sample();
    advance(s, 2000, 20);
    const snap = await monitor.sample();
    expect(snap.cpuAvgPercent).toBeCloseTo(60);
    advance(s, CPU_WINDOW_MS, 20);
    expect((await monitor.sample()).cpuAvgPercent).toBeCloseTo(20);
  });

  it("stops listing a run the moment it ends, before the next sample", async () => {
    const s = fakeSources();
    s.stats.set(100, { cpu: 40, memory: 1 });
    let running = [{ runId: "r-1", taskId: 1, pid: 100 }];
    const monitor = new ResourceMonitor(
      () => running,
      () => caps,
      s,
    );
    await monitor.sample();
    expect(monitor.snapshot().runs).toHaveLength(1);
    running = [];
    expect(monitor.snapshot().runs).toEqual([]);
  });

  it("reports RAM in use", async () => {
    const s = fakeSources();
    s.usedGb = 9.5;
    const monitor = new ResourceMonitor(
      () => [],
      () => caps,
      s,
    );
    advance(s, 2000, 10);
    expect(await monitor.sample()).toMatchObject({ ramUsedGb: 9.5, ramTotalGb: 16 });
  });

  it("sums a run's process tree and flags a run over its share", async () => {
    const s = fakeSources();
    const gb = 1024 ** 3;
    s.stats.set(100, { cpu: 40, memory: 1 * gb });
    s.stats.set(101, { cpu: 120, memory: 2.5 * gb });
    s.stats.set(200, { cpu: 4, memory: 0.2 * gb });
    const runs = [
      { runId: "heavy", taskId: 1, pid: 100 },
      { runId: "light", taskId: 2, pid: 200 },
    ];
    const monitor = new ResourceMonitor(
      () => runs,
      () => caps,
      s,
    );
    advance(s, 2000, 50);
    const snap = await monitor.sample();
    const heavy = snap.runs.find((r) => r.runId === "heavy");
    const light = snap.runs.find((r) => r.runId === "light");
    // 160% of one core on a 4-core machine is 40% of the machine; the share is 80% / 4 agents = 20%.
    expect(heavy).toMatchObject({ cpuPercent: 40, overShare: true });
    expect(heavy?.ramGb).toBeCloseTo(3.5);
    expect(light?.overShare).toBe(false);
  });
});
