import { describe, expect, it } from "vitest";
import { parseUnifiedDiff, summariseDiff } from "./diff.js";

const SAMPLE = `diff --git a/src/a.ts b/src/a.ts
index 111..222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -10,4 +10,5 @@ function x() {
 keep
-old line
+new line
+another
 tail
diff --git a/b.txt b/b.txt
new file mode 100644
--- /dev/null
+++ b/b.txt
@@ -0,0 +1,2 @@
+one
+two
`;

describe("parseUnifiedDiff", () => {
  it("numbers lines on both sides and counts additions and deletions", () => {
    const [a, b] = parseUnifiedDiff(SAMPLE);
    expect(a).toMatchObject({ path: "src/a.ts", name: "a.ts", add: 2, del: 1 });
    expect(a?.lines).toEqual([
      { kind: "@", text: "@@ -10,4 +10,5 @@ function x() {" },
      { kind: " ", oldNo: 10, newNo: 10, text: "keep" },
      { kind: "-", oldNo: 11, text: "old line" },
      { kind: "+", newNo: 11, text: "new line" },
      { kind: "+", newNo: 12, text: "another" },
      { kind: " ", oldNo: 12, newNo: 13, text: "tail" },
    ]);
    expect(b).toMatchObject({ path: "b.txt", add: 2, del: 0 });
  });

  it("returns nothing for an empty diff", () => {
    expect(parseUnifiedDiff("")).toEqual([]);
  });
});

describe("summariseDiff", () => {
  it("adds untracked files as all-added and totals everything", () => {
    const summary = summariseDiff(SAMPLE, [{ path: "new/c.ts", text: "x\ny\nz\n" }]);
    expect(summary.files.map((f) => f.path)).toEqual(["src/a.ts", "b.txt", "new/c.ts"]);
    expect(summary.totalAdd).toBe(2 + 2 + 3);
    expect(summary.totalDel).toBe(1);
    expect(summary.files[2]?.lines).toHaveLength(3);
  });

  it("caps very long files", () => {
    const text = `${"line\n".repeat(1000)}`;
    expect(summariseDiff("", [{ path: "big.txt", text }]).files[0]?.lines).toHaveLength(400);
  });
});
