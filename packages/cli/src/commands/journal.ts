import type { JournalEntry } from "@nestwork/core";
import { withDaemon } from "../connect.js";
import { CliError, ok, type CommandResult } from "../result.js";

const MARK = (e: JournalEntry) => (e.stale ? "~" : e.verified ? "✓" : "?");

const line = (e: JournalEntry) => `${MARK(e)} ${String(e.id).padStart(3)}  ${e.kind}: ${e.text}`;

const ACTIONS = ["list", "verify", "remove", "export"] as const;

export async function runJournal(
  cwd: string,
  action = "list",
  id: string | undefined,
): Promise<CommandResult> {
  if (!(ACTIONS as readonly string[]).includes(action))
    throw new CliError(`Use one of: ${ACTIONS.join(", ")}`);

  if (action === "export") {
    const result = await withDaemon(cwd, (s) =>
      s.call<{ file: string; count: number }>("journal.export"),
    );
    return ok(`Wrote ${result.count} verified notes to ${result.file}`, result);
  }
  if (action === "list") {
    const { entries } = await withDaemon(cwd, (s) =>
      s.call<{ entries: JournalEntry[] }>("journal.list"),
    );
    const text = entries.length
      ? [...entries.map(line), "", "✓ verified  ? hint  ~ code changed since"].join("\n")
      : "The journal is empty.";
    return ok(text, { entries });
  }
  const n = Number(id);
  if (!id || !Number.isInteger(n))
    throw new CliError(`Say which entry: owl journal ${action} <id>`);
  const result = await withDaemon(cwd, (s) =>
    s.call<{ id: number }>(`journal.${action}`, { id: n }),
  );
  return ok(`${action === "verify" ? "Verified" : "Removed"} entry ${n}.`, result);
}
