import type { PermissionProfile } from "@nestwork/core";
import type { ToolRules } from "./pipeline/night-limits.js";

const EDIT_TOOLS = ["Edit", "Write", "NotebookEdit"];
const editsFiles = (tool: string) => EDIT_TOOLS.some((t) => tool === t || tool.startsWith(`${t}(`));

/**
 * What a role may change, whatever its agent file or pipeline step asks for. `tests` swaps open
 * editing for editing under the test paths only: the CLI lets a path rule on Edit cover Write too.
 */
export function applyProfile(
  profile: PermissionProfile,
  rules: ToolRules,
  testPaths: readonly string[],
): ToolRules {
  if (profile === "full") return rules;
  const kept = rules.allowed.filter((t) => !editsFiles(t));
  const wantedEdits = rules.allowed.some(editsFiles);
  if (profile === "tests" && wantedEdits) {
    return {
      allowed: [...kept, ...testPaths.map((glob) => `Edit(${glob})`)],
      disallowed: [...new Set([...rules.disallowed, "NotebookEdit"])],
    };
  }
  return { allowed: kept, disallowed: [...new Set([...rules.disallowed, ...EDIT_TOOLS])] };
}
