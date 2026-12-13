import { createHmac, timingSafeEqual } from "node:crypto";
import type { Approval } from "@nestwork/core";

const SIGNATURE_CHARS = 32;

export type Answer = "approve" | "reject";

/**
 * Bound to the repo, the approval and the answer, so a button answers that one question
 * and nothing else. Nothing needs storing: it can be checked again after a restart.
 */
const signature = (secret: string, repoRoot: string, approval: Approval, answer: Answer) =>
  createHmac("sha256", secret)
    .update([repoRoot, approval.id, approval.taskId, approval.requestedAt, answer].join("\n"))
    .digest("hex")
    .slice(0, SIGNATURE_CHARS);

export const signedReply = (
  secret: string,
  repoRoot: string,
  approval: Approval,
  answer: Answer,
): string => `${answer} ${approval.id} ${signature(secret, repoRoot, approval, answer)}`;

/** The pending approval a reply really answers, if any. */
export function readReply(
  reply: string,
  secret: string,
  repoRoot: string,
  pending: readonly Approval[],
): { approval: Approval; answer: Answer } | undefined {
  const [answer, id, given] = reply.trim().split(" ");
  if ((answer !== "approve" && answer !== "reject") || !given) return undefined;
  const approval = pending.find((a) => String(a.id) === id);
  if (!approval) return undefined;
  const expected = Buffer.from(signature(secret, repoRoot, approval, answer));
  const actual = Buffer.from(given);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return undefined;
  return { approval, answer };
}
