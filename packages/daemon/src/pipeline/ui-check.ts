import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Whether the requirements end by saying the task changes nothing a person sees. */
export function hasNoUi(taskDir: string): boolean {
  const file = join(taskDir, "REQUIREMENTS.md");
  if (!existsSync(file)) return false;
  // The last such line wins; with none, the step runs.
  const said = [
    ...readFileSync(file, "utf8").matchAll(/^[\s*_`]*UI[*_]*\s*:[\s*_`]*(yes|no)\b/gim),
  ];
  return said.at(-1)?.[1]?.toLowerCase() === "no";
}
