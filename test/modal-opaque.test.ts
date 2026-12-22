import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { theme } from "@utopia/theme/theme";
import { panelStyle } from "@utopia/ui/panel";

// The app menu is a Modal over the page: a translucent card let page text bleed through (full-coverage review, 15 rows).
it("a solid panel uses the opaque surface token, not the translucent fill", () => {
  expect(panelStyle("card", { solid: true }).backgroundColor).toBe(theme.color.solidSurface);
});
it("the Modal card is built solid", () => {
  const src = readFileSync("packages/kit/catalog/basicCatalog.tsx", "utf8");
  expect(src).toMatch(/modalCard: \{ \.\.\.panelStyle\("card", \{ solid: true \}\)/);
  expect(src).toMatch(/style=\{\[s\.modalCard, s\.modal,/);
});
