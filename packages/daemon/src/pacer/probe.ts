import { ClaudeRunner } from "@nestwork/adapter-claude";
import { allowedModel, type Config } from "@nestwork/core";

export const PROBE_MODEL = "haiku";
export const PROBE_PROMPT = "Reply with the single word: ok";
export const PROBE_TIMEOUT_MS = 60_000;

/** Tries one tiny run to see whether the plan has room again. */
export type Probe = () => Promise<boolean>;

export function claudeProbe(repoRoot: string, config: () => Config): Probe {
  return async () => {
    const { claude } = config();
    const handle = new ClaudeRunner({ binary: claude.binary, extraArgs: claude.extraArgs }).start({
      cwd: repoRoot,
      prompt: PROBE_PROMPT,
      model: allowedModel(PROBE_MODEL, config().routing.allowed),
      allowedTools: [],
      permissionPrompts: "none",
      settingSources: "project",
    });
    const timer = setTimeout(() => void handle.stop(), PROBE_TIMEOUT_MS);
    try {
      let ok = false;
      for await (const event of handle.events) {
        if (event.type === "run.result") ok = event.data["isError"] === false;
      }
      return ok;
    } finally {
      clearTimeout(timer);
    }
  };
}
