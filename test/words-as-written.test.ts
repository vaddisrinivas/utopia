// What a language keeps in English (USD, Notion, a word it shares) stands once in as-written.json, not as a copy in every language file: the web download is full.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { run } from "../scripts/gen-words.mjs";
import { LANGUAGES, loadWords, withKept } from "../src/shell/strings/tables";
import { word } from "../src/shell/strings/word";

const S = "src/shell/strings", json = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const LANGS = Object.keys(LANGUAGES).filter((l) => l !== "en");

it("no language file carries a copy of the English", () => {
  expect(readdirSync(`${S}/words`).filter((f) => !["en.json", "more.json"].includes(f)).flatMap((f) => Object.entries(json(`${S}/words/${f}`)).filter(([k, v]) => k && k === v).map(([k]) => `${f}: ${k}`))).toEqual([]);
});
it("every language's table still has those words, as written, beside its own", async () => {
  const kept = json(`${S}/as-written.json`) as Record<string, string>;
  expect(Object.keys(kept).length).toBeGreaterThan(100);
  for (const l of LANGS) {
    await loadWords(l);
    const table = LANGUAGES[l as "de"][2], own = json(`${S}/words/${l}.json`) as Record<string, string>;
    for (const [w, ls] of Object.entries(kept)) if (w && (ls === "*" || ls.split(" ").includes(l))) expect([l, w, table[w], word(w, {}, l)]).toEqual([l, w, own[w] ?? w, own[w] ?? w]);
    expect((json(`${S}/words/en.json`) as string[]).filter((w) => w && !table[w]), l).toEqual([]);
  }
});
it("a translation in a language file wins over the list", () => {
  expect(withKept("de", { Name: "Bezeichnung" }, { Name: "*", USD: "*", Item: "id pt" })).toEqual({ Name: "Bezeichnung", USD: "USD" });
});
it("gen-words keeps a new word in the list until its translation comes, which is then taken", async () => {
  const d = mkdtempSync(join(tmpdir(), "words-")), put = (f: string, v: unknown) => writeFileSync(join(d, f), JSON.stringify(v)); mkdirSync(join(d, "words"));
  put("words/en.json", ["Yes", "Name", "New", ""]); put("words/de.json", { Yes: "Ja", Name: "Name", "": "" }); put("words/fr.json", { Yes: "Oui", Name: "Nom", "": "" }); put("as-written.json", { "": "" });
  const gen = (o = {}) => run(join(d, "words"), join(d, "untranslated-words.json"), o), at = (f: string) => json(join(d, f));
  await gen();
  expect([at("words/de.json"), at("words/fr.json"), at("as-written.json")]).toEqual([{ Yes: "Ja", "": "" }, { Yes: "Oui", Name: "Nom", "": "" }, { Name: "de", New: "*", "": "" }]);
  expect((await gen({ check: true })).added).toEqual({ de: 0, fr: 0 });
  await gen({ drafts: { de: { New: "Neu" } } });
  expect([at("words/de.json"), at("as-written.json"), at("untranslated-words.json")]).toEqual([{ Yes: "Ja", New: "Neu", "": "" }, { Name: "de", New: "fr", "": "" }, { fr: ["New"] }]);
});
