import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BUILTIN_PIPELINES } from "@nestwork/library";
import { createTempRepo, type TempRepo } from "@nestwork/testkit";
import { pipelineUpgrades, upgradePipelines } from "./upgrade-pipelines.js";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

const FILE = ".nestwork/pipelines/feature.yaml";
const current = BUILTIN_PIPELINES["feature"] ?? "";
/** The file as an earlier version wrote it, with a comment and a step of the team's own. */
const old = current
  .replaceAll(', "Bash(gates)"', "")
  .replace("    onlyIf: ui\n", "")
  .replace("steps:\n", "steps: # ours\n");

describe("upgrading a repo's pipeline files", () => {
  it("adds only what is missing and keeps the team's own lines", () => {
    repo = createTempRepo();
    repo.write(FILE, old);
    const [upgrade] = upgradePipelines(repo.dir);
    expect(upgrade?.changes).toContain("build can run the repo's checks");
    expect(upgrade?.changes).toContain("design is skipped when nothing a person sees changes");
    const text = readFileSync(join(repo.dir, FILE), "utf8");
    expect(text).toContain("# ours");
    expect(text.match(/Bash\(gates\)/g)).toHaveLength(current.match(/Bash\(gates\)/g)?.length ?? 0);
    expect(text).toContain("onlyIf: ui");
    expect(pipelineUpgrades(repo.dir)).toEqual([]);
  });

  it("changes nothing in a current copy", () => {
    repo = createTempRepo();
    repo.write(FILE, current);
    expect(pipelineUpgrades(repo.dir)).toEqual([]);
  });
});
