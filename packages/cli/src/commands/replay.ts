import type { Transcript } from "@nestwork/core";
import { withDaemon } from "../connect.js";
import { CliError, ok, type CommandResult } from "../result.js";

/** `owl replay` shows what a run did; `owl why` shows what it was given and why it went that way. */
export async function runTranscript(
  cwd: string,
  method: "run.replay" | "run.why",
  target: string,
  step: string | undefined,
): Promise<CommandResult> {
  const n = step === undefined ? undefined : Number(step);
  if (n !== undefined && !Number.isInteger(n)) throw new CliError("The step is a number.");
  const transcript = await withDaemon(cwd, (s) =>
    s.call<Transcript>(method, { target, ...(n !== undefined && { step: n }) }),
  );
  return ok([transcript.title, "", ...transcript.lines].join("\n"), transcript);
}
