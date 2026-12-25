// The tools source + its tests live on the `tools` branch and are overlaid locally (see .gitignore). A clean checkout (CI, release worktree) has neither,
// so knip must not judge the tools workspace or the root deps only the overlay uses (otherwise results depend on what is installed).
import { existsSync } from "node:fs";
import type { KnipConfig } from "knip";

const config: KnipConfig = {
  "workspaces": {
    ".": {
      "entry": [
        "src/app/**/*.{ts,tsx}",
        "scripts/**/*.{mts,mjs,ts,js}",
        "test/**/*.{ts,tsx}",
        "desktop/**/*.js",
        "targets/*/expo-target.config.js",
        "vitest.mutation.config.mts",
        "vitest.mutation-demand.config.mts", // loaded by path: `npm run mutation` (scripts/mutation.mjs, Stryker)
        "eval/agentic/validate.mts", // run by path from the script scripts/eval-agentic.mts writes
        "test/fixtures/v287/sync.d.mts" // the types TypeScript loads beside sync.mjs
      ]
    },
    "packages/*": {
      "entry": [
        "*.{ts,tsx,cjs}"
      ]
    },
    // files loaded by path, beside each package's top-level entries
    "packages/forge": { "entry": ["*.{ts,tsx,cjs}", "sdk/bin/*.mts"] }, // command-line tools, run with tsx
    "packages/kit": { "entry": ["*.{ts,tsx,cjs}", "components/doc/editorHtml.web.ts"] }, // the bundler's web variant of editorHtml.ts
    "packages/runtime": { "entry": ["*.{ts,tsx,cjs}", "wasm/spawn.web.ts", "wasm/workerEntry.web.ts"] }, // the web variant, and the Worker it starts by URL
    "packages/tools": {
      "ignoreDependencies": ["@utopia/ai", "@utopia/device", "@utopia/sync"],
      "entry": [
        "*.{ts,tsx}",
        "**/*.{ts,tsx,mts}"
      ]
    }
  },
  "ignore": [
    "public/**",
    "scripts/off.cjs",
    "scripts/tv-off.cjs",
    "games/**",
    "src/games/utopia-game.js",
    "spec/v3/**",
    "scripts/build-tools.mts"
  ],
  "ignoreDependencies": [
    "@typescript/native-preview",
    "web-push",
    "@ai-sdk/provider",
    "@iwer/sem",
    "@typescript-eslint/parser",
    "babel-preset-expo",
    "buffer",
    "cyberchef",
    "cyberchef-grunt",
    "esbuild",
    "expo-modules-core",
    "expo-text-extractor",
    "expo-updates",
    "iwer",
    "js-yaml",
    "jsonpath-plus",
    "tslib",
    "zxing-wasm",
    "jsqr"
  ],
  "ignoreBinaries": [
    "ffmpeg",
    "openssl",
    "adb",
    "pueue",
    "clang", // test/native-sandbox.test.ts compiles the vendored sandbox with the system compiler
    "clang++"
  ],
  "rules": {
    "exports": "warn",
    "types": "warn",
    "files": "warn"
  }
};
if (existsSync("packages/tools/index.ts")) config.ignore = [...(config.ignore as string[]), "test/tools-*.test.ts"];
else {
  config.ignoreWorkspaces = ["packages/tools"];
  config.ignoreDependencies = [...(config.ignoreDependencies as string[]), "@jsquash/webp", "markdown-it"];
}
export default config;
