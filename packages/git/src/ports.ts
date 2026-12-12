import { createServer } from "node:net";

export interface Allocation {
  port: number;
  db: string;
  /** Environment for the run: where its dev server and database must live. */
  env: { PORT: string; NESTWORK_DB: string; NESTWORK_TASK: string };
}

export class PortsExhaustedError extends Error {
  constructor(range: string) {
    super(`No free port in ${range}`);
    this.name = "PortsExhaustedError";
  }
}

export function parsePortRange(range: string): [number, number] {
  const match = /^(\d+)-(\d+)$/.exec(range);
  const low = Number(match?.[1]);
  const high = Number(match?.[2]);
  if (!match || low > high || high > 65_535) throw new Error(`Invalid port range "${range}"`);
  return [low, high];
}

export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

const dbName = (slug: string) => `nestwork_${slug.replace(/[^a-zA-Z0-9]/g, "_")}`;

/** Hands each task its own port and database name from the configured range. */
export class PortAllocator {
  private readonly owners = new Map<number, string>();
  private readonly low: number;
  private readonly high: number;

  constructor(
    range: string,
    private readonly probe: (port: number) => Promise<boolean> = isPortFree,
  ) {
    [this.low, this.high] = parsePortRange(range);
  }

  /** Claims a port that is neither allocated nor in use by another process. */
  async allocate(taskSlug: string): Promise<Allocation> {
    const existing = this.of(taskSlug);
    if (existing) return existing;
    for (let port = this.low; port <= this.high; port++) {
      if (this.owners.has(port)) continue;
      if (!(await this.probe(port))) continue;
      this.owners.set(port, taskSlug);
      return this.describe(port, taskSlug);
    }
    throw new PortsExhaustedError(`${this.low}-${this.high}`);
  }

  /** Re-registers a port after a daemon restart. */
  reserve(port: number, taskSlug: string): Allocation {
    this.owners.set(port, taskSlug);
    return this.describe(port, taskSlug);
  }

  release(taskSlug: string): void {
    for (const [port, owner] of this.owners) if (owner === taskSlug) this.owners.delete(port);
  }

  of(taskSlug: string): Allocation | undefined {
    for (const [port, owner] of this.owners) {
      if (owner === taskSlug) return this.describe(port, taskSlug);
    }
    return undefined;
  }

  private describe(port: number, taskSlug: string): Allocation {
    const db = dbName(taskSlug);
    return { port, db, env: { PORT: String(port), NESTWORK_DB: db, NESTWORK_TASK: taskSlug } };
  }
}
