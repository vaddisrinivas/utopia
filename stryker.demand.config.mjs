import { readdirSync, readFileSync } from "node:fs";
// Mutation testing on demand (`node scripts/mutation.mjs`): not in CI, not in the release gate (ADR 0059). The nightly config is stryker.config.mjs.
// Scope: the capability registry, the JSON logic layer and the storage layer. Only the tests that mention them run, with a short fuzz.
export const MUTATE = ["packages/runtime/capabilities.ts", "packages/runtime/logic/**/*.ts", "packages/sync/storage/**/*.ts"];
export const OUT = "review/mutation-demand";
export const tests = readdirSync("test").filter((f) => /\.test\.tsx?$/.test(f) && /runtime\/capabilities|runtime\/logic|sync\/storage|\/capabilities["']|\/logic["']/.test(readFileSync(`test/${f}`, "utf8")));
export default {
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  vitest: { configFile: "vitest.mutation-demand.config.mts" },
  mutate: MUTATE,
  coverageAnalysis: "perTest",
  ignoreStatic: true,
  dryRunTimeoutMinutes: 15,
  timeoutMS: 60_000,
  timeoutFactor: 3,
  concurrency: 2,
  tempDirName: "review/stryker-tmp-demand",
  reporters: ["clear-text", "json"],
  jsonReporter: { fileName: `${OUT}/mutation.json` },
  thresholds: { high: 85, low: 70, break: null }, // a report, not a gate
  disableTypeChecks: "src/**/*.ts",
};
