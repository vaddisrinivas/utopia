// @vitest-environment jsdom
// The renderer tests again, in the light palette: theme.ts reads the saved choice once, as it first loads (each test file loads its own copy).
import { expect, it } from "vitest";

localStorage.setItem("utopia:theme", "light");
localStorage.setItem("utopia:look", "classic"); // the default look (Calm glass, ADR 0061) restyles the palette; this file is about the palette itself
const { palettes, theme } = await import("../src/renderer/theme");

it("loads the light palette when that's the saved choice", () => {
  expect(theme.mode).toBe("light");
  expect(theme.color).toMatchObject(palettes.light); // the look adds derived keys (bar, edge, solid…) to the palette
});

await import("./renderer.test");
