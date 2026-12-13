import type { Config } from "@nestwork/core";

/** Tools a night run never gets: nobody is there to judge what a web page says or where a request goes. */
export const NIGHT_DENIED_TOOLS = ["WebFetch", "WebSearch"];

/** Git commands that only read. Anything that changes the repo, or reaches the network, is not here. */
export const READ_ONLY_GIT = [
  "git status*",
  "git diff*",
  "git log*",
  "git show*",
  "git branch --list*",
];

/** In a step's `allowedTools`: the repo's own gate commands, whatever they are called. */
export const GATES_RULE = "Bash(gates)";

export const gateRules = (gates: Config["gates"]): string[] =>
  Object.values(gates)
    .filter((c): c is string => Boolean(c))
    .map((c) => `Bash(${c}*)`);

export const expandGates = (tools: readonly string[], gates: Config["gates"]): string[] =>
  tools.flatMap((t) => (t === GATES_RULE ? gateRules(gates) : [t]));

const isOpenBash = (tool: string) =>
  tool === "Bash" || tool === "Bash(*)" || /^Bash\(\*+\)$/.test(tool);

export interface ToolRules {
  allowed: string[];
  disallowed: string[];
}

/**
 * The step's own tools, cut down for an unattended run: no web tools, no open-ended
 * Bash. A step that may run commands gets only the repo's gate commands and read-only
 * git. Steps that ask for no Bash get none.
 */
export function nightTools(
  stepTools: readonly string[],
  gates: Config["gates"],
  protectedPaths: readonly string[] = [],
): ToolRules {
  const wantsBash = stepTools.some((t) => t === "Bash" || t.startsWith("Bash("));
  const kept = stepTools.filter((t) => !NIGHT_DENIED_TOOLS.includes(t) && !t.startsWith("Bash"));
  const commands = wantsBash
    ? [...gateRules(gates), ...READ_ONLY_GIT.map((c) => `Bash(${c})`)]
    : [];
  const allowed = [...kept, ...commands].filter((t) => !isOpenBash(t));
  // Nobody is there to ask, so protected files are simply out of reach.
  const locked = protectedPaths.map((glob) => `Edit(${glob})`);
  return { allowed, disallowed: [...NIGHT_DENIED_TOOLS, ...locked] };
}
