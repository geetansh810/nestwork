import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.test-tmp/**",
      ".nestwork/**",
      "design/**",
      "reference/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { files: ["**/*.mjs"], languageOptions: { globals: globals.node } },
);
