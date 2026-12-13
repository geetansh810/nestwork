export const VERDICTS = ["APPROVE", "CHANGES_NEEDED", "WRONG_REQUIREMENT"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** The tool `--json-schema` answers through. An agent with a tool list needs it named there. */
export const VERDICT_TOOL = "StructuredOutput";

/** What a review step must answer with: passed to `claude --json-schema`. */
export const VERDICT_SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: [...VERDICTS] },
    issues: {
      type: "array",
      items: { type: "string" },
      description: "What must change, most important first. Empty when approved.",
    },
    summary: { type: "string", description: "One or two sentences." },
  },
  required: ["verdict", "issues"],
} as const;

export interface ReviewResult {
  verdict: Verdict;
  issues: string[];
  summary: string;
}

const TAIL_CHARS = 600;
const SUMMARY_CHARS = 300;

const isVerdict = (value: unknown): value is Verdict =>
  typeof value === "string" && (VERDICTS as readonly string[]).includes(value);

/**
 * The verdict from structured output when there is one, else read from the end of the text
 * ("APPROVE", "CHANGES NEEDED", "WRONG REQUIREMENT"). Undefined when the reviewer said neither.
 */
export function readVerdict(structured: unknown, text: string): ReviewResult | undefined {
  if (structured && typeof structured === "object") {
    const o = structured as Record<string, unknown>;
    if (isVerdict(o["verdict"])) {
      return {
        verdict: o["verdict"],
        issues: Array.isArray(o["issues"]) ? o["issues"].map(String) : [],
        summary: typeof o["summary"] === "string" ? o["summary"] : "",
      };
    }
  }
  // A labelled verdict counts wherever it is; unlabelled words only count near the end.
  const labelled = [
    ...text.matchAll(/\bverdict\b[\s:*#-]*(approve|changes[ _]needed|wrong[ _]requirement)\b/gi),
  ].at(-1)?.[1];
  if (labelled) {
    const verdict = labelled.toUpperCase().replace(" ", "_") as Verdict;
    return { verdict, issues: [], summary: text.trim().slice(-SUMMARY_CHARS) };
  }
  const tail = text.slice(-TAIL_CHARS).toUpperCase().replaceAll("_", " ");
  const found = [
    ["WRONG REQUIREMENT", "WRONG_REQUIREMENT"],
    ["CHANGES NEEDED", "CHANGES_NEEDED"],
    ["APPROVE", "APPROVE"],
  ] as const;
  // The last one mentioned wins: reviewers state the verdict at the end.
  let best: { at: number; verdict: Verdict } | undefined;
  for (const [needle, verdict] of found) {
    const at = tail.lastIndexOf(needle);
    if (at >= 0 && (!best || at > best.at)) best = { at, verdict };
  }
  return best
    ? { verdict: best.verdict, issues: [], summary: text.trim().slice(-SUMMARY_CHARS) }
    : undefined;
}

export function formatReview(result: ReviewResult): string {
  const lines = [`VERDICT: ${result.verdict.replaceAll("_", " ")}`];
  if (result.summary) lines.push("", result.summary);
  if (result.issues.length)
    lines.push("", "Issues:", ...result.issues.map((issue, i) => `${i + 1}. ${issue}`));
  return lines.join("\n");
}
