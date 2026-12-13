export interface CodexOptions {
  cwd: string;
  prompt: string;
  /** The CLI's own default when unset. */
  model?: string;
  /** Read-only steps get a sandbox that refuses writes. */
  readOnly: boolean;
  env?: Record<string, string>;
  logDir?: string;
  runId?: string;
}

export function buildArgs(options: CodexOptions, extraArgs: readonly string[] = []): string[] {
  return [
    "exec",
    "--json",
    "--sandbox",
    options.readOnly ? "read-only" : "workspace-write",
    // Nobody can answer a prompt, and the sandbox already decides what is allowed.
    "-c",
    'approval_policy="never"',
    "-c",
    'web_search="disabled"',
    ...(options.model ? ["--model", options.model] : []),
    ...extraArgs,
    // The prompt may start with a dash; nothing after this is read as a flag.
    "--",
    options.prompt,
  ];
}
