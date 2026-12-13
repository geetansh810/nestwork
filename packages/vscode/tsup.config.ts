import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/extension.ts"],
  // VS Code loads CommonJS and provides `vscode` itself; everything else is bundled in.
  format: ["cjs"],
  outExtension: () => ({ js: ".cjs" }),
  external: ["vscode"],
  noExternal: [/^@nestwork\//, "zod"],
  clean: true,
  treeshake: true,
});
