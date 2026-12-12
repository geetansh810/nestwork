import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildArgs } from "./args.js";

const base = { cwd: "/repo", prompt: "do it" };

describe("buildArgs", () => {
  it("uses stream-json with --verbose and never --bare by default", () => {
    const args = buildArgs(base);
    expect(args).toEqual(["-p", "do it", "--output-format", "stream-json", "--verbose"]);
    expect(args).not.toContain("--bare");
  });

  it("passes --bare only when asked, for API-key runs", () => {
    expect(buildArgs(base, { bare: true })).toContain("--bare");
  });

  it("adds the optional flags in a stable order", () => {
    const args = buildArgs(
      {
        ...base,
        model: "sonnet",
        resumeSessionId: "s1",
        allowedTools: ["Read", "Bash(pnpm test *)"],
        permissionMode: "dontAsk",
        permissionPrompts: "none",
        settingSources: "project",
        agentsJson: '{"a":{}}',
        appendPrompt: "be brief",
      },
      { extraArgs: ["--effort", "low"] },
    );
    expect(args.slice(5)).toEqual([
      "--model",
      "sonnet",
      "--resume",
      "s1",
      "--allowedTools",
      "Read,Bash(pnpm test *)",
      "--permission-mode",
      "dontAsk",
      "--permission-prompts",
      "none",
      "--setting-sources",
      "project",
      "--agents",
      '{"a":{}}',
      "--append-system-prompt",
      "be brief",
      "--effort",
      "low",
    ]);
  });

  it("reads the prompt file because the CLI has no --append-system-prompt-file", () => {
    const dir = mkdtempSync(join(tmpdir(), "nw-args-"));
    try {
      const file = join(dir, "lean.md");
      writeFileSync(file, "Keep it short.");
      const args = buildArgs({ ...base, appendPromptFile: file, appendPrompt: "extra" });
      expect(args).toContain("Keep it short.\n\nextra");
      expect(args).not.toContain("--append-system-prompt-file");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
