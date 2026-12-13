import { ConfigSchema } from "@nestwork/core";
import { describe, expect, it } from "vitest";
import { chooseCli, otherModel } from "./other-cli.js";
import { StepDefSchema } from "./schema.js";

const step = (more: Record<string, unknown> = {}) =>
  StepDefSchema.parse({
    n: 1,
    name: "build",
    role: "developer",
    promptFile: "p.md",
    cli: "codex",
    allowedTools: ["Read", "Edit"],
    ...more,
  });
const config = ConfigSchema.parse({});
const day = { restricted: false, profile: "full" as const, config };

describe("choosing the CLI for a step", () => {
  it("uses the other CLI when a sandbox is enough", () => {
    expect(chooseCli(step(), day)).toEqual({ cli: "codex" });
    expect(chooseCli(step({ allowedTools: ["Read"] }), { ...day, profile: "read-only" })).toEqual({
      cli: "codex",
    });
  });

  it("gives limited runs to claude, and says why", () => {
    const limited = [
      { ...day, restricted: true },
      { ...day, profile: "tests" as const },
      { ...day, config: ConfigSchema.parse({ routing: { allowed: ["haiku"] } }) },
    ];
    for (const run of limited) {
      const choice = chooseCli(step(), run);
      expect(choice.cli).toBeUndefined();
      expect(choice.refused).toMatch(/^not codex: /);
    }
  });

  it("keeps a step that only runs the checks on claude", () => {
    const choice = chooseCli(step({ allowedTools: ["Read", "Bash(gates)"] }), day);
    expect(choice.refused).toContain("checks");
  });

  it("does not pass claude's model names to another CLI", () => {
    const own = ConfigSchema.parse({ codex: { model: "gpt-x" } });
    expect(otherModel("codex", step({ model: "opus" }), own)).toBe("gpt-x");
    expect(otherModel("codex", step({ model: "gpt-y" }), own)).toBe("gpt-y");
    expect(otherModel("codex", step({ model: "opus" }), config)).toBeUndefined();
  });

  it("needs a model for claude steps only", () => {
    expect(() => step({ cli: "claude" })).toThrow(/model/);
    expect(step().model).toBeUndefined();
  });
});
