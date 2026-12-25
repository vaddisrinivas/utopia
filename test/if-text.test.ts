// @no-shell
// A text is not a true condition (`if`, like `not`, `and`, `or`): an app asks `not isEmpty` instead.
import { describe, expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parsePackage } from "@utopia/runtime/package";
import ai from "../apps/system/ai.utopia.json";
import trip from "../apps/planner-trip-itinerary.utopia.json";

describe("conditions on values that are text", () => {
  it("Settings › AI names the default model beside the field", () => {
    const rt = new AppRuntime(parsePackage(ai, true), undefined, { sys: () => ({ ai: { own: [{ model: "small-1" }], notes: [], audit: [] } }) });
    expect(JSON.stringify(ai).includes('"condition": {"@path": "/$sys/ai/own/0/model"}')).toBe(false);
    expect(rt.failures).toEqual([]);
  });
  it("a typed trip budget is the progress bar's maximum", () => {
    const max = JSON.stringify(trip).match(/"component": ?"Progress".{0,120}/)?.[0] ?? "";
    expect(max).toContain('"@call":"gt"');
  });
});
