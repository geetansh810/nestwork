import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess, type ProcessConfig, type RunHandle } from "@nestwork/adapter-claude";
import { NO_WEB_POLICY, buildArgs, type GeminiOptions } from "./args.js";
import { GeminiParser } from "./parser.js";

export const TESTED_GEMINI_VERSION = "0.73.0";

export * from "./args.js";
export * from "./parser.js";

export function startGemini(
  options: Omit<GeminiOptions, "policyFile">,
  config: ProcessConfig = {},
): RunHandle {
  // Outside the worktree, where the agent cannot rewrite its own rules.
  const policyDir = mkdtempSync(join(tmpdir(), "nw-gemini-"));
  const policyFile = join(policyDir, "no-web.toml");
  writeFileSync(policyFile, NO_WEB_POLICY);
  const handle = runProcess(
    config.binary ?? "gemini",
    buildArgs({ ...options, policyFile }, config.extraArgs),
    options,
    new GeminiParser(config.onUnknown ? { onUnknown: config.onUnknown } : {}),
    config,
  );
  void handle.done.finally(() => rmSync(policyDir, { recursive: true, force: true }));
  return handle;
}
