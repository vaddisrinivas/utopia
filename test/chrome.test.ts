// @no-shell
import { readFileSync } from "node:fs";
import { catalogApps, compile } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";

// An app's look is the platform theme plus an optional accent (a lint warning: the renderer ignores these keys, so an older app that has them still opens): components carry no type, spacing, corner or fill of their own.
const app = (extra: object) => (() => {
  const p = compile(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
  const root = p.messages[0].createSurface.components.find((c: { id: string }) => c.id === "root");
  p.messages[0].createSurface.components.push({ id: "zz", component: "Text", text: "hi", ...extra });
  root.children.push("zz");
  return p;
})();
const chrome = (p: UtopiaPackage) => lint(p).filter((m) => /restyle|theme colour/.test(m));

describe("apps keep to the platform's look", () => {
  it("refuses type, spacing, corner and fill overrides on a component", () => {
    for (const k of ["style", "fontSize", "fontFamily", "padding", "paddingHorizontal", "margin", "gap", "borderRadius", "backgroundColor", "lineHeight"]) expect(chrome(app({ [k]: 1 })), k).toHaveLength(1);
  });
  it("allows a theme colour on Text, and refuses a raw one", () => {
    expect(chrome(app({ color: "muted" }))).toEqual([]);
    expect(chrome(app({ color: "#ff0000" }))).toHaveLength(1);
  });
  it("holds for every catalog app", () => {
    const bad = catalogApps().flatMap((p) => chrome(p).map((m) => `${p.utopia.id}: ${m}`));
    expect(bad).toEqual([]);
  }, 60000);
});
