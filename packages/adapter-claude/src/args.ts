import { readFileSync } from "node:fs";

export interface RunOptions {
  cwd: string;
  prompt: string;
  model?: string;
  /** Agent definitions as a JSON string, passed inline with --agents. */
  agentsJson?: string;
  /** Run the session as this agent (from `--agents`, or one Claude Code finds in the repo or user folders). */
  agent?: string;
  /** JSON Schema the final answer must follow; the parsed object comes back as `structuredOutput`. */
  jsonSchema?: Record<string, unknown>;
  /** A JSON file naming extra MCP servers for this session. */
  mcpConfig?: string;
  /** Plugin folders to load, e.g. the built-in skills. */
  pluginDirs?: string[];
  /** File whose text is appended to the system prompt. */
  appendPromptFile?: string;
  appendPrompt?: string;
  allowedTools?: string[];
  /** Tools removed from the model entirely, e.g. web access on a night run. */
  disallowedTools?: string[];
  permissionMode?: "acceptEdits" | "auto" | "dontAsk" | "manual" | "plan";
  /** `none` denies every permission prompt, for unattended runs. */
  permissionPrompts?: "none" | "host";
  /** Which settings files apply, e.g. `project` to ignore the developer's own allow rules. */
  settingSources?: string;
  resumeSessionId?: string;
  env?: Record<string, string>;
  /** Where raw stdout and stderr are saved. */
  logDir?: string;
  runId?: string;
}

export interface ArgsConfig {
  extraArgs?: string[];
  /**
   * `--bare` skips the claude.ai login, so it is only valid for runs that use an
   * API key. Plan logins must never pass it (plan section 2).
   */
  bare?: boolean;
}

export function buildArgs(options: RunOptions, config: ArgsConfig = {}): string[] {
  const args = ["-p", options.prompt, "--output-format", "stream-json", "--verbose"];
  if (config.bare) args.push("--bare");
  if (options.model) args.push("--model", options.model);
  if (options.resumeSessionId) args.push("--resume", options.resumeSessionId);
  if (options.allowedTools?.length) args.push("--allowedTools", options.allowedTools.join(","));
  if (options.disallowedTools?.length)
    args.push("--disallowedTools", options.disallowedTools.join(","));
  if (options.permissionMode) args.push("--permission-mode", options.permissionMode);
  if (options.permissionPrompts) args.push("--permission-prompts", options.permissionPrompts);
  if (options.settingSources) args.push("--setting-sources", options.settingSources);
  if (options.agent) args.push("--agent", options.agent);
  for (const dir of options.pluginDirs ?? []) args.push("--plugin-dir", dir);
  if (options.mcpConfig) args.push("--mcp-config", options.mcpConfig);
  if (options.jsonSchema) args.push("--json-schema", JSON.stringify(options.jsonSchema));
  if (options.agentsJson) args.push("--agents", options.agentsJson);

  // 2.1.346 has no --append-system-prompt-file, so the file is read here.
  const appended = [
    options.appendPromptFile ? readFileSync(options.appendPromptFile, "utf8") : undefined,
    options.appendPrompt,
  ].filter((part): part is string => Boolean(part));
  if (appended.length) args.push("--append-system-prompt", appended.join("\n\n"));

  args.push(...(config.extraArgs ?? []));
  return args;
}
export const TESTED_CLAUDE_VERSION = "2.1.346";
