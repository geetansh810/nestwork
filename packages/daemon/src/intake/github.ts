import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";

const run = promisify(execFile);
const GH_TIMEOUT_MS = 60_000;
const GH_MAX_BYTES = 8 * 1024 * 1024;

const Issues = z.array(
  z.object({
    number: z.number().int().positive(),
    title: z.string(),
    body: z.string().nullish(),
    url: z.string().min(1),
    author: z.object({ login: z.string() }).nullish(),
  }),
);

export interface Issue {
  number: number;
  title: string;
  body: string;
  url: string;
  author: string;
}

/** Open issues carrying the label, oldest first, through the developer's own signed-in `gh`. */
export async function listIssues(
  repoRoot: string,
  { gh, label, limit }: { gh: string; label: string; limit: number },
): Promise<Issue[]> {
  const args = [
    "issue",
    "list",
    "--state=open",
    `--label=${label}`,
    `--limit=${limit}`,
    "--json=number,title,body,url,author",
  ];
  let out: string;
  try {
    ({ stdout: out } = await run(gh, args, {
      cwd: repoRoot,
      timeout: GH_TIMEOUT_MS,
      maxBuffer: GH_MAX_BYTES,
    }));
  } catch (error) {
    const failed = error as NodeJS.ErrnoException & { stderr?: string };
    if (failed.code === "ENOENT") {
      throw new Error(`"${gh}" is not installed. Install GitHub's CLI, then run: gh auth login`, {
        cause: error,
      });
    }
    throw new Error(`gh could not list issues: ${failed.stderr?.trim() || failed.message}`, {
      cause: error,
    });
  }
  return Issues.parse(JSON.parse(out))
    .map((i) => ({
      number: i.number,
      // One line: it becomes the commit message and the table row.
      title: i.title.replace(/\s+/g, " ").trim(),
      body: i.body ?? "",
      url: i.url,
      author: i.author?.login ?? "unknown",
    }))
    .sort((a, b) => a.number - b.number);
}
