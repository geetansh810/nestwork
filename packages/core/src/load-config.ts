import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { LineCounter, parseDocument, isNode } from "yaml";
import type { ZodError } from "zod";
import { ConfigSchema, type Config } from "./config.js";

export const NESTWORK_DIR = ".nestwork";
export const CONFIG_FILE = "config.yaml";

export class ConfigError extends Error {
  constructor(
    message: string,
    readonly file: string,
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

export function configPath(repoRoot: string): string {
  return join(repoRoot, NESTWORK_DIR, CONFIG_FILE);
}

export function parseConfig(text: string, file = CONFIG_FILE): Config {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });

  const syntax = doc.errors[0];
  if (syntax) {
    const line = syntax.linePos?.[0]?.line;
    throw new ConfigError(
      `${file}${line ? `:${line}` : ""}: ${syntax.message.split("\n")[0]}`,
      file,
    );
  }

  const result = ConfigSchema.safeParse(doc.toJS() ?? {});
  if (result.success) return result.data;
  throw new ConfigError(describeIssues(result.error, doc, lines, file), file);
}

function describeIssues(
  error: ZodError,
  doc: ReturnType<typeof parseDocument>,
  lines: LineCounter,
  file: string,
): string {
  return error.issues
    .map((issue) => {
      const node = doc.getIn(issue.path, true);
      const offset = isNode(node) ? node.range?.[0] : undefined;
      const line = offset === undefined ? undefined : lines.linePos(offset).line;
      const where = issue.path.join(".") || "(root)";
      return `${file}${line ? `:${line}` : ""}: ${where}: ${issue.message}`;
    })
    .join("\n");
}

export function loadConfig(repoRoot: string): Config {
  const file = configPath(repoRoot);
  if (!existsSync(file)) return ConfigSchema.parse({});
  return parseConfig(readFileSync(file, "utf8"), join(NESTWORK_DIR, CONFIG_FILE));
}
