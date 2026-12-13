// Fails on its first attempt and passes on a retry: run by test/flaky-quarantine.test.ts (PROBE=1) to prove a quarantined file is retried with one seed. Skipped otherwise.
import fc from "fast-check";
import { expect, it } from "vitest";

let attempts = 0;
const seeds: (number | undefined)[] = [];
it.runIf(process.env.PROBE)("passes on the second attempt, with the same property-test seed", () => {
  seeds.push(fc.readConfigureGlobal().seed);
  expect(seeds[0], "a seed is set").toBeTypeOf("number");
  expect(seeds.at(-1)).toBe(seeds[0]);
  expect(++attempts).toBeGreaterThan(1);
});
