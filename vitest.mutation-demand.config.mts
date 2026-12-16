import { defineConfig } from "vitest/config";
import base from "./vitest.config.mts";
import { tests } from "./stryker.demand.config.mjs";

// Stryker's on-demand run (scripts/mutation.mjs): only the tests that exercise capabilities, the logic layer and storage. (Not mergeConfig: it would add to the base include list.)
export default defineConfig({
  ...base,
  test: { ...base.test, projects: undefined, include: tests.map((t) => `test/${t}`), env: { FC_RUNS: "20" }, setupFiles: [], coverage: undefined },
});
