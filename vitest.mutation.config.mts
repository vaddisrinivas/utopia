import { defineConfig } from "vitest/config";
import base from "./vitest.config.mts";

// Stryker's test run: only the tests that exercise crdt, sync, sign and check() (the whole suite would take an hour per pass), with a short fuzz.
// (Not mergeConfig: that would add these files to the base config's include list instead of replacing it.)
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    projects: undefined,
    include: ["test/{crdt,crdtProps,crdtCompact,sync,sign,keys,recovery,install,history,accepts,model,schema,types,computed,lists,migrations,contracts,corpus,fuzz,fuzz-regressions}.test.{ts,tsx}"],
    env: { FC_RUNS: "20" },
    setupFiles: ["test/setup/app.ts"], // the library port and the words, as every test gets; not quarantine.ts: a retried flaky test would hide a surviving mutant
    coverage: undefined,
  },
});
