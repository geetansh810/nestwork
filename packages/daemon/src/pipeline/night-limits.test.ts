import { describe, expect, it } from "vitest";
import { buildArgs } from "@nestwork/adapter-claude";
import { GATES_RULE, NIGHT_DENIED_TOOLS, expandGates, nightTools } from "./night-limits.js";

const gates = { test: "pnpm test", lint: "pnpm lint", types: "pnpm tsc --noEmit" };

describe("nightTools", () => {
  it("keeps read and edit tools and drops web access", () => {
    const rules = nightTools(["Read", "Edit", "Write", "Glob", "WebFetch", "WebSearch"], gates);
    expect(rules.allowed).toEqual(["Read", "Edit", "Write", "Glob"]);
    expect(rules.disallowed).toEqual(NIGHT_DENIED_TOOLS);
  });

  it("never allows open-ended Bash, even if the step asks for it", () => {
    for (const bash of ["Bash", "Bash(*)", "Bash(**)"]) {
      const { allowed } = nightTools(["Read", bash], gates);
      expect(allowed).not.toContain(bash);
      expect(allowed).not.toContain("Bash");
    }
  });

  it("gives a step that wants Bash only the gate commands and read-only git", () => {
    const { allowed } = nightTools(["Read", "Bash(rm -rf *)"], gates);
    expect(allowed).toEqual([
      "Read",
      "Bash(pnpm test*)",
      "Bash(pnpm lint*)",
      "Bash(pnpm tsc --noEmit*)",
      "Bash(git status*)",
      "Bash(git diff*)",
      "Bash(git log*)",
      "Bash(git show*)",
      "Bash(git branch --list*)",
    ]);
  });

  it("gives a step that wants no Bash none", () => {
    expect(nightTools(["Read", "Glob"], gates).allowed).toEqual(["Read", "Glob"]);
  });

  it("allows no push or other writing git command", () => {
    const text = nightTools(["Bash"], gates).allowed.join(" ");
    for (const bad of [
      "push",
      "commit",
      "reset",
      "checkout",
      "rebase",
      "clean",
      "fetch",
      "curl",
      "wget",
    ]) {
      expect(text).not.toContain(bad);
    }
  });
});

describe("night run arguments", () => {
  it("passes dontAsk, no prompts and the disallowed web tools", () => {
    const args = buildArgs({
      cwd: "/r",
      prompt: "p",
      allowedTools: ["Read"],
      disallowedTools: NIGHT_DENIED_TOOLS,
      permissionMode: "dontAsk",
      permissionPrompts: "none",
    });
    expect(args).toContain("dontAsk");
    expect(args).toContain("none");
    expect(args[args.indexOf("--disallowedTools") + 1]).toBe("WebFetch,WebSearch");
    expect(args).not.toContain("--bare");
  });
});

describe("expandGates", () => {
  const gates = { test: "npm run test", lint: "npm run lint", types: "" };

  it("turns the gates rule into the repo's own commands", () => {
    expect(expandGates(["Read", GATES_RULE], gates)).toEqual([
      "Read",
      "Bash(npm run test*)",
      "Bash(npm run lint*)",
    ]);
  });
  it("leaves a night run with the same commands and nothing wider", () => {
    expect(nightTools(["Read", GATES_RULE], gates).allowed).not.toContain(GATES_RULE);
    expect(nightTools(["Read", GATES_RULE], gates).allowed).toContain("Bash(npm run test*)");
  });
});
