import { QUICK_PIPELINE_YAML, QUICK_PROMPTS } from "./quick.js";

/** Built-in pipelines by name. A repo's `.nestwork/pipelines/<name>.yaml` takes precedence. */
export const BUILTIN_PIPELINES: Readonly<Record<string, string>> = { quick: QUICK_PIPELINE_YAML };

/** Built-in step prompts by file name. A repo's `.nestwork/prompts/<file>` takes precedence. */
export const BUILTIN_PROMPTS: Readonly<Record<string, string>> = { ...QUICK_PROMPTS };

export { QUICK_PIPELINE_YAML };
