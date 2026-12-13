import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { FALLBACK_IDENTITY, git } from "@nestwork/git";
import { organisationDir, syncRepo } from "./repo.js";

export interface AuditRecord {
  at: number;
  action: "approved" | "rejected" | "merged";
  task: number;
  title: string;
  kind?: string;
  step?: number;
  feedback?: string;
}

const read = (cwd: string, args: string[]) =>
  git(cwd, args).then(
    (out) => out.trim(),
    () => "",
  );

/** The project's name as the team knows it: from its remote, else its folder. */
async function projectName(repoRoot: string): Promise<string> {
  const remote = await read(repoRoot, ["remote", "get-url", "origin"]);
  const name = basename(remote || repoRoot).replace(/\.git$/, "");
  return name.replace(/[^\w.-]/g, "-") || "repo";
}

/**
 * One file per decision, so two developers writing at once never conflict. The commit stays
 * local when the push fails and goes out with the next one.
 */
export async function writeAudit(
  repoRoot: string,
  url: string,
  record: AuditRecord,
): Promise<void> {
  const dir = organisationDir(repoRoot, "audit");
  const unpushed = await read(dir, ["rev-list", "--count", "origin/HEAD..HEAD"]);
  // Syncing resets the clone, so only do it when nothing is waiting to go out.
  if (!unpushed || unpushed === "0") await syncRepo(url, dir);

  const by = {
    name: await read(repoRoot, ["config", "user.name"]),
    email: await read(repoRoot, ["config", "user.email"]),
  };
  const project = await projectName(repoRoot);
  const time = new Date(record.at).toISOString();
  const file = join(
    project,
    time.slice(0, 7),
    `${time.replace(/[:.]/g, "-")}-task-${record.task}-${record.action}.json`,
  );
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(
    join(dir, file),
    `${JSON.stringify({ ...record, at: time, project, by }, null, 2)}\n`,
  );
  await git(dir, ["add", "--", file]);
  // The clone does not see the project's own git settings, and a rebase needs an author too.
  const author = [
    "-c",
    `user.name=${by.name || FALLBACK_IDENTITY.name}`,
    "-c",
    `user.email=${by.email || FALLBACK_IDENTITY.email}`,
  ];
  await git(dir, [
    ...author,
    "commit",
    "--quiet",
    "-m",
    `${record.action}: ${project} task ${record.task}`,
  ]);
  await git(dir, [...author, "pull", "--quiet", "--rebase"]);
  await git(dir, ["push", "--quiet", "origin", "HEAD"]);
}
