import * as Localization from "expo-localization";
import { pluralCategory } from "../../a2ui/functions";
import { en, type Str, type StringKey } from "./en";
import { LANGUAGES, type Lang } from "./tables";

export { LANGUAGES, type Lang } from "./tables";
export type { StringKey } from "./en";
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

/** The tag for Intl (dates, numbers, currency, plurals): the device's own region when it speaks this language ("es-MX"), else the language. */
export const locale = () => Localization.getLocales?.().find((l) => l.languageCode === lang())?.languageTag ?? lang();
/** Right-to-left: the shell flips at start-up (I18nManager on phones, `dir` on the web). */
export const rtl = (l: string = lang()) => ["ar", "he", "fa", "ur"].includes(l);

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
/** A string's plural form for `n` in this language, else `other`. */
const form = (s: Str, n: unknown) => (typeof s === "string" ? s : (s[pluralCategory(Number(n) || 0, locale())] ?? s.other));

/** A shell string in the current language, `{name}` filled from `vars` (`{n}` also picks the plural form); a missing one falls back to English. */
export const t = (key: StringKey, vars: Record<string, string | number> = {}) => fill(form(LANGUAGES[lang()][1][key] ?? en[key], vars.n), vars);
/** The whole table in the current language (English where it has no word yet; a plural's `other`), for system apps at /$sys/t. */
export const strings = (): Record<string, string> => Object.fromEntries(Object.entries({ ...en, ...LANGUAGES[lang()][1] }).map(([k, v]) => [k, form(v as Str, undefined)]));
