// @no-shell
import { expect, it } from "vitest";
import { alive } from "./setup/caseStop";

const steps: number[] = [];
let stopped = false;
// quarantine: srinivas until 2027-03-31: meant to fail, it proves that a case past its time is stopped
it.fails("runs out of time", async () => {
  try { for (;;) { alive(); steps.push(1); await new Promise((r) => setTimeout(r, 5)); } } catch (e) { stopped = true; throw e; }
}, 50);
it("is stopped at its next step, so the case after it is left alone", async () => {
  await new Promise((r) => setTimeout(r, 40));
  const at = steps.length;
  await new Promise((r) => setTimeout(r, 40));
  expect([stopped, steps.length]).toEqual([true, at]);
});
