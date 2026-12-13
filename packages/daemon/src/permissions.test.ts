import { describe, expect, it } from "vitest";
import { ConfigSchema } from "@nestwork/core";
import { applyProfile } from "./permissions.js";

const step = { allowed: ["Read", "Edit", "Write", "Bash(pnpm test*)"], disallowed: ["WebFetch"] };

describe("applyProfile", () => {
  it("leaves a developer's tools alone", () => {
    expect(applyProfile("full", step, [])).toEqual(step);
  });

  it("limits QA to the test paths", () => {
    expect(applyProfile("tests", step, ["**/*.test.*"])).toEqual({
      allowed: ["Read", "Bash(pnpm test*)", "Edit(**/*.test.*)"],
      disallowed: ["WebFetch", "NotebookEdit"],
    });
  });

  it("takes editing away from a read-only role, even when the step allows it", () => {
    expect(applyProfile("read-only", step, [])).toEqual({
      allowed: ["Read", "Bash(pnpm test*)"],
      disallowed: ["WebFetch", "Edit", "Write", "NotebookEdit"],
    });
  });

  it("does not hand QA editing on a step that asked for none", () => {
    const rules = applyProfile("tests", { allowed: ["Read"], disallowed: [] }, ["**/*.test.*"]);
    expect(rules.allowed).toEqual(["Read"]);
  });

  it("starts with QA on tests and the git role read-only, and can be overridden", () => {
    const { permissions } = ConfigSchema.parse({ permissions: { roles: { qa: "full" } } });
    expect(permissions.roles).toMatchObject({
      qa: "full",
      git: "read-only",
      reviewer: "read-only",
    });
  });
});
