import { fileURLToPath } from "node:url";

/** Path of the fake `claude` script; run it with `node`. */
export const FAKE_CLAUDE = fileURLToPath(new URL("../bin/fake-claude.mjs", import.meta.url));

export const FIXTURES_DIR = fileURLToPath(new URL("../fixtures", import.meta.url));

export const FAKE_CODEX = fileURLToPath(new URL("../bin/fake-codex.mjs", import.meta.url));

/** The `claude` CLI version the committed fixtures were recorded from. */
export const FIXTURE_CLI_VERSION = "2.1.346";
