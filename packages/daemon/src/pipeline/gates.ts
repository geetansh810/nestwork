import { exec } from "node:child_process";
import type { Config } from "@nestwork/core";

export const GATE_TIMEOUT_MS = 10 * 60_000;
const OUTPUT_TAIL_CHARS = 4000;
const MAX_BUFFER_BYTES = 32 * 1024 * 1024;

export interface GateResult {
  gate: string;
  command: string;
  passed: boolean;
  exitCode: number;
  /** The end of the output, where the failure usually is. */
  output: string;
}

/** Names a step asks for that the config has no entry for: a mistake a retry cannot fix. */
export function unknownChecks(gates: Config["gates"], only: readonly string[] = []): string[] {
  return only.filter((name) => gates[name] === undefined);
}

/** Runs one check command in the worktree. The command comes from the repo's own config. */
export function runCommand(
  command: string,
  cwd: string,
  env: Record<string, string>,
  timeoutMs = GATE_TIMEOUT_MS,
): Promise<{ exitCode: number; output: string }> {
  return new Promise((resolve) => {
    exec(
      command,
      { cwd, env: { ...process.env, ...env }, timeout: timeoutMs, maxBuffer: MAX_BUFFER_BYTES },
      (error, stdout, stderr) => {
        const output = `${stdout}${stderr}`.slice(-OUTPUT_TAIL_CHARS);
        const code = error && typeof error.code === "number" ? error.code : error ? 1 : 0;
        resolve({ exitCode: code, output });
      },
    );
  });
}

export async function runGates(
  gates: Config["gates"],
  cwd: string,
  env: Record<string, string>,
  only?: readonly string[],
  timeoutMs = GATE_TIMEOUT_MS,
): Promise<GateResult[]> {
  const results: GateResult[] = [];
  for (const gate of only ?? Object.keys(gates)) {
    const command = gates[gate];
    if (!command) continue;
    const { exitCode, output } = await runCommand(command, cwd, env, timeoutMs);
    results.push({ gate, command, passed: exitCode === 0, exitCode, output });
  }
  return results;
}

export function describeGates(results: GateResult[]): string {
  if (results.length === 0) return "No checks are configured, so none ran.";
  return results
    .map(
      (r) =>
        `## ${r.gate}: ${r.passed ? "passed" : `failed (exit ${r.exitCode})`}\n\`${r.command}\`${r.passed ? "" : `\n\n${r.output}`}`,
    )
    .join("\n\n");
}
