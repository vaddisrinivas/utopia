// Every language's tables, apart from the device lookup so scripts can read them (scripts/check-strings.mts).
import type { Str, StringKey } from "./en";
import { en } from "./en";

const words = (): Record<string, string> => ({}); // filled by loadWords: the common words of a language ship as their own chunk (they are about 2.4 MB of JSON), loaded for the language in use
type Table = Partial<Record<StringKey, Str>>;
export type Words = Readonly<Record<string, string>>;
const shell = (): Table => ({}); // filled by loadWords too: each language's own table ships as its own chunk
const all = {
  en: ["English", en, {}],
  es: ["Español", shell(), words()],
  fr: ["Français", shell(), words()],
  de: ["Deutsch", shell(), words()],
  pt: ["Português", shell(), words()],
  hi: ["हिन्दी", shell(), words()],
  te: ["తెలుగు", shell(), words()],
  mr: ["मराठी", shell(), words()],
  kn: ["ಕನ್ನಡ", shell(), words()],
  ta: ["தமிழ்", shell(), words()],
  zh: ["中文", shell(), words()],
  ja: ["日本語", shell(), words()],
  ar: ["العربية", shell(), words()],
  ru: ["Русский", shell(), words()],
  id: ["Bahasa Indonesia", shell(), words()],
} satisfies Record<string, [string, Table, Words]>;
export type Lang = keyof typeof all;
/** Each language: its name in itself, Utopia's own words, and the common words of app files (words/en.json). A new one is words/<lang>.json, table/<lang>.json and a line in this list and in the two below. */
export const LANGUAGES: Record<Lang, readonly [name: string, shell: Table, words: Words]> = all;

const WORDS: Record<string, () => Promise<{ default: Words }>> = {
  ar: () => import("./words/ar.json"), de: () => import("./words/de.json"), es: () => import("./words/es.json"), fr: () => import("./words/fr.json"), hi: () => import("./words/hi.json"),
  kn: () => import("./words/kn.json"), mr: () => import("./words/mr.json"), ta: () => import("./words/ta.json"), te: () => import("./words/te.json"), id: () => import("./words/id.json"),
  ja: () => import("./words/ja.json"), pt: () => import("./words/pt.json"), ru: () => import("./words/ru.json"), zh: () => import("./words/zh.json"),
};
const SHELL: Record<string, () => Promise<{ default: unknown }>> = {
  ar: () => import("./table/ar.json"), de: () => import("./table/de.json"), es: () => import("./table/es.json"), fr: () => import("./table/fr.json"), hi: () => import("./table/hi.json"),
  kn: () => import("./table/kn.json"), mr: () => import("./table/mr.json"), ta: () => import("./table/ta.json"), te: () => import("./table/te.json"), id: () => import("./table/id.json"),
  ja: () => import("./table/ja.json"), pt: () => import("./table/pt.json"), ru: () => import("./table/ru.json"), zh: () => import("./table/zh.json"),
};
const KEPT = () => import("./as-written.json").then((m) => m.default as Words);
/** `own` with the words language `l` keeps as in English (as-written.json: "*" or "de fr"), stored once for all of them. A translation in its own file wins. */
export const withKept = (l: string, own: Words, kept: Words): Words => ({ ...Object.fromEntries(Object.keys(kept).filter((w) => w && (kept[w] === "*" || kept[w].split(" ").includes(l))).map((w) => [w, w])), ...own });
const started = new Set<string>();
/** Loads a language's own table and common words into its entry, once; true when this call did, so the caller redraws. English has none. Tests and scripts that read every table await them all first. */
export const loadWords = (l: string): Promise<boolean> => {
  const f = WORDS[l];
  if (!f || started.has(l)) return Promise.resolve(false);
  started.add(l);
  return Promise.all([f(), SHELL[l](), KEPT()]).then(([m, t, kept]) => { Object.assign(LANGUAGES[l as Lang][2], withKept(l, m.default, kept)); const { "": _end, ...own } = t.default as Record<string, Str>; Object.assign(LANGUAGES[l as Lang][1], own); return true; }, (e: unknown) => { started.delete(l); throw e; }); // a failed load is tried again
};

/** Share (0..1) of the English common words (words/more.json) that a language's words file has; measured from the data, so a catalog that falls behind shows as Partial without a hand list. */
export const wordCoverage = async (l: string): Promise<number> => {
  const f = WORDS[l];
  if (!f) return 1;
  const [more, own, kept] = await Promise.all([import("./words/more.json"), f(), KEPT()]);
  const have = withKept(l, own.default, kept), list = more.default as string[];
  return list.length ? list.filter((w) => w in have).length / list.length : 1;
};
export const PARTIAL_BELOW = 0.5;
