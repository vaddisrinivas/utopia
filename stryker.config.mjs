import { readFileSync } from "node:fs";
// Mutation testing, on demand and nightly (not in per-push CI): `npm run mutation`  (one file: `npm run mutation -- --mutate packages/spec/sign.ts`)
// Stryker changes the code a little (flips a `<`, drops a check) and runs the tests that touch it: a mutant no test notices is a check nobody tests.
// It covers the code where a silent bug costs most: merging (crdt), the wire (sync), signatures (sign) and the app-file checker (package.ts `check()`).
// `break` is the floor: the run fails below it. Raise it as the score rises (docs/contributor/testing.md).
export default {
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  vitest: { configFile: "vitest.mutation.config.mts" },
  mutate: ["packages/runtime/session/crdt.ts", "packages/runtime/session/sync.ts", "packages/spec/sign.ts", "packages/runtime/package.ts"],
  coverageAnalysis: "perTest",
  ignoreStatic: true, // constants and tables are checked by the tests that read them; mutating each one only costs time
  dryRunTimeoutMinutes: 15,
  timeoutMS: 60_000,
  timeoutFactor: 3,
  concurrency: 2,
  tempDirName: "review/stryker-tmp",
  reporters: ["clear-text", "json", "html"],
  jsonReporter: { fileName: "review/mutation/mutation.json" },
  htmlReporter: { fileName: "review/mutation/index.html" },
  thresholds: { high: 85, low: 70, break: JSON.parse(readFileSync("scripts/mutation-floor.json", "utf8")).break }, // the floor: scripts/mutation-floor.json
  disableTypeChecks: "src/**/*.ts",
};
