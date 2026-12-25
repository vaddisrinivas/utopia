// Settings is three levels deep at most (groups, a group's sections, a section's page) and no setting got lost on the way:
// test/fixtures/settings-before.json lists every section of the flat, six-heading Settings (its words, and the capabilities and actions of its system app).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { byCategory, CATEGORIES, SECTION_META } from "../src/shell/settings/catalog";
import { en } from "../src/shell/strings/en";

type Before = Record<string, { title: string; keywords: string[]; app: string | null; capabilities: string[]; actions: string[] }>;
const before = JSON.parse(readFileSync("test/fixtures/settings-before.json", "utf8")) as Before;
const tree = byCategory(SECTION_META); // level 1: groups; level 2: their sections; level 3: the section's own page (/settings/<id>)
const depth = (id: string) => { const g = tree.find((x) => x.items.some((s) => s.id === id)); return g ? 3 : 0; };

describe("Settings tree", () => {
  it("has at most nine groups, each with an icon, a heading in every language and at least one section", () => {
    expect(tree.length).toBeLessThanOrEqual(9);
    expect(tree.map((g) => g.id)).toEqual(CATEGORIES.map((c) => c.id));
    for (const g of tree) {
      expect(g.icon).toMatch(/^[a-z0-9-]+$/);
      expect(g.items.length).toBeGreaterThan(0);
      expect(en[g.title]).toBeTruthy();
    }
  });
  it("keeps every section reachable within three levels", () => {
    for (const id of Object.keys(before)) expect(depth(id), id).toBe(3);
    expect(SECTION_META.length).toBeGreaterThanOrEqual(Object.keys(before).length);
  });
  it("loses no setting: every word search matched before still matches, and every op of a section's app is still declared", () => {
    for (const [id, was] of Object.entries(before)) {
      const now = SECTION_META.find((m) => m.id === id)!;
      expect(now.title, id).toBe(was.title);
      const have = new Set(now.keywords.split(/\s+/));
      for (const k of was.keywords) expect(have.has(k), `${id}: ${k}`).toBe(true);
      if (!was.app) continue;
      const app = JSON.parse(readFileSync(`apps/system/${was.app}.utopia.json`, "utf8")) as { utopia: { capabilities?: string[]; actions?: Record<string, unknown> } };
      for (const cap of was.capabilities) expect(app.utopia.capabilities, `${id}: ${cap}`).toContain(cap);
      for (const act of was.actions) expect(Object.keys(app.utopia.actions ?? {}), `${id}: ${act}`).toContain(act);
    }
  });
  it("names the group in every language the shell speaks", () => {
    const keys = CATEGORIES.map((c) => c.title);
    for (const lang of ["ar", "de", "es", "fr", "hi", "id", "ja", "kn", "mr", "pt", "ru", "ta", "te", "zh"]) {
      const src = readFileSync(`src/shell/strings/table/${lang}.json`, "utf8");
      for (const k of keys) expect(src, `${lang} ${k}`).toContain(`"${k}":`);
    }
  });
});

// ADR 0061: the Look picker is in Settings > Look & language > Appearance, saved like the other appearance settings.
describe("the Look setting", () => {
  it("is reachable: Look & language holds Appearance, whose page lists the looks and sets one", () => {
    expect(tree.find((g) => g.id === "look")!.items.map((s) => s.id)).toContain("appearance");
    const app = JSON.parse(readFileSync("apps/system/appearance.utopia.json", "utf8")), ids = app.messages[0].createSurface.components.map((c: { id: string }) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["lookHead", "looks", "lookBtn", "lookThumb"]));
    expect(JSON.stringify(app)).toContain('"what":"look"');
    for (const id of ["appearance.look", "appearance.look.classic", "appearance.look.glass", "appearance.look.bento", "appearance.look.spatial"]) expect((en as unknown as Record<string, string>)[id], id).toBeTruthy();
  });
  it("is saved and synced like the language, reset with Appearance, and tried like the other looks", () => {
    expect(readFileSync("packages/device/device.ts", "utf8")).toMatch(/PREFS = \[[^\]]*"utopia:look"/);
    expect(readFileSync("packages/core/trial.ts", "utf8")).toMatch(/appearance: \[[^\]]*LOOK_KEY/);
    expect(readFileSync("src/shell/commands.ts", "utf8")).toMatch(/id: "set_look"/);
  });
});
