import { describe, expect, it } from "vitest";
import { BUILTIN_PIPELINES, BUILTIN_PROMPTS } from "./index.js";

describe("built-in library", () => {
  it("ships the quick pipeline and every prompt it names", () => {
    const yaml = BUILTIN_PIPELINES["quick"] ?? "";
    expect(yaml).toContain("name: quick");
    for (const [, file] of yaml.matchAll(/promptFile: (\S+)/g)) {
      expect(BUILTIN_PROMPTS[file ?? ""]).toBeTruthy();
    }
  });
});
