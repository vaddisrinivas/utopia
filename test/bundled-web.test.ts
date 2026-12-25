// @no-shell
// The web build's bundled.web.ts must export everything bundled.ts does that screens import: a missing PRESET_BASE froze Create on web.
import { expect, it } from "vitest";
import * as web from "@utopia/runtime/bundled.web";

it("exports PRESET_BASE (empty: no presets bundled on web) and the catalog", () => {
  expect(web.PRESET_BASE).toEqual({});
  expect(typeof web.catalog).toBe("function");
});
