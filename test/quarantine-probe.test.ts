// Fails on its first attempt and passes on a retry: run by test/flaky-quarantine.test.ts (PROBE=1) to prove a quarantined file is retried. Skipped otherwise.
import { expect, it } from "vitest";

let attempts = 0;
it.runIf(process.env.PROBE)("passes on the second attempt", () => expect(++attempts).toBeGreaterThan(1));
