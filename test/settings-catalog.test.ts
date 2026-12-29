// Settings landing: every section files under one of the six groups, and search filters by title/keywords.
import { expect, it } from "vitest";
import { CATEGORIES, SECTION_META, byCategory, matches, norm, search } from "../src/shell/settings/catalog";

const CAT_IDS = CATEGORIES.map((c) => c.id);

it("every section has a known category and a unique id", () => {
  const ids = SECTION_META.map((s) => s.id);
  expect(new Set(ids).size).toBe(ids.length); // no duplicate ids
  for (const s of SECTION_META) expect(CAT_IDS).toContain(s.category);
});

it("every category has at least one section", () => {
  const used = new Set(SECTION_META.map((s) => s.category));
  for (const id of CAT_IDS) expect(used.has(id)).toBe(true);
});

it("a blank query keeps every section, in order", () => {
  expect(search(SECTION_META, "").map((s) => s.id)).toEqual(SECTION_META.map((s) => s.id));
  expect(search(SECTION_META, "   ").length).toBe(SECTION_META.length);
});

it("search matches a section title", () => {
  expect(search(SECTION_META, "appearance").map((s) => s.id)).toContain("appearance");
});

it("search matches a keyword, not just the visible title", () => {
  // "theme" is a keyword of Appearance, not its title.
  expect(search(SECTION_META, "theme").map((s) => s.id)).toContain("appearance");
  // "kiosk" is a keyword of the one-app section only.
  expect(search(SECTION_META, "kiosk").map((s) => s.id)).toEqual(["lock"]);
});

it("search ignores case and accents", () => {
  expect(matches({ title: "Idioma", keywords: "café" }, "IDIOMA")).toBe(true);
  expect(matches({ title: "Idioma", keywords: "café" }, "cafe")).toBe(true);
  expect(norm(" CAFÉ ")).toBe("cafe");
});

it("every term must hit (AND, not OR)", () => {
  expect(matches({ title: "Phone features", keywords: "camera nfc" }, "phone camera")).toBe(true);
  expect(matches({ title: "Phone features", keywords: "camera nfc" }, "phone banana")).toBe(false);
});

it("a query that matches nothing yields no sections", () => {
  expect(search(SECTION_META, "zzzznotathing")).toEqual([]);
});

it("byCategory keeps CATEGORIES order and drops empty groups", () => {
  const groups = byCategory(SECTION_META);
  expect(groups.map((g) => g.id)).toEqual(CAT_IDS); // all groups present, in order
  const flat = groups.flatMap((g) => g.items.map((i) => i.id));
  expect(flat.sort()).toEqual(SECTION_META.map((s) => s.id).sort()); // nothing lost
  // After a narrow search only the matching group survives.
  const narrowed = byCategory(search(SECTION_META, "kiosk"));
  expect(narrowed.map((g) => g.id)).toEqual(["privacy"]);
});

it("search finds the options under More, and the ones that moved, by their section", () => {
  const where = (q: string) => search(SECTION_META, q).map((s) => s.id);
  expect(where("webdav")).toContain("storage");
  expect(where("drime")).toContain("storage");
  expect(where("relay")).toEqual(expect.arrayContaining(["storage", "connections"]));
  expect(where("google client")).toEqual(["storage"]); // moved from Connections
  expect(where("encrypt")).toEqual(["backup"]);
  expect(where("model")).toEqual(["ai"]);
  expect(where("ollama")).toEqual(["ai"]);
  expect(where("revoke")).toEqual(["privacy"]); // moved from Apps
  expect(where("relock")).toEqual(["privacy"]);
  expect(where("guided access")).toEqual(["lock"]);
  expect(where("intro")).toEqual(["help"]); // Welcome is a row of Help now
});

it("a term starts a whole word: 'loc' finds Lock, 'ock' does not", () => {
  expect(matches({ title: "Lock", keywords: "kiosk" }, "loc")).toBe(true);
  expect(matches({ title: "Lock", keywords: "kiosk" }, "ock")).toBe(false);
});

it("a search in Japanese, Chinese or Hindi finds a word where it stands, and only that word", () => {
  const find = (title: string, q: string) => matches({ title, keywords: "" }, q);
  expect([find("端末のバックアップ", "バック"), find("键盘快捷键", "快捷"), find("कीबोर्ड शॉर्टकट", "शॉर्ट")]).toEqual([true, true, true]);
  expect(find("भारत षटकोण", "भाषा")).toBe(false); // vowel signs belong to the word: it was cut into भ and ष
});
