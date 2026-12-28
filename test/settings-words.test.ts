// Settings, its storage page and the permission names in every language Utopia offers, not only the Indian ones: a person who picked Arabic read most of Settings in English.
import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { compile } from "../scripts/lib/catalog";
vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const { untranslated } = await import("../src/shell/strings/localize");
const { LANGUAGES, loadWords } = await import("../src/shell/strings/tables");
const { NAME } = await import("@utopia/runtime/perms");
const json = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const same = json("src/shell/strings/same-words.json") as Record<string, { in?: string[] }>;
const map = json("src/shell/settings/map.json") as Record<string, { title: string; summary?: string }[]>;
const settings = Object.entries(map).filter(([k, v]) => k !== "categories" && Array.isArray(v)).flatMap(([, v]) => v.flatMap((x) => [x.title, x.summary ?? ""])).filter(Boolean);
const CODE = /^(sys\.|\$\{t\(|[\w-]+$)/; // ids, icons, table keys: not words

it.each(Object.keys(LANGUAGES).filter((l) => l !== "en"))("%s", async (l) => {
  await loadWords(l);
  const words = LANGUAGES[l as "ar"][2], own = (s: string) => !!same[s] && (!same[s].in || same[s].in!.includes(l));
  expect(settings.length).toBeGreaterThan(40);
  expect([...settings, ...Object.values(NAME)].filter((s) => (words[s!] ?? s) === s && !own(s!))).toEqual([]);
  expect(untranslated(compile(json("apps/system/storage.utopia.json")), l).filter((s) => !CODE.test(s) && !own(s))).toEqual([]);
});
