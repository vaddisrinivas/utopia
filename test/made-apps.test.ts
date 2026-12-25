// A built app is what its source gives, so a change made only to apps/<id>.utopia.json is red here and not lost at the next build.
// Spec apps are also covered by test/spec-coverage; this covers the family variants, every app having a source, and the fixes such a build once dropped.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { build, MARK, variantFiles, type Variant } from "../scripts/lib/familygen.mjs";

const ids = (dir: string, end: string) => readdirSync(dir).filter((f) => f.endsWith(end)).map((f) => f.slice(0, -end.length));
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));

it("every app has a source: a spec or a family variant", () => {
  const from = new Set([...ids("specs/apps", ".spec.json"), ...variantFiles().map((v) => v.id)]);
  expect(ids("apps", ".utopia.json").filter((id) => !from.has(id))).toEqual([]);
});

it("each family variant's app is what its template makes now", () => {
  const off = variantFiles().flatMap((f) => {
    const made = build(read(f.file) as Variant), had = existsSync(made.file) ? read(made.file) : undefined;
    return had?.utopia?.[MARK] && JSON.stringify(had) !== made.text ? [made.file] : [];
  });
  expect(off).toEqual([]);
});

it("notes: a note page has its own way back to the notes", () => {
  const rows = read("apps/notes.utopia.json").messages.flatMap((m: { createSurface?: { components?: { id: string; children?: string[] }[] } }) => m.createSurface?.components ?? []);
  expect(rows.find((c: { id: string }) => c.id === "p_nav").children).toContain("p_back");
});
