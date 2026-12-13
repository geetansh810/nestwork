import { describe, expect, it } from "vitest";
import {
  countShortcuts,
  describeReuse,
  duplicatesFrom,
  findAddedDefinitions,
} from "./reuse-check.js";

const DIFF = `diff --git a/src/format.ts b/src/format.ts
--- a/src/format.ts
+++ b/src/format.ts
@@ -1,2 +1,12 @@
+export function formatDate(d: Date) {
+  return d.toISOString();
+}
+export const parseAmount = (text: string) => Number(text);
+const tiny = () => 1;
+export class PriceFormatter {}
+// TODO(lean): cache this
diff --git a/tools/helpers.py b/tools/helpers.py
--- a/tools/helpers.py
+++ b/tools/helpers.py
@@ -0,0 +1,3 @@
+def slugify_title(text):
+    return text
+func_not_python = 1
`;

describe("findAddedDefinitions", () => {
  it("finds functions, arrow functions, classes and python defs, by file", () => {
    expect(findAddedDefinitions(DIFF)).toEqual([
      { name: "formatDate", file: "src/format.ts" },
      { name: "parseAmount", file: "src/format.ts" },
      { name: "PriceFormatter", file: "src/format.ts" },
      { name: "slugify_title", file: "tools/helpers.py" },
    ]);
  });
  it("skips short names and lines that are not additions", () => {
    expect(
      findAddedDefinitions(
        "diff --git a/x.ts b/x.ts\n+const fn = () => 1;\n function existingFunction() {}\n",
      ),
    ).toEqual([]);
  });
});

describe("countShortcuts", () => {
  it("counts added TODO(lean) lines only", () => {
    expect(countShortcuts(DIFF)).toBe(1);
    expect(countShortcuts("-// TODO(lean): old\n")).toBe(0);
  });
});

describe("duplicates", () => {
  it("ignores the new definition's own file and keeps the first other hit", () => {
    const def = { name: "formatDate", file: "src/format.ts" };
    expect(
      duplicatesFrom(def, [
        "src/format.ts:3:export function formatDate",
        "src/utils/dates.ts:10:export function formatDate",
      ]),
    ).toEqual([{ name: "formatDate", file: "src/format.ts", existing: "src/utils/dates.ts:10" }]);
    expect(duplicatesFrom(def, ["src/format.ts:3:x"])).toEqual([]);
  });
  it("describes what it found", () => {
    expect(describeReuse([], 0)).toContain("No new function or class duplicates");
    expect(describeReuse([{ name: "a", file: "f.ts", existing: "g.ts:1" }], 2)).toContain(
      "`a` in f.ts may duplicate g.ts:1",
    );
    expect(describeReuse([], 2)).toContain("2 shortcuts marked");
  });
});
