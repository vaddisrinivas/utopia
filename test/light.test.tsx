// @vitest-environment jsdom
// The renderer tests again, in the light palette: theme.ts reads the saved choice once, as it first loads (each test file loads its own copy).
import { expect, it } from "vitest";

localStorage.setItem("utopia:theme", "light");
const { palettes, theme } = await import("../src/renderer/theme");

it("loads the light palette when that's the saved choice", () => {
  expect(theme.mode).toBe("light");
  expect(theme.color).toEqual(palettes.light);
});

await import("./renderer.test");
