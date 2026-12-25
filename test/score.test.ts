// @no-shell
import { readFileSync } from "node:fs";
import { compile } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";
// @ts-expect-error tsx-only script path
import { score, WEIGHTS } from "../scripts/score.mts";

const app = (utopia: Record<string, unknown>, data: Record<string, unknown> = {}, components: unknown[] = []) =>
  ({ name: "P", description: "", utopia: { v: 1, id: "p", ...utopia }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: data, components: [{ id: "root", component: "Column", children: [] }, ...components] } }] }) as unknown as UtopiaPackage;

describe("quality score", () => {
  it("weights sum to 100", () => expect(Object.values(WEIGHTS).reduce((a: number, b: number) => a + b, 0)).toBe(100));
  it("an empty app misses what it can't have, and keeps the rest", () => {
    const r = score(app({ category: "Tools", color: "#7c5cff" }));
    expect(r.missing).toEqual(["widget", "sampleData", "emptyState", "linked", "screens"]);
    expect(r.score).toBe(100 - 15 - 15 - 10 - 10 - 10);
  });
  it("sample data must fit the list shape", () => {
    const ok = app({ lists: { xs: { n: "number" } } }, { xs: [{ id: "1", n: 2 }] });
    const bad = app({ lists: { xs: { n: "number" } } }, { xs: [{ id: "1", n: "two" }] });
    expect(score(ok).missing).not.toContain("sampleData");
    expect(score(bad).missing).toEqual(expect.arrayContaining(["sampleData", "lintClean"]));
  });
  it("an empty state reacts to a list being empty; a draft check doesn't count", () => {
    const watch = (path: string) => ({ id: "e", component: "Text", text: { "@call": "if", args: { condition: { "@call": "isEmpty", args: { value: { "@path": path } } }, then: "Nothing yet", else: "" } } });
    expect(score(app({}, { xs: [{ id: "1" }], draft: "" }, [watch("/xs")])).missing).not.toContain("emptyState");
    expect(score(app({}, { xs: [{ id: "1" }], draft: "" }, [watch("/draft")])).missing).toContain("emptyState");
  });
  it("an unused permission and a colour the renderer can't fix cost points; a pale one doesn't (it is adjusted)", () => {
    expect(score(app({ color: "#ffff00" })).missing).not.toContain("iconContrast");
    const r = score(app({ permissions: ["camera"], color: "yellow" }));
    expect(r.missing).toEqual(expect.arrayContaining(["perms", "iconContrast", "lintClean"]));
  });
  it("a real app scores in range", () => {
    const p = compile(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")));
    const r = score(p);
    expect(r.score).toBeGreaterThan(0);
    expect(r.score).toBeLessThanOrEqual(100);
  });
});
