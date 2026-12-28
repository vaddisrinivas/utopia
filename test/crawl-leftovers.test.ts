// Small things the crawl of every screen found (CRAWL-ANALYSIS L6, L9, L11, L12; L7 is in sys-backup-crash.test.tsx): each stays fixed, in every app.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keptFiles } from "../scripts/lib/catalog";

type Comp = Record<string, unknown> & { id: string; component: string };
const surfaces = ["apps", "apps/system"].flatMap((dir) => (dir === "apps" ? keptFiles() : readdirSync(dir).filter((f) => f.endsWith(".utopia.json"))).flatMap((f) => (JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as { messages: { createSurface?: { surfaceId: string; components: Comp[] } }[] }).messages.flatMap((m) => (m.createSurface ? [{ at: `${dir}/${f}#${m.createSurface.surfaceId}`, comps: m.createSurface.components }] : []))));

it("L6: the note on a wrong game code keeps the page's margin", () => {
  const { comps } = surfaces.find((s) => s.at === "apps/system/play.utopia.json#home")!, root = comps.find((c) => c.id === "root")!;
  expect(root.component).toBe("Page");
});
describe("in every app", () => {
  const all = (test: (c: Comp) => boolean) => surfaces.flatMap((s) => s.comps.filter(test).map((c) => `${s.at} ${c.id}`));
  it("L9: no icon's name is drawn as a word", () => expect(all((c) => c.component === "Text" && typeof c.text === "string" && /^[a-z]+(-[a-z]+)*$/.test(c.text) && c.text.length > 3)).toEqual([]));
  it("no row draws its formula: a field is read, not written out as ${name}", () => expect(all((c) => c.component === "Text" && typeof c.text === "string" && c.text.includes("${"))).toEqual([]));
  it("a list draws its rows with their own part, not with one of the page around it (Learning Lab's ready-made decks were five rows saying 'Decks')", () => {
    const wrong = surfaces.filter((s) => s.at.startsWith("apps/") && !s.at.startsWith("apps/system")).flatMap(({ at, comps }) => {
      const page = new Set(comps.flatMap((c) => [...(Array.isArray(c.children) ? (c.children as string[]) : []), c.child as string]));
      return comps.filter((c) => page.has((c.item as { view?: string } | undefined)?.view ?? "-")).map((c) => `${at} ${c.id}`);
    });
    expect(wrong).toEqual([]);
  });
  it("L11: nothing shows a page of utopia.dev, which is not ours", () => expect(all((c) => /https?:\/\/utopia\.dev/.test(JSON.stringify(c)))).toEqual([]));
  it("L12: what is not a favourite has an empty star, not a crossed-out one", () => expect(all((c) => /star-off/.test(JSON.stringify(c)))).toEqual([]));
});
