import { describe, expect, it } from "vitest";
import { buildRepoMap, parseLsTree, planFiles } from "./repo-map.js";

const LS = [
  "100644 blob aaa      120\tREADME.md",
  "100644 blob bbb      900\tpackage.json",
  "100644 blob ccc     5000\tsrc/index.ts",
  "100644 blob ddd     3000\tsrc/app/page.tsx",
  "100644 blob eee     2500\tsrc/app/page.test.tsx",
  "100644 blob fff    70000\tdocs/big.md",
  "100644 blob ggg      300\tpackages/api/src/main.ts",
  "100644 blob hhh      200\tpackages/api/package.json",
].join("\n");

describe("parseLsTree", () => {
  it("reads path and size", () => {
    expect(parseLsTree(LS)[2]).toEqual({ path: "src/index.ts", size: 5000 });
    expect(parseLsTree("")).toEqual([]);
  });
});

describe("buildRepoMap", () => {
  const map = buildRepoMap(parseLsTree(LS), "0123456789abcdef");
  it("says where things are, the entry points, manifests, tests and the biggest files", () => {
    expect(map).toContain("# Repo map (0123456)");
    expect(map).toContain(
      "8 files. Languages: md 2, ts 2, json 2, tsx 2".replace(
        "md 2, ts 2, json 2, tsx 2",
        "json 2, md 2, ts 2, tsx 2",
      ),
    );
    expect(map).toContain("- src/ (3 files)");
    expect(map).toContain("- packages/api/ (2 files)");
    expect(map).toContain("- src/index.ts");
    expect(map).toContain("- packages/api/src/main.ts");
    expect(map).toContain("- package.json");
    expect(map).toContain("1 test files, for example src/app/page.test.tsx.");
    expect(map.indexOf("docs/big.md")).toBeLessThan(map.indexOf("src/index.ts (5,000"));
  });
  it("is identical for the same input, whatever order it arrives in, so it caches", () => {
    const shuffled = parseLsTree(LS.split("\n").reverse().join("\n"));
    expect(buildRepoMap(shuffled, "0123456789abcdef")).toBe(map);
  });
  it("copes with an empty repo", () => {
    expect(buildRepoMap([], "abc1234")).toContain("0 files");
  });
});

describe("planFiles", () => {
  it("reads Files lines, with or without markdown", () => {
    expect(planFiles("1. do it\nFiles: src/a.ts, `src/b.ts`, docs/c.md.\n")).toEqual([
      "src/a.ts",
      "src/b.ts",
      "docs/c.md",
    ]);
    expect(planFiles("**Files:** src/x.ts")).toEqual(["src/x.ts"]);
    expect(planFiles("no files here")).toEqual([]);
  });
  it("ignores prose that is not a path and repeats", () => {
    expect(planFiles("Files: the build step, src/a.ts, src/a.ts")).toEqual(["src/a.ts"]);
  });
});
