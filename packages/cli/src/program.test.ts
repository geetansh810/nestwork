import { describe, expect, it } from "vitest";
import { buildProgram } from "./program.js";

describe("owl program", () => {
  it("reports version 0.0.0", () => {
    expect(buildProgram().version()).toBe("0.0.0");
  });

  it("lists the phase 1 commands", () => {
    const names = buildProgram().commands.map((c) => c.name());
    expect(names).toEqual(
      expect.arrayContaining(["init", "up", "down", "run", "status", "doctor", "dash"]),
    );
  });
});
