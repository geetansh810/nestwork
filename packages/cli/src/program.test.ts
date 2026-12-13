import { describe, expect, it } from "vitest";
import pkg from "../package.json" with { type: "json" };
import { buildProgram } from "./program.js";

describe("owl program", () => {
  it("reports the package's version", () => {
    expect(buildProgram().version()).toBe(pkg.version);
  });

  it("lists the phase 1 commands", () => {
    const names = buildProgram().commands.map((c) => c.name());
    expect(names).toEqual(
      expect.arrayContaining(["init", "up", "down", "run", "status", "doctor", "dash"]),
    );
  });
});
