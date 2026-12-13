import { describe, expect, it } from "vitest";
import { parseChanges } from "./diff.js";
import { matchesAny } from "./glob.js";
import { riskOf } from "./risk.js";
import { ALLOW_COMMENT, scanSecrets } from "./secrets.js";

const file = (path: string, text: string) => parseChanges("", [{ path, text }]);

describe("parseChanges", () => {
  it("numbers added lines from the hunk header", () => {
    const diff = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -1,2 +10,3 @@",
      " kept",
      "+++added line starting with pluses",
      "-gone",
      "diff --git a/b.test.ts b/b.test.ts",
      "deleted file mode 100644",
      "@@ -1 +0,0 @@",
      "-it()",
    ].join("\n");
    const [a, b] = parseChanges(diff);
    expect(a?.added).toEqual([{ line: 11, text: "++added line starting with pluses" }]);
    expect(a?.removed).toBe(1);
    expect(b).toMatchObject({ path: "b.test.ts", deleted: true, removed: 1 });
  });
});

describe("scanSecrets", () => {
  // Built from parts so this file does not trip the scan itself.
  const awsKey = `AKIA${"ABCDEFGHIJKLMNOP"}`;

  it("finds keys and hard-coded passwords, and reports where without the value", () => {
    const found = scanSecrets(
      file("src/c.ts", `const id = "${awsKey}";\nconst dbPassword = "hunter2hunter2";`),
    );
    expect(found).toEqual([
      { file: "src/c.ts", line: 1, rule: "AWS access key" },
      { file: "src/c.ts", line: 2, rule: "hard-coded secret" },
    ]);
    expect(JSON.stringify(found)).not.toContain("hunter2");
  });

  it("leaves placeholders, environment lookups and allowed lines alone", () => {
    const text = [
      'password: "changeme-please"',
      "apiKey = process.env.API_KEY",
      'token_secret = "${TOKEN_SECRET}"',
      `const id = "${awsKey}"; // ${ALLOW_COMMENT}`,
      "postgres://user:${PASSWORD}@host/db",
    ].join("\n");
    expect(scanSecrets(file("a.ts", text))).toEqual([]);
  });
});

describe("globs and risk", () => {
  it("matches within and across folders", () => {
    expect(matchesAny(".github/workflows/ci.yml", [".github/**"])).toBe(true);
    expect(matchesAny("db/migrations/1.sql", ["**/migrations/**"])).toBe(true);
    expect(matchesAny("deploy/prod.pem", ["*.pem"])).toBe(true);
    expect(matchesAny("src/a/b.ts", ["src/*.ts"])).toBe(false);
  });

  it("calls a small tested change low and a protected one high", () => {
    const small = riskOf(file("src/a.ts", "one"), [".github/**"], 60);
    expect(small).toMatchObject({ level: "low", score: 0 });
    const risky = riskOf(file(".github/workflows/ci.yml", "x"), [".github/**"], 60);
    expect(risky.level).toBe("high");
    expect(risky.protected).toEqual([".github/workflows/ci.yml"]);
  });
});
