import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Config, Task } from "@nestwork/core";
import { FAKE_CLAUDE } from "@nestwork/testkit";
import { startHarness, type Harness } from "../test-helpers.js";
import { resolveAgent } from "../library-lookup.js";
import { schedulerService } from "../scheduler/scheduler.js";
import { PipelineExecutor } from "../pipeline/engine.js";
import { pipelineService } from "../pipeline/reconcile.js";
import { loadOrganisation } from "./organisation.js";
import { organisationService } from "./service.js";

let h: Harness | undefined;
let dir: string;
beforeEach(() => {
  vi.stubEnv("FAKE_CLAUDE_DELAY_MS", "0");
  dir = mkdtempSync(join(tmpdir(), "nw-org-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await h?.close();
  h = undefined;
  rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Org", "-c", "user.email=org@example.com", ...args], {
    cwd,
    encoding: "utf8",
  });

/** A shared repo holding these files, as an organisation would host it. */
function remote(name: string, files: Record<string, string>): string {
  const bare = join(dir, `${name}.git`);
  const work = join(dir, `${name}-work`);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  execFileSync("git", ["clone", "-q", bare, work], { stdio: "ignore" });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(work, file)), { recursive: true });
    writeFileSync(join(work, file), text);
  }
  git(work, "add", "-A");
  git(work, "commit", "-qm", "start");
  git(work, "push", "-q", "origin", "HEAD:main");
  return bare;
}

async function start(policy: string, config: Record<string, unknown> = {}) {
  const url = remote("policy", { "policy.yaml": policy });
  h = await startHarness(
    {
      services: [
        organisationService(),
        pipelineService(),
        schedulerService({ executor: new PipelineExecutor(), spacingMs: 0, sampleMs: 100 }),
      ],
    },
    {
      claude: { binary: FAKE_CLAUDE },
      gates: { test: "true", lint: "true", types: "true" },
      organisation: { policy: url },
      ...config,
    },
  );
  return h;
}

const harness = () => {
  if (!h) throw new Error("the harness is not started");
  return h;
};
const call = <T>(method: string, params?: unknown) => harness().client.call<T>(method, params);

describe("an organisation's policy", () => {
  it("applies on top of the repo's config, whatever the repo asks for", async () => {
    await start("maxMode: gated\nallowedModels: [haiku]\n", { mode: "night" });
    expect(await call<Config>("config.get")).toMatchObject({ mode: "gated" });
    await expect(call("mode.set", { mode: "night" })).rejects.toThrow("at most gated");
    await call("mode.set", { mode: "step" });
  });

  it("refuses a pipeline without the steps it requires", async () => {
    await start("requiredSteps: [code review]\n");
    await expect(call("run.enqueue", { title: "Add a thing" })).rejects.toThrow(
      'requires "code review"',
    );
    await expect(
      call("run.enqueue", { title: "Add a thing", track: "feature" }),
    ).resolves.toBeTruthy();
  });

  it("runs only allowed models, and records each decision in the audit repo", async () => {
    const audit = remote("audit", { "README.md": "# Audit\n" });
    await start(`allowedModels: [haiku]\naudit: ${audit}\n`);
    const store = harness().daemon.eventStore;
    const task = await call<Task>("run.enqueue", { title: "Add dark mode [fake:plain]" });
    await vi.waitFor(() => expect(store.task(task.id)?.state).toBe("needs_you"), 45_000);
    for (const run of store.runs()) expect(run.model).toContain("haiku");
    await call("reject", { target: task.id, feedback: "Smaller please" });

    const log = () => git(audit, "log", "--name-only", "--format=%s", "main");
    await vi.waitFor(() => expect(log()).toContain("rejected:"), 30_000);
    const file = log()
      .split("\n")
      .find((l) => l.endsWith("-rejected.json"));
    const record = JSON.parse(git(audit, "show", `main:${file}`)) as Record<string, unknown>;
    expect(record).toMatchObject({ action: "rejected", task: task.id, feedback: "Smaller please" });
    expect(record["by"]).toHaveProperty("email");
    expect(git(audit, "log", "-1", "--format=%an", "main").trim()).toBe("Nestwork");
  });

  it("shares agents from the registry, behind the repo's and the developer's own", async () => {
    const registry = remote("registry", {
      "agents/reviewer.md":
        "---\nname: reviewer\ndescription: Ours\nmodel: sonnet\ntools: Read\n---\nReview our way.\n",
    });
    await start(`registry: ${registry}\n`);
    const repoRoot = harness().repo.dir;
    expect(resolveAgent("reviewer", { repoRoot })).toMatchObject({ source: "team" });
    mkdirSync(join(repoRoot, ".claude", "agents"), { recursive: true });
    writeFileSync(
      join(repoRoot, ".claude", "agents", "reviewer.md"),
      "---\nname: reviewer\ndescription: Repo\nmodel: opus\ntools: Read\n---\nRepo way.\n",
    );
    expect(resolveAgent("reviewer", { repoRoot })).toMatchObject({ source: "repo" });
  });

  it("keeps the last copy when the repo is unreachable, and refuses to run with none", async () => {
    const url = remote("policy", { "policy.yaml": "maxMode: step\n" });
    const repo = join(dir, "project");
    mkdirSync(repo);
    await loadOrganisation(repo, url);
    rmSync(url, { recursive: true, force: true });
    const again = await loadOrganisation(repo, url);
    expect(again.policy?.maxMode).toBe("step");
    expect(again.warnings[0]).toContain("last copy");

    const empty = join(dir, "other");
    mkdirSync(empty);
    await expect(loadOrganisation(empty, url)).rejects.toThrow("Cannot fetch");
  });
});
