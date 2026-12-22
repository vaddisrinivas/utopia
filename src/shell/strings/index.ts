import { hook } from "@utopia/util/say";
import * as Localization from "expo-localization";
import { pluralCategory } from "@utopia/a2ui/functions";
import { en, type Str, type StringKey } from "./en";
import { packProblems } from "./check";
import { LANGUAGES, PARTIAL_BELOW, loadWords, wordCoverage } from "./tables";
import { onConfig, writeConfig } from "@utopia/runtime/appsettingsConfig";

export { LANGUAGES,  } from "./tables";
export type { StringKey } from "./en";
export const LANG_KEY = "utopia:lang"; // the Settings choice; unset follows the device
const PACKS_KEY = "utopia:langPacks"; // installed language packs: { code: { name, strings, rtl? } }
/** An installed language: a JSON file with the same keys as English (`{ "code": "sw", "name": "Kiswahili", "strings": { "settings.title": "Mipangilio" } }`). Over a built-in code it adds to that language; a key it lacks falls back to English. */
export type Pack = { name: string; strings: Record<string, Str>; rtl?: boolean };
const readPacks = (): Record<string, Pack> => { try { return JSON.parse(globalThis.localStorage?.getItem(PACKS_KEY) ?? "{}") as Record<string, Pack>; } catch { return {}; } };
let installed: Record<string, Pack> | undefined;
export const packs = () => (installed ??= readPacks());
/** Every language the person can pick: the built-in ones, then installed packs. */
export const languages = () => [...new Set([...Object.keys(LANGUAGES), ...Object.keys(packs())])];
/** A language's name in itself. */
export const langName = (l: string) => packs()[l]?.name ?? LANGUAGES[l as keyof typeof LANGUAGES]?.[0] ?? l;
/** Languages whose words catalog lacks a large share of the English common words (measured once, lazily; redraws when known). */
const partials = new Set<string>();
let measuring: Promise<void> | undefined;
export const isPartial = (l: string): boolean => {
  measuring ??= Promise.all(Object.keys(LANGUAGES).filter((k) => k !== "en").map((k) => wordCoverage(k).then((c) => { if (c < PARTIAL_BELOW) partials.add(k); }))).then(changed);
  return partials.has(l);
};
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

let now: string | undefined, ver = 0;
const watchers = new Set<() => void>();
/** Screens redraw in the new language when this runs (a choice made here, or one that arrived from another device); `langVersion` is the snapshot for useSyncExternalStore. */
export const onLang = (f: () => void) => (watchers.add(f), () => void watchers.delete(f));
export const langVersion = () => ver;
let seen = ""; // the language and digit style last drawn (set when lang() reads them)
const changed = () => (now = undefined, ver++, watchers.forEach((f) => f()));
/** The Settings choice, else the device's first language we have, else English. Cached; a change clears it and redraws, no reload. */
const locales = () => { try { const l = Localization.getLocales?.(); return Array.isArray(l) ? l : []; } catch { return []; } }; // a bare test mock throws on a missing export
export const lang = (): string => {
  if (now) return now;
  const pick = globalThis.localStorage?.getItem(LANG_KEY), device = locales().map((l) => l.languageCode).find(known);
  now = known(pick) ? pick : (device ?? "en");
  void loadWords(now).then((first) => first && changed()); // the language's common words arrive a moment after start-up: redraw when they do
  seen = `${now}|${globalThis.localStorage?.getItem(DIGITS_KEY)}|${globalThis.localStorage?.getItem(CAL_KEY)}`;
  return now;
};
/** Choose a language (null: follow the device). Screens redraw at once; the caller reloads only if the layout direction flips. */
export const setLang = (l: string | null) => {
  mine(() => writeConfig("lang", l ?? undefined)); // the config document (ADR 0065); it keeps LANG_KEY in step
  changed();
};
/** A sync brought another saved language or digit style: show it if it differs from what is on screen. */
export const refreshLang = () => {
  const was = seen;
  now = undefined;
  lang();
  if (seen !== was) changed();
};

let own = false;
const mine = (f: () => void) => { own = true; try { f(); } finally { own = false; } }; // our own write redraws once, below
onConfig(() => own || refreshLang()); // config.write of lang or digits (the assistant, a sync) redraws like the Settings picker

/** The Indian languages and their Unicode number systems, for the optional native digits. Their dates, numbers and money use Indian grouping (1,00,000) and ₹ by default. */
const DIGITS: Record<string, string> = { hi: "deva", mr: "deva", te: "telu", kn: "knda", ta: "tamldec" };
export const INDIC = Object.keys(DIGITS);
export const DIGITS_KEY = "utopia:digits"; // "native" shows ౧౨౩ (Telugu) and so on; unset shows 123
/** Native digits on or off (Indian languages only). */
export const setDigits = (native: boolean) => {
  mine(() => writeConfig("digits", native ? "native" : undefined));
  changed();
};

