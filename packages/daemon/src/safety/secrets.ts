import type { SecretFinding } from "@nestwork/core";
import type { FileChange } from "./diff.js";

/** Put this on a line that only looks like a secret. */
export const ALLOW_COMMENT = "nestwork:allow-secret";

const MAX_FINDINGS = 20;

const RULES: { rule: string; pattern: RegExp }[] = [
  { rule: "private key", pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
  { rule: "AWS access key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { rule: "GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{40,})\b/ },
  { rule: "GitLab token", pattern: /\bglpat-[\w-]{20,}\b/ },
  { rule: "Slack token", pattern: /\bxox[baprs]-[\w-]{10,}\b/ },
  { rule: "Google API key", pattern: /\bAIza[\w-]{35}\b/ },
  { rule: "Stripe live key", pattern: /\b[sr]k_live_[A-Za-z0-9]{20,}\b/ },
  { rule: "API secret key", pattern: /\bsk-[\w-]{32,}\b/ },
  { rule: "password in a URL", pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:[^\s:/@'"$<{]{6,}@/i },
  {
    rule: "hard-coded secret",
    pattern:
      /\b\w*(?:secret|passwd|password|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key)\w*["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i,
  },
];

// Values that stand for a secret without being one.
const PLACEHOLDER =
  /example|sample|dummy|fake|test|changeme|placeholder|redacted|your[_-]|x{4,}|\*{4,}|\$\{|<[\w -]+>|process\.env/i;

/** Local patterns only: nothing is sent anywhere, and the value itself is never recorded. */
export function scanSecrets(changes: readonly FileChange[]): SecretFinding[] {
  const out: SecretFinding[] = [];
  for (const change of changes) {
    for (const { line, text } of change.added) {
      if (text.includes(ALLOW_COMMENT)) continue;
      const hit = RULES.find((r) => {
        const match = r.pattern.exec(text);
        return match && !(r.rule === "hard-coded secret" && PLACEHOLDER.test(match[0]));
      });
      if (!hit) continue;
      out.push({ file: change.path, line, rule: hit.rule });
      if (out.length === MAX_FINDINGS) return out;
    }
  }
  return out;
}
