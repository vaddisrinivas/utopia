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
        "packages/*/*.{ts,tsx}",
        "desktop/**/*.js",
        "targets/*/expo-target.config.js",
        "packages/runner/stub.cjs",
        "packages/blocks/workflows/editor.ts",
        "vitest.mutation.config.mts"
      ]
    },
    "packages/tools": {
      "entry": [
        "*.{ts,tsx}",
        "**/*.{ts,tsx}"
      ]
    }
  },
  "ignore": [
    "public/**",
    "scripts/off.cjs",
    "scripts/tv-off.cjs",
    "games/**",
    "src/games/utopia-game.js",
    "spec/v3/**"
  ],
  "ignoreDependencies": [
    "@react-native-ai/apple",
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
    "zxing-wasm"
  ],
  "ignoreUnresolved": [
    "scripts/fast-fix.sh"
  ],
  "ignoreBinaries": [
    "ffmpeg",
    "adb"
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