export const CAL_KEY = "utopia:calendar"; // an Intl calendar id ("islamic-umalqura"); unset is the language's own (Gregorian)
/** The calendars worth offering with a language, besides Gregorian (Intl ids: dates then follow in every Intl format). */
const CALENDARS: Record<string, string[]> = { ar: ["islamic-umalqura", "islamic-civil"], id: ["islamic"], hi: ["indian"], mr: ["indian"], te: ["indian"], kn: ["indian"], ta: ["indian"], zh: ["chinese"], ja: ["japanese"] };
export const calendars = (l: string = lang()) => ["gregory", ...(CALENDARS[l] ?? [])];
/** Pick a calendar (gregory or null: the language's own). */
export const setCalendar = (c: string | null) => {
  mine(() => writeConfig("calendar", c && c !== "gregory" ? c : undefined));
  changed();
};
/** A calendar's name in the current language, from Intl. */
export const calendarName = (c: string) => { try { return new Intl.DisplayNames(locale(), { type: "calendar" }).of(c) ?? c; } catch { return c; } };
const withCal = (tag: string) => { const c = globalThis.localStorage?.getItem(CAL_KEY); return c && calendars().includes(c) ? `${tag}${tag.includes("-u-") ? "" : "-u"}-ca-${c}` : tag; };

/** The tag for Intl (dates, numbers, currency, plurals): the device's own region when it speaks this language ("es-MX"), else the language. An Indian language is its India form ("te-IN": 1,00,000, ₹) with the digit style chosen above. */
export const locale = () => {
  const l = lang();
  return withCal(DIGITS[l] ? `${l}-IN-u-nu-${globalThis.localStorage?.getItem(DIGITS_KEY) === "native" ? DIGITS[l] : "latn"}` : (locales().find((x) => x.languageCode === l)?.languageTag ?? l));
};
/** A date or time in the person's language (dates in Telugu, AM/PM as Intl words it, native digits if chosen). Nothing for an unset or bad date. */
const fmtDate = (d: Date | number | string | undefined, o: Intl.DateTimeFormatOptions = {}) => { const x = d === undefined ? undefined : new Date(d); return x && !Number.isNaN(x.getTime()) ? x.toLocaleDateString(locale(), o) : ""; };
/** "3 hours ago" in the person's language (Intl.RelativeTimeFormat; English words where the engine lacks it). */
export const ago = (at: number) => {
  const s = Math.round((at - Date.now()) / 1000), a = Math.abs(s);
  const [n, unit] = (a < 60 ? [s, "second"] : a < 3600 ? [Math.round(s / 60), "minute"] : a < 86400 ? [Math.round(s / 3600), "hour"] : a < 2592000 ? [Math.round(s / 86400), "day"] : a < 31536000 ? [Math.round(s / 2592000), "month"] : [Math.round(s / 31536000), "year"]) as [number, Intl.RelativeTimeFormatUnit];
  try { return new Intl.RelativeTimeFormat(locale(), { numeric: "auto" }).format(n, unit); } catch { return `${Math.abs(n)} ${unit}${Math.abs(n) === 1 ? "" : "s"} ${n < 0 ? "ago" : "from now"}`; }
};
/** The tag speech wants (dictate, speak): "te-IN" for Telugu, the device's own form elsewhere, "en-US" for plain English. */
export const speechTag = () => {
  const l = lang();
  return DIGITS[l] ? `${l}-IN` : (locales().find((x) => x.languageCode === l)?.languageTag ?? (l === "en" ? "en-US" : l));
};
/** Right-to-left: the shell flips at start-up (I18nManager on phones, `dir` on the web). */
export const rtl = (l: string = lang()) => ["ar", "he", "fa", "ur"].includes(l) || !!packs()[l]?.rtl;

export const fill = (s: string, vars: Record<string, string | number | undefined>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? "") : m));
/** A string's plural form for `n` in this language, else `other`. */
const form = (s: Str, n: unknown) => (typeof s === "string" ? s : (s[pluralCategory(Number(n) || 0, locale())] ?? s.other));

/** A line for the assistant's system prompt: answer in the person's language (nothing for English). */
export const replyIn = () => (lang() === "en" ? "" : `\nReply in ${langName(lang())} (${lang()}), in its own script and everyday wording, unless the person writes in another language. Keep app names, ids and tool arguments as they are.`);

/** A shell string in the current language, `{name}` filled from `vars` (`{n}` also picks the plural form); a missing one falls back to English. */
export const t = (key: StringKey, vars: Record<string, string | number> = {}) => fill(form(table(lang())[key] ?? en[key], vars.n), vars);
/** The whole table in the current language (English where it has no word yet; a plural's `other`), for system apps at /$sys/t. */
export const strings = (): Record<string, string> => Object.fromEntries(Object.entries({ ...en, ...table(lang()) }).map(([k, v]) => [k, form(v as Str, undefined)]));

/** Indian scripts stack vowel signs above and below the line, so a fixed line height needs a fifth more room (or matras clip), and letter-spacing must be 0 (it pulls conjuncts apart). Both read the language at each draw, so a switch needs no reload. */
export const lh = (n: number) => (INDIC.includes(lang()) ? Math.round(n * 1.2) : n);
export const track = (n: number) => (INDIC.includes(lang()) ? 0 : n);
// packages say these through @utopia/util/say: they may not import the shell (ADR 0110)
Object.assign(hook, { t, speechTag, replyIn });
