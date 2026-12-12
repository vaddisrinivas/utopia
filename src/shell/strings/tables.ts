// Every language's tables, apart from the device lookup so scripts can read them (scripts/check-strings.mts).
import type { Str, StringKey } from "./en";
import { en } from "./en";
import { ar } from "./ar";
import { de } from "./de";
import { es } from "./es";
import { fr } from "./fr";
import { hi } from "./hi";
import { kn } from "./kn";
import { mr } from "./mr";
import { ta } from "./ta";
import { te } from "./te";
import { id } from "./id";
import { ja } from "./ja";
import { pt } from "./pt";
import { ru } from "./ru";
import { zh } from "./zh";

const words = (): Record<string, string> => ({}); // filled by loadWords: the common words of a language ship as their own chunk (they are about 2.4 MB of JSON), loaded for the language in use
type Table = Partial<Record<StringKey, Str>>;
export type Words = Readonly<Record<string, string>>;
const all = {
  en: ["English", en, {}],
  es: ["Español", es, words()],
  fr: ["Français", fr, words()],
  de: ["Deutsch", de, words()],
  pt: ["Português", pt, words()],
  hi: ["हिन्दी", hi, words()],
  te: ["తెలుగు", te, words()],
  mr: ["मराठी", mr, words()],
  kn: ["ಕನ್ನಡ", kn, words()],
  ta: ["தமிழ்", ta, words()],
  zh: ["中文", zh, words()],
  ja: ["日本語", ja, words()],
  ar: ["العربية", ar, words()],
  ru: ["Русский", ru, words()],
  id: ["Bahasa Indonesia", id, words()],
} satisfies Record<string, [string, Table, Words]>;
export type Lang = keyof typeof all;
/** Each language: its name in itself, Utopia's own words, and the common words of app files (words/en.json). A new one is two files here and a line in this list. */
export const LANGUAGES: Record<Lang, readonly [name: string, shell: Table, words: Words]> = all;

const WORDS: Record<string, () => Promise<{ default: Words }>> = {
  ar: () => import("./words/ar.json"), de: () => import("./words/de.json"), es: () => import("./words/es.json"), fr: () => import("./words/fr.json"), hi: () => import("./words/hi.json"),
  kn: () => import("./words/kn.json"), mr: () => import("./words/mr.json"), ta: () => import("./words/ta.json"), te: () => import("./words/te.json"), id: () => import("./words/id.json"),
  ja: () => import("./words/ja.json"), pt: () => import("./words/pt.json"), ru: () => import("./words/ru.json"), zh: () => import("./words/zh.json"),
};
const started = new Set<string>();
/** Loads a language's common words into its table, once; true when this call did, so the caller redraws. English has none. Tests and scripts that read every table await them all first. */
export const loadWords = (l: string): Promise<boolean> => {
  const f = WORDS[l];
  if (!f || started.has(l)) return Promise.resolve(false);
  started.add(l);
  return f().then((m) => { Object.assign(LANGUAGES[l as Lang][2], m.default); return true; });
};
