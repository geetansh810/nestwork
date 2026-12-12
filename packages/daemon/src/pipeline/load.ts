import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LineCounter, isNode, parseDocument } from "yaml";
import { NESTWORK_DIR } from "@nestwork/core";
import { BUILTIN_PIPELINES, BUILTIN_PROMPTS } from "@nestwork/library";
import { PipelineSchema, type Pipeline } from "./schema.js";

export class PipelineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PipelineError";
  }
}

export const pipelinePath = (repoRoot: string, name: string) =>
  join(repoRoot, NESTWORK_DIR, "pipelines", `${name}.yaml`);
export const promptPath = (repoRoot: string, file: string) =>
  join(repoRoot, NESTWORK_DIR, "prompts", file);

export function parsePipeline(text: string, file: string): Pipeline {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  const syntax = doc.errors[0];
  if (syntax) {
    throw new PipelineError(
      `${file}:${syntax.linePos?.[0]?.line ?? 1}: ${syntax.message.split("\n")[0]}`,
    );
  }
  const result = PipelineSchema.safeParse(doc.toJS());
  if (result.success) return result.data;
  throw new PipelineError(
    result.error.issues
      .map((issue) => {
        const node = doc.getIn(issue.path, true);
        const offset = isNode(node) ? node.range?.[0] : undefined;
        const line = offset === undefined ? "" : `:${lines.linePos(offset).line}`;
        return `${file}${line}: ${issue.path.join(".") || "(root)"}: ${issue.message}`;
      })
      .join("\n"),
  );
}

/** The repo's own `.nestwork/pipelines/<name>.yaml`, else the built-in one. */
export function loadPipeline(repoRoot: string, name: string): Pipeline {
  const file = pipelinePath(repoRoot, name);
  if (existsSync(file))
    return parsePipeline(
      readFileSync(file, "utf8"),
      join(NESTWORK_DIR, "pipelines", `${name}.yaml`),
    );
  const builtin = BUILTIN_PIPELINES[name];
  if (!builtin)
    throw new PipelineError(
      `No pipeline named "${name}". Looked in .nestwork/pipelines/ and the built-in set.`,
    );
  return parsePipeline(builtin, `built-in ${name}`);
}

export function readPrompt(repoRoot: string, file: string): string {
  const own = promptPath(repoRoot, file);
  if (existsSync(own)) return readFileSync(own, "utf8");
  const builtin = BUILTIN_PROMPTS[file];
  if (!builtin)
    throw new PipelineError(`No prompt file "${file}" in .nestwork/prompts/ or the built-in set.`);
  return builtin;
}
