// The words of catalog/parts reach a person in their language: every label has words in all of them, a line with a hole ("{{Item}} deleted") is found again in a built app, and an app's own words are left alone.
import { expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { compile } from "../scripts/lib/catalog";
import { labelsOf, partGaps } from "../scripts/gen-words.mjs";
import { core } from "../src/shell/strings/shown";
vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const { localize, untranslated } = await import("../src/shell/strings/localize");
const { loadWords } = await import("../src/shell/strings/tables");
await Promise.all(["hi", "ar"].map(loadWords));

const J = (f: string) => JSON.parse(readFileSync(f, "utf8")), W = "src/shell/strings/words";
const langs = Object.fromEntries(readdirSync(W).filter((f) => !/^(en|more)\./.test(f)).map((f) => [f.slice(0, -5), J(`${W}/${f}`)]));
const has = (s: string, l: Record<string, string>) => l[s] ?? l[core(s)];
const app = (actions: object, components: object[] = []) => ({ spec: "2", name: "Club", description: "", utopia: { id: "club", actions }, messages: [{ createSurface: { surfaceId: "home", components } }] }) as never;
const toast = (p: unknown, a: string) => (p as { utopia: { actions: Record<string, { toast: string }[]> } }).utopia.actions[a][0].toast;

it("a part's label without words in one language is named, with the language", () => {
  const part = { summary: "Not read by a person.", components: [{ id: "a", component: "Text", text: "### Lent out" }, { id: "b", label: "{{app}}" }, { id: "c", text: "${/view/s/late}" }], computed: { "/view/kind": { "@call": "if", args: { condition: true, then: "Kept as data", else: "" } } } };
  expect(labelsOf(part)).toEqual(["### Lent out"]);
  expect(partGaps({ lent: part }, langs, {}, has)).toEqual([]);
  const { "Lent out": _gone, ...ta } = langs.ta;
  expect(partGaps({ lent: part }, { ...langs, ta }, {}, has)).toEqual(['catalog/parts/lent.json: "### Lent out" has no words in ta']);
  expect(partGaps({ lent: part }, { ...langs, ta: { ...ta, "Lent out": "Lent out" } }, {}, has)).toHaveLength(1); // the English copy is no word
  expect(partGaps({ lent: part }, { ...langs, ta }, { "### Lent out": { in: ["ta"], why: "test" } }, has)).toEqual([]);
});

it("a line with a hole is said in the person's language, with the app's own item in it", () => {
  const a = app({ save: [{ toast: "Heron saved" }], remove: [{ toast: "Heron deleted" }], other: [{ toast: "Nothing saved" }], add: [{ toast: "Member saved" }] });
  const hi = localize(a, "hi");
  expect(toast(hi, "save")).toBe(langs.hi["{{Item}} saved"].replace("{{Item}}", "Heron"));
  expect(toast(hi, "remove")).toBe(langs.hi["{{Item}} deleted"].replace("{{Item}}", "Heron"));
  expect(toast(hi, "other")).toBe("Nothing saved"); // not an item called Nothing
  expect(untranslated(a, "hi")).toContain("Heron saved"); // the item is still English, so "Translate this app" asks for it
});

it("a field's key inside an expression is kept as it is", () => {
  const out = localize(app({ a: [{ toast: "${/view/next.0.name} in ${/view/s/days} days" }] }), "ar");
  expect(toast(out, "a")).toContain("${/view/next.0.name}");
  expect(toast(out, "a")).toContain("${/view/s/days}");
  expect(toast(out, "a")).not.toContain(" days");
});

it("a built app shows no part label in English to a person who reads Hindi or Arabic", () => {
  for (const id of ["library-holds", "member-directory", "invoice-followup"].filter((x) => readdirSync("apps").includes(`${x}.utopia.json`))) for (const l of ["hi", "ar"]) {
    const s = JSON.stringify(localize(compile(J(`apps/${id}.utopia.json`)) as never, l));
    for (const en of ["Nothing here yet", " saved\"", " deleted\"", "No matches.", "Say what to add"]) expect(s, `${id} ${l}`).not.toContain(en);
  }
});
