import { describe, expect, it } from "vitest";
import { formatReview, readVerdict } from "./verdict.js";

describe("readVerdict", () => {
  it("prefers structured output", () => {
    expect(
      readVerdict({ verdict: "CHANGES_NEEDED", issues: ["a", "b"], summary: "s" }, "APPROVE"),
    ).toEqual({
      verdict: "CHANGES_NEEDED",
      issues: ["a", "b"],
      summary: "s",
    });
  });
  it("finds a labelled verdict at the top of a long answer", () => {
    const text = `# Review\n\n**Verdict: CHANGES NEEDED.** The code is fine.\n\n${"Detail. ".repeat(200)}\n## Before approval\n- run the tests`;
    expect(readVerdict(undefined, text)?.verdict).toBe("CHANGES_NEEDED");
    expect(readVerdict(undefined, `## Verdict\n\n**APPROVE**\n${"x ".repeat(500)}`)?.verdict).toBe(
      "APPROVE",
    );
  });
  it("reads the verdict from the end of the text when there is no structured output", () => {
    expect(readVerdict(undefined, "Looks fine.\n\nAPPROVE")?.verdict).toBe("APPROVE");
    expect(readVerdict(undefined, "Many problems.\nVerdict: changes needed")?.verdict).toBe(
      "CHANGES_NEEDED",
    );
    expect(
      readVerdict(undefined, "This solves the wrong problem.\nWRONG REQUIREMENT")?.verdict,
    ).toBe("WRONG_REQUIREMENT");
  });
  it("the last verdict mentioned wins", () => {
    expect(
      readVerdict(undefined, "I considered APPROVE but in the end: CHANGES NEEDED")?.verdict,
    ).toBe("CHANGES_NEEDED");
  });
  it("is undefined when the reviewer gave none, or an invalid structured verdict", () => {
    expect(readVerdict(undefined, "no opinion")).toBeUndefined();
    expect(readVerdict({ verdict: "MAYBE" }, "")).toBeUndefined();
  });
});

describe("formatReview", () => {
  it("writes a verdict line, the summary and numbered issues", () => {
    expect(
      formatReview({ verdict: "CHANGES_NEEDED", issues: ["one", "two"], summary: "Two problems." }),
    ).toBe("VERDICT: CHANGES NEEDED\n\nTwo problems.\n\nIssues:\n1. one\n2. two");
  });
});
