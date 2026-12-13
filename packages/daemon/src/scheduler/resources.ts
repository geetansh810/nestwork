import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { cpus, freemem, platform, totalmem } from "node:os";
import { promisify } from "node:util";
import pidusage from "pidusage";
import type { Caps } from "./admission.js";

const execFileAsync = promisify(execFile);

export const SAMPLE_INTERVAL_MS = 2000;
/** CPU is judged on the last 5 seconds, so a brief spike does not block starts. */
export const CPU_WINDOW_MS = 5000;
const BYTES_PER_GB = 1024 ** 3;

export interface MachineSample {
  at: number;
  /** 0 to 100 across all cores. */
  cpuPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
}

export interface RunUsage {
  runId: string;
  taskId: number;
  pid: number;
  /** Share of the whole machine's CPU, 0 to 100, summed over the run's process tree. */
  cpuPercent: number;
  ramGb: number;
  /** Above its even share of the caps. Shown on the dashboard; the run is never stopped for it. */
  overShare: boolean;
}

export interface ResourceSnapshot {
  at: number;
  cpuAvgPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  runs: RunUsage[];
}

export interface ResourceSources {
  now(): number;
  cpuTimes(): { idle: number; total: number };
  memory(): Promise<{ usedGb: number; totalGb: number }>;
  /** CPU percent (of one core) and bytes of RSS for each pid that still exists. */
  usage(pids: number[]): Promise<Map<number, { cpu: number; memory: number }>>;
  /** The pid and all its descendants. */
  tree(pid: number): Promise<number[]>;
  cores: number;
}

function cpuTimes(): { idle: number; total: number } {
  let idle = 0;
  let total = 0;
  for (const { times } of cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

/** Memory in use, not counting reclaimable cache: `os.freemem` alone reads far too high on macOS. */
async function memory(): Promise<{ usedGb: number; totalGb: number }> {
  const total = totalmem();
  let available = freemem();
  try {
    if (platform() === "linux") {
      const info = await readFile("/proc/meminfo", "utf8");
      const kb = /MemAvailable:\s+(\d+) kB/.exec(info)?.[1];
      if (kb) available = Number(kb) * 1024;
    } else if (platform() === "darwin") {
      const { stdout } = await execFileAsync("vm_stat");
      const pageSize = Number(/page size of (\d+) bytes/.exec(stdout)?.[1] ?? 16_384);
      const pages = (label: string) =>
        Number(new RegExp(`${label}:\\s+(\\d+)`).exec(stdout)?.[1] ?? 0);
      available =
        (pages("Pages free") + pages("Pages inactive") + pages("Pages speculative")) * pageSize;
    }
  } catch {
    // Keep the os.freemem estimate.
  }
  return { usedGb: Math.max(0, total - available) / BYTES_PER_GB, totalGb: total / BYTES_PER_GB };
}

async function usage(pids: number[]): Promise<Map<number, { cpu: number; memory: number }>> {
  const out = new Map<number, { cpu: number; memory: number }>();
  if (pids.length === 0) return out;
  try {
    const stats = await pidusage(pids);
    for (const [pid, stat] of Object.entries(stats)) {
      if (stat) out.set(Number(pid), { cpu: stat.cpu, memory: stat.memory });
    }
  } catch {
    // A process exited between listing and sampling.
  }
  return out;
}

async function tree(root: number): Promise<number[]> {
  try {
    const { stdout } = await execFileAsync("ps", ["-A", "-o", "pid=,ppid="]);
    const children = new Map<number, number[]>();
    for (const line of stdout.split("\n")) {
      const [pid, ppid] = line.trim().split(/\s+/).map(Number);
      if (pid === undefined || ppid === undefined || Number.isNaN(pid)) continue;
      children.set(ppid, [...(children.get(ppid) ?? []), pid]);
    }
    const found = [root];
    for (let i = 0; i < found.length; i++) found.push(...(children.get(found[i] ?? 0) ?? []));
    return found;
  } catch {
    return [root];
  }
}

export const systemSources: ResourceSources = {
  now: Date.now,
  cpuTimes,
  memory,
  usage,
  tree,
  cores: Math.max(1, cpus().length),
};

export interface TrackedRun {
  runId: string;
  taskId: number;
  pid: number;
}

/** Samples the machine and each running agent's process tree. It only measures; it never stops anything. */
export class ResourceMonitor {
  private readonly window: MachineSample[] = [];
  private previous: { idle: number; total: number } | undefined;
  private latest: ResourceSnapshot;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly runs: () => TrackedRun[],
    private readonly caps: () => Caps,
    private readonly sources: ResourceSources = systemSources,
    private readonly onSample: (snapshot: ResourceSnapshot) => void = () => undefined,
  ) {
    this.latest = { at: sources.now(), cpuAvgPercent: 0, ramUsedGb: 0, ramTotalGb: 0, runs: [] };
  }

  /** Takes the CPU reading the first sample is measured against. */
  prime(): void {
    this.previous = this.sources.cpuTimes();
  }

  start(intervalMs = SAMPLE_INTERVAL_MS): void {
    this.prime();
    // A failed sample (a process vanished mid-read) only means one stale reading.
    this.timer = setInterval(() => void this.sample().catch(() => undefined), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** The last sample, without any run that has ended since it was taken. */
  snapshot(): ResourceSnapshot {
    const live = new Set(this.runs().map((r) => r.runId));
    return { ...this.latest, runs: this.latest.runs.filter((r) => live.has(r.runId)) };
  }

  async sample(): Promise<ResourceSnapshot> {
    const at = this.sources.now();
    const times = this.sources.cpuTimes();
    const previous = this.previous ?? times;
    const totalDelta = times.total - previous.total;
    const cpuPercent = totalDelta > 0 ? (1 - (times.idle - previous.idle) / totalDelta) * 100 : 0;
    this.previous = times;

    const mem = await this.sources.memory();
    if (this.stopped) return this.latest;
    this.window.push({ at, cpuPercent, ramUsedGb: mem.usedGb, ramTotalGb: mem.totalGb });
    while (this.window.length > 1 && at - (this.window[0]?.at ?? at) > CPU_WINDOW_MS)
      this.window.shift();
    const cpuAvgPercent =
      this.window.reduce((sum, s) => sum + s.cpuPercent, 0) / this.window.length;

    const runs = await this.sampleRuns();
    if (this.stopped) return this.latest;
    this.latest = { at, cpuAvgPercent, ramUsedGb: mem.usedGb, ramTotalGb: mem.totalGb, runs };
    this.onSample(this.latest);
    return this.latest;
  }

  private async sampleRuns(): Promise<RunUsage[]> {
    const tracked = this.runs();
    const caps = this.caps();
    const cpuShare = caps.maxCpu / caps.maxAgents;
    const ramShare = caps.maxRamGb / caps.maxAgents;
    const out: RunUsage[] = [];
    for (const run of tracked) {
      const pids = await this.sources.tree(run.pid);
      const stats = await this.sources.usage(pids);
      let cpu = 0;
      let memory = 0;
      for (const stat of stats.values()) {
        cpu += stat.cpu;
        memory += stat.memory;
      }
      const cpuPercent = cpu / this.sources.cores;
      const ramGb = memory / BYTES_PER_GB;
      out.push({
        runId: run.runId,
        taskId: run.taskId,
        pid: run.pid,
        cpuPercent,
        ramGb,
        overShare: cpuPercent > cpuShare || ramGb > ramShare,
      });
    }
    return out;
  }
}
