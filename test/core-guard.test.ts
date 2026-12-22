// The core guard (scripts/core-guard.mts, ADR 0059): what counts as core, and which text links an ADR.
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { accepted, isCore, linked } from "../scripts/core-guard.mts";

describe("core guard", () => {
  it("knows core from the rest", () => {
    expect(["src/renderer/Surface.tsx", "src/a2ui/processor.ts", "src/app/_layout.tsx", "packages/native/registry.ts", "packages/util/brand.ts"].map(isCore)).toEqual([true, true, true, true, true]);
    expect(["src/shell/NavSlot.tsx", "packages/runtime/runtime.ts", "apps/system/nav.utopia.json", "packages/native/device.ts", "test/layout.test.tsx"].map(isCore)).toEqual([false, false, false, false, false]);
  });
  it("reads the ADRs a text links", () => {
    expect(linked("fix the thing (ADR 0036) and adr-0059; see docs/decisions/0053-x.md; ADR 12 is nothing")).toEqual(["0036", "0059", "0053"]);
    expect(linked("size budget follows ADRs 0060, 0061 and 0063")).toEqual(["0060", "0061", "0063"]); // a plural list links each one
  });
  it("finds the Accepted ones", () => {
    expect(accepted().has("0036")).toBe(true);
    expect(accepted().has("9999")).toBe(false);
  });
});
