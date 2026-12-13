import { describe, expect, it } from "vitest";
import { ConfigSchema } from "./config.js";
import { ConfigError, parseConfig } from "./load-config.js";
import { logKind } from "./events.js";

describe("config defaults", () => {
  it("fills every phase 1 field from an empty file", () => {
    const config = ConfigSchema.parse({});
    expect(config).toMatchObject({
      version: 1,
      base: "origin/main",
      mode: "gated",
      limits: { maxCpu: 75, maxRamGb: 12, maxAgents: 8, ports: "3001-3020" },
      pacing: { enabled: true, pauseAt: 80, nightShift: "23:00-07:00", tokenBudgetPerTask: 400000 },
      git: { agentCommits: true, fetchBeforeTask: true, refetchMinutes: 5 },
      claude: { binary: "claude", extraArgs: [] },
      look: { theme: "dark", mascot: true, reducedMotion: false },
      longCommands: "run",
    });
  });

  it("merges a partial file over the defaults", () => {
    const config = parseConfig("limits:\n  maxAgents: 3\nmode: night\n");
    expect(config.limits.maxAgents).toBe(3);
    expect(config.limits.maxCpu).toBe(75);
    expect(config.mode).toBe("night");
  });
});

describe("config errors", () => {
  it("names the line of an invalid value", () => {
    const text = "base: origin/main\nlimits:\n  maxAgents: lots\n";
    expect(() => parseConfig(text, "config.yaml")).toThrow(/config\.yaml:3: limits\.maxAgents/);
  });

  it("reports yaml syntax errors with a line", () => {
    expect(() => parseConfig("limits: [unclosed\n")).toThrow(ConfigError);
  });
});

describe("logKind", () => {
  it("maps event types to work log kinds", () => {
    expect(logKind("gate.failed")).toBe("gate");
    expect(logKind("git.fetched")).toBe("git");
    expect(logKind("pacer.paused")).toBe("route");
  });
});
