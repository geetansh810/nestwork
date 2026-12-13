import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@nestwork\/(.+)$/,
        replacement: fileURLToPath(new URL("./packages/$1/src/index.ts", import.meta.url)),
      },
    ],
  },
  // Many tests start real child processes (git, fake-claude, a daemon), which is slow under parallel load.
  test: {
    // An empty home, so the developer's own ~/.claude agents and skills never change a result.
    env: { HOME: mkdtempSync(join(tmpdir(), "nw-test-home-")) },
    include: ["packages/*/src/**/*.test.{ts,tsx}"],
    testTimeout: 90_000,
    hookTimeout: 30_000,
  },
});
