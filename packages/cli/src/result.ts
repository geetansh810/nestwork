/** 0 ok, 1 error, 2 waiting on a person. */
export const EXIT = { ok: 0, error: 1, waiting: 2 } as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** What a command answers: a short human text, the same facts as data for `--json`, and an exit code. */
export interface CommandResult {
  exitCode: ExitCode;
  text: string;
  data: unknown;
}

export const ok = (text: string, data: unknown): CommandResult => ({
  exitCode: EXIT.ok,
  text,
  data,
});

/** An error the person can act on; printed as a plain sentence, never a stack trace. */
export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}
