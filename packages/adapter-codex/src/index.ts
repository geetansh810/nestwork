import { runProcess, type ProcessConfig, type RunHandle } from "@nestwork/adapter-claude";
import { buildArgs, type CodexOptions } from "./args.js";
import { CodexParser } from "./parser.js";

export const TESTED_CODEX_VERSION = "0.177.4";

export * from "./args.js";
export * from "./parser.js";

export function startCodex(options: CodexOptions, config: ProcessConfig = {}): RunHandle {
  return runProcess(
    config.binary ?? "codex",
    buildArgs(options, config.extraArgs),
    options,
    new CodexParser(config.onUnknown ? { onUnknown: config.onUnknown } : {}),
    config,
  );
}
