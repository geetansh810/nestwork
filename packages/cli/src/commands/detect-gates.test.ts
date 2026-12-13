import { describe, expect, it } from "vitest";
import { detectRepoGates } from "./detect-gates.js";

const repo = (files: Record<string, string>) => (name: string) => files[name];

describe("detectRepoGates", () => {
  it("uses the package manager in use and only the scripts that exist", () => {
    const read = repo({
      "package.json": JSON.stringify({ scripts: { test: "vitest run", lint: "eslint ." } }),
      "yarn.lock": "",
    });
    expect(detectRepoGates(read)).toEqual({
      test: "yarn run test",
      lint: "yarn run lint",
      types: "",
    });
  });

  it("type checks a TypeScript package that has no script for it", () => {
    const read = repo({ "package.json": "{}", "tsconfig.json": "{}" });
    expect(detectRepoGates(read).types).toBe("npx --no-install tsc --noEmit");
  });

  it("knows Go", () => {
    expect(detectRepoGates(repo({ "go.mod": "module x" })).test).toBe("go test ./...");
  });

  it("invents nothing for an unknown repo", () => {
    expect(detectRepoGates(repo({}))).toEqual({ test: "", lint: "", types: "" });
  });
});
