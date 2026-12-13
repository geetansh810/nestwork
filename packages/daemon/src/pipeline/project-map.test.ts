import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MAP_SEPARATOR, isNoChange, joinMap, readMap, splitMap, writeMap } from "./project-map.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("project map files", () => {
  it("round-trips both documents under .nestwork", () => {
    const dir = mkdtempSync(join(tmpdir(), "nw-map-"));
    dirs.push(dir);
    expect(readMap(dir)).toBeUndefined();
    writeMap(dir, { architecture: "# Arch\n", conventions: "# Conv\n" });
    expect(readMap(dir)).toEqual({ architecture: "# Arch\n", conventions: "# Conv\n" });
  });
  it("is not a map until both files exist", () => {
    const dir = mkdtempSync(join(tmpdir(), "nw-map-"));
    dirs.push(dir);
    writeMap(dir, { architecture: "a", conventions: "c" });
    rmSync(join(dir, ".nestwork", "CONVENTIONS.md"));
    expect(readMap(dir)).toBeUndefined();
  });
});

describe("splitting an answer", () => {
  it("splits at the separator", () => {
    const { map, split } = splitMap(`Arch text\n${MAP_SEPARATOR}\nConv text`);
    expect(split).toBe(true);
    expect(map.architecture.trim()).toBe("Arch text");
    expect(map.conventions.trim()).toBe("Conv text");
    expect(splitMap(joinMap(map)).map.conventions.trim()).toBe("Conv text");
  });
  it("keeps a whole answer as the architecture when there is no separator", () => {
    expect(splitMap("just one doc")).toEqual({
      map: { architecture: "just one doc", conventions: "" },
      split: false,
    });
  });
});

describe("isNoChange", () => {
  it("is true for NO CHANGE and for answers that are not two documents", () => {
    expect(isNoChange("No change.")).toBe(true);
    expect(isNoChange("pong")).toBe(true);
    expect(isNoChange(`a\n${MAP_SEPARATOR}\nb`)).toBe(false);
  });
});
