import js from "@eslint/js";
import tseslint from "typescript-eslint";

const aiSdkImports = {
  group: ["ai", "ai/*", "@ai-sdk/*"],
  message:
    "Only packages/providers and packages/agent-runtime may use the AI SDK. Depend on AgentRuntime instead.",
};

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/.turbo/**",
      "**/node_modules/**",
      "**/.output*/**",
      "**/.nitro*/**",
      "**/.swc/**",
      "**/.next/**",
      "apps/web/out/**",
      "**/next-env.d.ts",
      // Copied in by the shadcn and AI Elements command-line tools.
      "packages/ui/src/components/**",
      "packages/ui/src/hooks/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }],
      // Async functions without await are how synchronous code implements async interfaces.
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
    },
  },
  {
    files: ["**/*.mjs"],
    languageOptions: {
      globals: { console: "readonly", fetch: "readonly", process: "readonly", URL: "readonly" },
    },
  },
  // Package boundaries: the AI SDK stays behind the runtime and provider packages.
  {
    files: [
      "apps/**/*.ts",
      "apps/**/*.tsx",
      "packages/**/*.ts",
      "packages/**/*.tsx",
      "examples/**/*.ts",
    ],
    ignores: ["packages/providers/**", "packages/agent-runtime/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [aiSdkImports] }],
    },
  },
);
