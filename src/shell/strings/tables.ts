// Every language's tables, apart from the device lookup so scripts can read them (scripts/check-strings.mts).
import type { Str, StringKey } from "./en";
import { en } from "./en";
import { ar } from "./ar";
import { de } from "./de";
import { es } from "./es";
import { fr } from "./fr";
import { hi } from "./hi";
import { id } from "./id";
import { ja } from "./ja";
import { pt } from "./pt";
import { ru } from "./ru";
import { zh } from "./zh";
import arW from "./words/ar.json";
import deW from "./words/de.json";
import esW from "./words/es.json";
import frW from "./words/fr.json";
import hiW from "./words/hi.json";
import idW from "./words/id.json";
import jaW from "./words/ja.json";
import ptW from "./words/pt.json";
import ruW from "./words/ru.json";
import zhW from "./words/zh.json";

type Table = Partial<Record<StringKey, Str>>;
export type Words = Readonly<Record<string, string>>;
const all = {
  en: ["English", en, {}],
  es: ["Español", es, esW],
  fr: ["Français", fr, frW],
  de: ["Deutsch", de, deW],
  pt: ["Português", pt, ptW],
  hi: ["हिन्दी", hi, hiW],
  zh: ["中文", zh, zhW],
  ja: ["日本語", ja, jaW],
  ar: ["العربية", ar, arW],
  ru: ["Русский", ru, ruW],
  id: ["Bahasa Indonesia", id, idW],
} satisfies Record<string, [string, Table, Words]>;
export type Lang = keyof typeof all;
/** Each language: its name in itself, Utopia's own words, and the common words of app files (words/en.json). A new one is two files here and a line in this list. */
export const LANGUAGES: Record<Lang, readonly [name: string, shell: Table, words: Words]> = all;
