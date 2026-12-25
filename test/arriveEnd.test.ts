import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// iOS Release: about 1 open in 5 left the arriving view at alpha 0 for good (native view dump), until the end value was also set from JS.
describe("an arrival animation", () => {
  it("sets its end value from JS once the native driver is done", () => {
    expect(readFileSync("packages/core/motion.ts", "utf8")).toMatch(/\.start\(\(\{ finished \}\) => \{ if \(finished\) v\.setValue\(\+on\); \}\)/);
  });
});
