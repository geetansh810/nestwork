export interface GeminiOptions {
  cwd: string;
  prompt: string;
  model?: string;
  /** Read-only steps run in plan mode, which refuses edits. */
  readOnly: boolean;
  /** A policy file refusing the web tools; written by the runner. */
  policyFile: string;
  env?: Record<string, string>;
  logDir?: string;
  runId?: string;
}

/** Web tools are offered even in plan mode, so they are refused by policy. */
export const NO_WEB_POLICY = `[[rule]]
toolName = ["web_fetch", "google_web_search"]
decision = "deny"
priority = 900
`;

export function buildArgs(options: GeminiOptions, extraArgs: readonly string[] = []): string[] {
  return [
    `--prompt=${options.prompt}`,
    "--output-format",
    "stream-json",
    "--approval-mode",
    options.readOnly ? "plan" : "auto_edit",
    "--policy",
    options.policyFile,
    // A new worktree is not yet trusted, and nobody is there to say so.
    "--skip-trust",
    "--extensions",
    "none",
    ...(options.model ? ["--model", options.model] : []),
    ...extraArgs,
  ];
}
