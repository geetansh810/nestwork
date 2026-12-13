import { execFile } from "node:child_process";
import { cpus, freemem, totalmem } from "node:os";
import { promisify } from "node:util";
import { TESTED_CLAUDE_VERSION } from "@nestwork/adapter-claude";
import { ConfigSchema, loadConfig } from "@nestwork/core";
import {
  isDaemonUp,
  pluginOverlaps,
  loadPipeline,
  loadOrganisation,
  socketPath,
} from "@nestwork/daemon";
import { EXIT, type CommandResult } from "../result.js";
import { pipelineUpgrades } from "./upgrade-pipelines.js";
import { formatRoles, rolesReport, stackNames, type RoleSource } from "./library.js";
import { findRepoRoot } from "./init.js";

const run = promisify(execFile);
const MIN_NODE_MAJOR = 22;
const BYTES_PER_GB = 1024 ** 3;

export type CheckStatus = "ok" | "warn" | "fail";
export interface Check {
  name: string;
  status: CheckStatus;
  detail: string;
}

const MARK: Record<CheckStatus, string> = { ok: "✓", warn: "!", fail: "✗" };

async function output(command: string, args: string[]): Promise<string | undefined> {
  try {
    return (await run(command, args, { timeout: 15_000 })).stdout.trim();
  } catch {
    return undefined;
  }
}

export function compareVersions(
  found: string,
  tested: string,
): "same" | "newer-patch" | "different" {
  if (found === tested) return "same";
  const [fMajor, fMinor] = found.split(".");
  const [tMajor, tMinor] = tested.split(".");
  return fMajor === tMajor && fMinor === tMinor ? "newer-patch" : "different";
}

export async function runDoctor(cwd: string): Promise<CommandResult> {
  const checks: Check[] = [];
  const add = (name: string, status: CheckStatus, detail: string) =>
    checks.push({ name, status, detail });

  const major = Number(process.versions.node.split(".")[0]);
  add(
    "Node",
    major >= MIN_NODE_MAJOR ? "ok" : "fail",
    `${process.versions.node}${major >= MIN_NODE_MAJOR ? "" : ` (needs ${MIN_NODE_MAJOR} or newer)`}`,
  );

  const gitVersion = await output("git", ["--version"]);
  add("git", gitVersion ? "ok" : "fail", gitVersion ?? "not found on PATH");

  let repoRoot: string | undefined;
  try {
    repoRoot = findRepoRoot(cwd);
    add("Repository", "ok", repoRoot);
  } catch {
    add("Repository", "warn", "not inside a git repo; owl init needs one");
  }

  let config = ConfigSchema.parse({});
  if (repoRoot) {
    try {
      config = loadConfig(repoRoot);
    } catch (error) {
      add("Config", "fail", error instanceof Error ? error.message : "cannot be read");
    }
  }
  const binary = config.claude.binary;
  const claudeVersion = (await output(binary, ["--version"]))?.split(" ")[0];
  if (!claudeVersion) {
    add("claude", "fail", `"${binary}" not found. Install Claude Code and sign in.`);
  } else {
    const relation = compareVersions(claudeVersion, TESTED_CLAUDE_VERSION);
    add(
      "claude",
      relation === "different" ? "warn" : "ok",
      relation === "same"
        ? claudeVersion
        : `${claudeVersion} (Nestwork was tested with ${TESTED_CLAUDE_VERSION}${relation === "different" ? "; flags or output may differ" : ""})`,
    );
    const auth = await output(binary, ["auth", "status"]);
    let signedIn: { loggedIn?: boolean; authMethod?: string } = {};
    try {
      signedIn = auth ? (JSON.parse(auth) as typeof signedIn) : {};
    } catch {
      // Older versions print text; treat as unknown below.
    }
    if (signedIn.loggedIn)
      add("claude login", "ok", `signed in (${signedIn.authMethod ?? "unknown method"})`);
    else if (process.env["ANTHROPIC_API_KEY"]) add("claude login", "ok", "using ANTHROPIC_API_KEY");
    else add("claude login", "fail", "not signed in. Run: claude, then /login");
  }

  const cores = cpus().length;
  add(
    "Machine",
    "ok",
    `${cores} cores, ${(totalmem() / BYTES_PER_GB).toFixed(0)} GB RAM (${(freemem() / BYTES_PER_GB).toFixed(1)} GB free)`,
  );

  if (repoRoot && config.organisation.policy) {
    try {
      const { warnings } = await loadOrganisation(repoRoot, config.organisation.policy);
      add(
        "Organisation",
        warnings.length ? "warn" : "ok",
        warnings[0] ?? config.organisation.policy,
      );
    } catch (error) {
      add("Organisation", "fail", error instanceof Error ? error.message : "cannot load policy");
    }
  }

  if (repoRoot) {
    try {
      loadPipeline(repoRoot, "quick");
      add("Pipeline", "ok", "quick");
    } catch (error) {
      add("Pipeline", "fail", error instanceof Error ? error.message : "invalid");
    }
    const outdated = pipelineUpgrades(repoRoot);
    if (outdated.length)
      add(
        "Pipeline files",
        "warn",
        `${outdated.map((u) => u.file.split("/").at(-1)).join(", ")} miss what this version adds. Run: owl init --upgrade`,
      );
    add(
      "Daemon",
      "ok",
      (await isDaemonUp(socketPath(repoRoot))) ? "running" : "not running (owl up starts it)",
    );
  }

  let roles: RoleSource[] = [];
  let stacks: string[] = [];
  if (repoRoot) {
    roles = rolesReport(repoRoot);
    stacks = stackNames(repoRoot);
    const overlaps = pluginOverlaps(repoRoot);
    add(
      "Plugins",
      "ok",
      overlaps.length
        ? `${overlaps.map((o) => o.plugin).join(", ")}: the matching module stays off`
        : "none that overlap a module",
    );
    const missing = roles.filter((r) => r.source === "missing");
    add(
      "Agents",
      missing.length ? "warn" : "ok",
      missing.length
        ? `no agent for: ${missing.map((r) => r.role).join(", ")}`
        : `${roles.length} roles covered`,
    );
  }

  const worst: CheckStatus = checks.some((c) => c.status === "fail")
    ? "fail"
    : checks.some((c) => c.status === "warn")
      ? "warn"
      : "ok";
  const text = [
    ...checks.map((c) => `${MARK[c.status]} ${c.name.padEnd(12)} ${c.detail}`),
    ...(repoRoot && roles.length
      ? [
          "",
          "Roles and where each comes from (repo beats user beats built-in):",
          formatRoles(roles, repoRoot),
          ...(stacks.length ? [`Stack: ${stacks.join(", ")} (skill pack added)`] : []),
        ]
      : []),
    "",
    worst === "fail"
      ? "Fix the ✗ items first."
      : worst === "warn"
        ? "Works, with warnings."
        : "All good.",
  ].join("\n");
  return {
    exitCode: worst === "fail" ? EXIT.error : EXIT.ok,
    text,
    data: { checks, roles, stacks, ok: worst !== "fail" },
  };
}
