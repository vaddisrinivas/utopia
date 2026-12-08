import * as Localization from "expo-localization";
import { en, type StringKey } from "./en";
import { es } from "./es";

/** Each language with its name in itself and its table; a new one is a file here and a line in this list. */
export const LANGUAGES = { en: ["English", en], es: ["Español", es] } as const;
export type Lang = keyof typeof LANGUAGES;
export const LANG_KEY = "utopia:lang"; // the Settings choice; unset follows the device
const known = (l?: string | null): l is Lang => !!l && l in LANGUAGES;

let now: Lang | undefined;
/** The Settings choice, else the device's first language we have, else English. Read once: a change reloads the app, like Appearance. */
export const lang = (): Lang => {
  if (now) return now;
  const pick = globalThis.localStorage?.getItem(LANG_KEY), device = Localization.getLocales?.().map((l) => l.languageCode).find(known);
  return (now = known(pick) ? pick : (device ?? "en"));
};
/** Choose a language (null: follow the device). The caller reloads. */
export const setLang = (l: Lang | null) => {
  if (l) globalThis.localStorage.setItem(LANG_KEY, l);
  else globalThis.localStorage.removeItem(LANG_KEY);
  now = undefined;
};

/** A shell string in the current language, `{name}` filled from `vars`; a missing one falls back to English. */
export const t = (key: StringKey, vars: Record<string, string | number> = {}) =>
  ((LANGUAGES[lang()][1] as Partial<Record<StringKey, string>>)[key] ?? en[key]).replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
