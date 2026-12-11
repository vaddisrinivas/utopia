import * as Localization from "expo-localization";
import { pluralCategory } from "../../a2ui/functions";
import { en, type Str, type StringKey } from "./en";
import { packProblems } from "./check";
import { LANGUAGES } from "./tables";

export { LANGUAGES, type Lang } from "./tables";
export type { StringKey } from "./en";
export const LANG_KEY = "utopia:lang"; // the Settings choice; unset follows the device
export const PACKS_KEY = "utopia:langPacks"; // installed language packs: { code: { name, strings, rtl? } }
/** An installed language: a JSON file with the same keys as English (`{ "code": "sw", "name": "Kiswahili", "strings": { "settings.title": "Mipangilio" } }`). Over a built-in code it adds to that language; a key it lacks falls back to English. */
export type Pack = { name: string; strings: Record<string, Str>; rtl?: boolean };
const readPacks = (): Record<string, Pack> => { try { return JSON.parse(globalThis.localStorage?.getItem(PACKS_KEY) ?? "{}") as Record<string, Pack>; } catch { return {}; } };
let installed: Record<string, Pack> | undefined;
export const packs = () => (installed ??= readPacks());
/** Every language the person can pick: the built-in ones, then installed packs. */
export const languages = () => [...new Set([...Object.keys(LANGUAGES), ...Object.keys(packs())])];
/** A language's name in itself. */
export const langName = (l: string) => packs()[l]?.name ?? LANGUAGES[l as keyof typeof LANGUAGES]?.[0] ?? l;
const known = (l?: string | null): l is string => !!l && (l in LANGUAGES || l in packs());
/** A language's shell strings: the built-in table with an installed pack over it. */
const table = (l: string): Partial<Record<StringKey, Str>> => ({ ...LANGUAGES[l as keyof typeof LANGUAGES]?.[1], ...(packs()[l]?.strings as Partial<Record<StringKey, Str>>) });

/** Install a language pack from its JSON text; returns its code, or throws what is wrong. The caller reloads, like choosing a language. */
export function installPack(json: string): string {
  let p: { code?: unknown; name?: unknown; rtl?: unknown; strings?: unknown };
  try { p = JSON.parse(json); } catch { throw new Error("That isn't JSON"); }
  const code = String(p?.code ?? "");
  if (!/^[a-z]{2,3}(-[A-Za-z0-9]+)?$/.test(code)) throw new Error('code must be a language code like "sw" or "pt-BR"');
  if (typeof p.name !== "string" || !p.name.trim()) throw new Error("name is required (the language in itself)");
  const bad = packProblems(p.strings);
  if (bad.length) throw new Error(bad.slice(0, 8).join("\n"));
  globalThis.localStorage.setItem(PACKS_KEY, JSON.stringify({ ...packs(), [code]: { name: p.name.trim(), strings: p.strings, ...(p.rtl ? { rtl: true } : {}) } }));
  installed = undefined;
  return code;
}
/** Remove an installed pack (and go back to following the device if it was chosen). */
export function removePack(code: string) {
  const { [code]: _, ...rest } = packs();
  globalThis.localStorage.setItem(PACKS_KEY, JSON.stringify(rest));
  installed = undefined;
  if (globalThis.localStorage.getItem(LANG_KEY) === code) setLang(null);
}

let now: string | undefined;
/** The Settings choice, else the device's first language we have, else English. Read once: a change reloads the app, like Appearance. */
export const lang = (): string => {
  if (now) return now;
  const pick = globalThis.localStorage?.getItem(LANG_KEY), device = Localization.getLocales?.().map((l) => l.languageCode).find(known);
  return (now = known(pick) ? pick : (device ?? "en"));
};
/** Choose a language (null: follow the device). The caller reloads. */
export const setLang = (l: string | null) => {
  if (l) globalThis.localStorage.setItem(LANG_KEY, l);
  else globalThis.localStorage.removeItem(LANG_KEY);
  now = undefined;
};

/** The tag for Intl (dates, numbers, currency, plurals): the device's own region when it speaks this language ("es-MX"), else the language. */
export const locale = () => Localization.getLocales?.().find((l) => l.languageCode === lang())?.languageTag ?? lang();
/** Right-to-left: the shell flips at start-up (I18nManager on phones, `dir` on the web). */
export const rtl = (l: string = lang()) => ["ar", "he", "fa", "ur"].includes(l) || !!packs()[l]?.rtl;

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
/** A string's plural form for `n` in this language, else `other`. */
const form = (s: Str, n: unknown) => (typeof s === "string" ? s : (s[pluralCategory(Number(n) || 0, locale())] ?? s.other));

/** A shell string in the current language, `{name}` filled from `vars` (`{n}` also picks the plural form); a missing one falls back to English. */
export const t = (key: StringKey, vars: Record<string, string | number> = {}) => fill(form(table(lang())[key] ?? en[key], vars.n), vars);
/** The whole table in the current language (English where it has no word yet; a plural's `other`), for system apps at /$sys/t. */
export const strings = (): Record<string, string> => Object.fromEntries(Object.entries({ ...en, ...table(lang()) }).map(([k, v]) => [k, form(v as Str, undefined)]));
