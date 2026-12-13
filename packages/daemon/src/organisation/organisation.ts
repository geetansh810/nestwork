import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { POLICY_FILE, parsePolicy, type Policy } from "@nestwork/core";
import { organisationDir, syncRepo } from "./repo.js";

export interface Organisation {
  policy?: Policy;
  /** Set when a repo could not be reached and the last copy is in use. */
  warnings: string[];
}

const reasonOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "unknown error";

/**
 * Fetches the policy and the shared registry. Without even an old copy of the policy this
 * throws: running with no limits is the one thing it must not do.
 */
export async function loadOrganisation(
  repoRoot: string,
  url: string | undefined,
): Promise<Organisation> {
  const registry = organisationDir(repoRoot, "registry");
  if (!url) {
    rmSync(registry, { recursive: true, force: true });
    return { warnings: [] };
  }
  const warnings: string[] = [];
  const dir = organisationDir(repoRoot, "policy");
  try {
    await syncRepo(url, dir);
  } catch (error) {
    if (!existsSync(join(dir, POLICY_FILE))) {
      throw new Error(`Cannot fetch the organisation policy from ${url}: ${reasonOf(error)}`, {
        cause: error,
      });
    }
    warnings.push(`Using the last copy of the organisation policy: ${reasonOf(error)}`);
  }
  const file = join(dir, POLICY_FILE);
  if (!existsSync(file)) throw new Error(`No ${POLICY_FILE} in ${url}`);
  const policy = parsePolicy(readFileSync(file, "utf8"));

  if (!policy.registry) rmSync(registry, { recursive: true, force: true });
  else {
    try {
      await syncRepo(policy.registry, registry);
    } catch (error) {
      warnings.push(`Shared agents and skills were not updated: ${reasonOf(error)}`);
    }
  }
  return { policy, warnings };
}
