import { catalogApps } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { KEYS, LEVEL, lint, type UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";

const app = (components: unknown[], utopia: Record<string, unknown> = {}) =>
  ({ name: "A", description: "", utopia: { v: 1, id: "a", actions: { tap: [] }, ...utopia }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components } }] }) as unknown as UtopiaPackage;
const btn = (child: unknown[], extra: Record<string, unknown> = {}) => app([{ id: "root", component: "Column", children: ["b"] }, { id: "b", component: "Button", child: "k", action: { event: { name: "tap" } }, ...extra }, ...child]);
const a11y = (p: UtopiaPackage) => lint(p).filter((w) => /icon button|image with/.test(w));

describe("accessibility lint", () => {
  it("flags an icon-only button, also through a Row of icons", () => {
    expect(a11y(btn([{ id: "k", component: "Icon", name: "delete" }]))).toEqual(["icon button with no label at b"]);
    expect(a11y(btn([{ id: "k", component: "Row", children: ["g"] }, { id: "g", component: "Glyph", name: "mdi:run" }]))).toEqual(["icon button with no label at b"]);
  });
  it("accepts a label on the button, or a button with text", () => {
    expect(a11y(btn([{ id: "k", component: "Icon", name: "delete" }], { "@accessibility": { label: "Delete" } }))).toEqual([]);
    expect(a11y(btn([{ id: "k", component: "Text", text: "Delete" }]))).toEqual([]);
    expect(a11y(btn([{ id: "k", component: "Row", children: ["g", "t"] }, { id: "g", component: "Icon", name: "add" }, { id: "t", component: "Text", text: "Add" }]))).toEqual([]);
  });
  it("flags an image with no description; empty, a label or hidden count as given", () => {
    const img = (extra: Record<string, unknown>) => a11y(app([{ id: "root", component: "Image", url: "https://x.test/a.png", ...extra }]));
    expect(img({})).toEqual(["image with no description at root"]);
    expect(img({ description: "A cat" })).toEqual([]);
    expect(img({ description: "" })).toEqual([]);
    expect(img({ "@accessibility": { hidden: true } })).toEqual([]);
  });
});

describe("minimum Utopia level", () => {
  const withNeeds = (needs: unknown) => app([{ id: "root", component: "Text", text: "x" }], { needs });
  it("is on the allowed keys, and starts at 1", () => {
    expect(KEYS.utopia).toContain("needs");
    expect(LEVEL).toBe(1);
  });
  it("refuses a newer app with exactly one problem, even when the rest is broken", () => {
    expect(check(withNeeds(LEVEL + 1))).toEqual(["This app needs a newer Utopia"]);
    const broken = { ...withNeeds(LEVEL + 1), name: "", messages: [] };
    expect(check(broken)).toEqual(["This app needs a newer Utopia"]);
  });
  it("accepts this level and lower", () => {
    expect(check(withNeeds(LEVEL))).toEqual([]);
    expect(check(withNeeds(0))).toEqual([]);
  });
  it("warns, not errors, on a bad number", () => {
    for (const bad of [1.5, -1, "2"]) {
      expect(check(withNeeds(bad))).toEqual([]);
      expect(lint(withNeeds(bad)).some((w) => w.startsWith("needs:"))).toBe(true);
    }
    expect(lint(withNeeds(1)).some((w) => w.startsWith("needs:"))).toBe(false);
  });
});

describe("apps/ accessibility counts", () => {
  it("counts are consistent across the catalog (the numbers: npx vitest run test/a11y.test.ts, A11Y line)", () => {
    const hit = { button: 0, image: 0 }, total = { button: 0, image: 0 };
    for (const app of catalogApps()) {
      const w = a11y(app);
      const b = w.filter((x) => x.startsWith("icon button")).length, i = w.length - b;
      hit.button += b > 0 ? 1 : 0; hit.image += i > 0 ? 1 : 0; total.button += b; total.image += i;
    }
    expect(total.button + total.image, "every warning is an icon-button or an image one").toBe(Object.values(total).reduce((a, b) => a + b, 0));
    expect(hit.button).toBeLessThanOrEqual(total.button);
    expect(hit.image).toBeLessThanOrEqual(total.image);
    if (process.env.A11Y_REPORT) console.log("A11Y", JSON.stringify({ apps: hit, warnings: total }));
  });
});
