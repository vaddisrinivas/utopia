import { ExpressionError, type A2uiFunction } from "@utopia/a2ui";
import { currencyOf } from "@utopia/a2ui/functions";
import { amountText } from "@utopia/util/decimal";
import { loadIcal } from "@utopia/blocks/ical";
import type DecimalT from "decimal.js";
import type { PhoneNumber } from "libphonenumber-js/min";

/**
 * Real data types as app functions (docs/reference/components.md, Functions): money (decimal.js), dates (temporal-polyfill),
 * phones (libphonenumber-js/min), units (convert-units) and text (Intl.Segmenter, Intl.Collator).
 * Each library loads on demand (`loadTypes`, called when an app opens), so none is in the start-up bundle; a call before its
 * library is in fails with a clear error. Amounts are strings in data, never floats.
 */
type Row = Record<string, unknown>;
type Temporal = typeof import("temporal-polyfill").Temporal;
type Convert = { (n: number): { from(u: string): { to(u: string): number } }; (): { describe(u: string): { abbr: string; measure: string } } };

const L: { ics?: true; dec?: typeof DecimalT; tmp?: Temporal; ph?: typeof import("libphonenumber-js/min"); cv?: Convert } = {};
const LOADERS = {
  money: async () => { L.dec ??= (await import("decimal.js")).default.clone({ precision: 40, rounding: 6 }); }, // 6 = half-even
  date: async () => { L.tmp ??= (await import("temporal-polyfill")).Temporal; },
  phone: async () => { L.ph ??= await import("libphonenumber-js/min"); },
  unit: async () => { L.cv ??= ((await import("convert-units")) as unknown as { default: Convert }).default; },
  ics: async () => { await loadIcal(); L.ics = true; }, // calendar and contact files (ical.js)
};
type Lib = keyof typeof LOADERS;
const HAVE = (k: Lib) => ({ money: L.dec, date: L.tmp, phone: L.ph, unit: L.cv, ics: L.ics })[k];

// error-ok: it finds the libraries an app calls, no message
const wanted = (pkg?: unknown) => (pkg === undefined ? (Object.keys(LOADERS) as Lib[]) : [...new Set([...JSON.stringify(pkg).matchAll(/"@call":\s*"(money|date|phone|unit|readIcs|writeIcs|importIcs|readFile|writeFile)(?=[A-Z"])/g)].map((m) => (/Ics|File/.test(m[1]) ? "ics" : m[1]) as Lib))]);
/** True while a library this app calls is not in yet: an action waits for `loadTypes` then. */
export const typesPending = (pkg: unknown) => wanted(pkg).some((k) => !HAVE(k));

/** Load the libraries an app file calls (all of them with no argument). True when something new loaded. */
export async function loadTypes(pkg?: unknown): Promise<boolean> {
  const want = wanted(pkg);
  const todo = want.filter((k) => !HAVE(k));
  await Promise.all(todo.map((k) => LOADERS[k]()));
  return todo.length > 0;
}
const need = <T,>(v: T | undefined, what: string): T => { if (!v) throw new ExpressionError(`${what} is still loading: call loadTypes() first`); return v; };
const bad = (fn: string, why: string): never => { throw new ExpressionError(`${fn}: ${why}`); };
const s = (v: unknown) => (v == null ? "" : String(v));
const zoneOf = (z: unknown) => (z ? s(z) : Intl.DateTimeFormat().resolvedOptions().timeZone);
const OK = { valid: true };
const luhn = (v: string) => /^\d{12,19}$/.test(v) && [...v].reverse().reduce((t, c, i) => t + (i % 2 ? (+c * 2 > 9 ? +c * 2 - 9 : +c * 2) : +c), 0) % 10 === 0;
const gs1 = (v: string) => /^(\d{8}|\d{12,14})$/.test(v) && (10 - ([...v.slice(0, -1)].reverse().reduce((t, c, i) => t + +c * (i % 2 ? 1 : 3), 0) % 10)) % 10 === +v.at(-1)!;
const ID_CHECKS: Record<string, (v: string) => boolean> = {
  luhn, gs1, ean13: (v) => v.length === 13 && gs1(v), isbn13: (v) => /^97[89]/.test(v) && v.length === 13 && gs1(v),
  isbn10: (v) => /^\d{9}[\dXx]$/.test(v) && [...v].reduce((t, c, i) => t + (/x/i.test(c) ? 10 : +c) * (10 - i), 0) % 11 === 0,
  iban: (v) => /^[A-Za-z]{2}\d{2}[A-Za-z0-9]{11,30}$/.test(v) && BigInt([...(v.slice(4) + v.slice(0, 4)).toUpperCase()].map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join("")) % 97n === 1n,
  uuid: (v) => /^[0-9a-f]{32}$/i.test(v),
};
const f = (run: (a: Row, ctx: { locale?: string }) => unknown, returnType: A2uiFunction["returnType"] = "any"): A2uiFunction => ({ returnType, run: (a, ctx) => run(a, ctx ?? {}) });

// ---- money: amounts are decimal strings; half-even rounding by default
const dec = (fn: string, v: unknown) => {
  const D = need(L.dec, "money");
  try { const d = new D(amountText(v)!); if (!d.isFinite()) throw 0; return d; } catch { return bad(fn, `"${s(v)}" is not an amount`); }
};
const MODES: Record<string, number> = { even: 6, up: 4, down: 5, floor: 3, ceil: 2 }; // decimal.js rounding modes: half-even, half-up, half-down, floor, ceil
const round = (fn: string, v: unknown, digits: unknown, mode: unknown) => {
  const m = MODES[s(mode || "even")];
  if (m === undefined) bad(fn, `mode must be one of ${Object.keys(MODES).join(", ")}`);
  return dec(fn, v).toDecimalPlaces(digits == null || digits === "" ? 2 : Number(digits), m as 6);
};

// ---- dates
const PARTIAL = /^(~?)(\d{4})(?:-(\d{2}))?$/;
type Kind = "date" | "datetime" | "instant" | "duration" | "month" | "year" | "approx" | "";
function kindOf(v: unknown): Kind {
  const T = need(L.tmp, "date"), x = s(v).trim();
  try {
    if (/^-?P(?!$)/.test(x)) return T.Duration.from(x) && "duration";
    const p = PARTIAL.exec(x);
    if (p) return p[1] ? (p[3] ? "" : "approx") : p[3] ? (T.PlainYearMonth.from(x), "month") : "year";
    if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return T.PlainDate.from(x) && "date";
    if (x.includes("T") && /(Z|[+-]\d{2}(:?\d{2})?)(\[.*\])?$/i.test(x)) return T.Instant.from(x.replace(/\[.*\]$/, "")) && "instant";
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x)) return T.PlainDateTime.from(x) && "datetime";
  } catch { /* not a date */ }
  return "";
}
const durOf = (fn: string, by: unknown) => {
  const T = need(L.tmp, "date");
  try { return T.Duration.from(by && typeof by === "object" ? (by as Row) : s(by)); } catch { return bad(fn, `"${typeof by === "object" ? JSON.stringify(by) : s(by)}" is not a duration (like P1M, PT90M, or {days: 2})`); }
};
function dateAdd(v: unknown, by: unknown, zone: unknown, sign: 1 | -1): string {
  const T = need(L.tmp, "date"), x = s(v).trim(), k = kindOf(x), d = durOf("dateAdd", by), dd = sign < 0 ? d.negated() : d;
  switch (k) {
    case "date": return T.PlainDate.from(x).add(dd).toString();
    case "datetime": return T.PlainDateTime.from(x).add(dd).toString({ smallestUnit: "minute" });
    case "instant": return T.Instant.from(x).toZonedDateTimeISO(zoneOf(zone)).add(dd).toInstant().toString(); // calendar units follow the zone (a day in a daylight-saving week isn't 24h)
    case "duration": return T.Duration.from(x).add(dd).toString();
    case "month": case "year": case "approx": {
      const [, a, y, m] = PARTIAL.exec(x)!;
      if (dd.hours || dd.minutes || dd.seconds || dd.days || dd.weeks) bad("dateAdd", "a month or year date takes only years and months");
      if (k === "month") return T.PlainYearMonth.from(x).add({ years: dd.years, months: dd.months }).toString();
      if (dd.months) bad("dateAdd", "a year-only date takes only years");
      return `${a}${String(Number(y) + dd.years).padStart(4, "0")}`;
    }
    default: return bad("dateAdd", `"${x}" is not a date, date-time, instant, duration, or partial date`);
  }
}
function dateDiff(a: unknown, b: unknown, unit: unknown, zone: unknown) {
  const T = need(L.tmp, "date"), [x, y] = [s(a).trim(), s(b).trim()], k = kindOf(x);
  if (!k || k !== kindOf(y)) bad("dateDiff", `both must be the same kind (${k || "date"}); got "${x}" and "${y}"`);
  const u = unit ? (s(unit).replace(/s$/, "") as "day") : undefined;
  const o = { largestUnit: u ?? ("hour" as "hour"), roundingMode: "trunc" as const };
  const z = zoneOf(zone);
  const r = k === "date" ? T.PlainDate.from(x).until(T.PlainDate.from(y), { largestUnit: u ?? "day", roundingMode: "trunc" })
    : k === "datetime" ? T.PlainDateTime.from(x).until(T.PlainDateTime.from(y), o)
    : k === "instant" ? T.Instant.from(x).toZonedDateTimeISO(z).until(T.Instant.from(y).toZonedDateTimeISO(z), o)
    : k === "month" ? T.PlainYearMonth.from(x).until(T.PlainYearMonth.from(y), { largestUnit: (u ?? "month") as "month" })
    : bad("dateDiff", `can't subtract two ${k} values`);
  return unit ? Math.trunc(r.total({ unit: u as "day", relativeTo: k === "date" ? T.PlainDate.from(x) : k === "month" ? T.PlainDate.from(`${x}-01`) : k === "datetime" ? T.PlainDateTime.from(x) : T.Instant.from(x).toZonedDateTimeISO(z) })) : r.toString();
}

// ---- text
const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new (Intl as unknown as { Segmenter: new (l?: string, o?: object) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter(undefined, { granularity: "grapheme" }) : null;
// Without Intl.Segmenter (some Hermes builds): a letter with its marks, joined to the next letter through an Indic virama or a joiner. Close, not exact (no emoji sequences).
const FALLBACK = /\P{M}(?:\p{M}*?[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u200D]\p{L})*\p{M}*/gu;
/** The text's user-perceived characters ("తెలుగు" is 3, a family emoji is 1). */
export const graphemes = (t: string, segmenter = seg): string[] => (segmenter ? [...segmenter.segment(t)].map((x) => x.segment) : t.match(FALLBACK) ?? []);
const hasSegmenter = !!seg;

/** Phones: libphonenumber-js min metadata (checks length and prefix per country, not that the line exists). */
const phone = (fn: string, v: unknown, country: unknown): PhoneNumber | undefined => {
  const P = need(L.ph, "phone");
  const c = country ? s(country).toUpperCase() : undefined;
  if (c && !P.getCountries().includes(c as never)) bad(fn, `"${s(country)}" is not a country code`);
  return P.parsePhoneNumberFromString(s(v).trim(), c as never);
};

/** Units: convert-units names (km, lb, F, ...). */
function convert(v: unknown, from: unknown, to: unknown): number {
  const C = need(L.cv, "unit"), n = Number(v);
  if (v === "" || v == null || !Number.isFinite(n)) bad("unitConvert", `"${s(v)}" is not a number`);
  try { return C(n).from(s(from)).to(s(to)); } catch (e) {
    const info = (u: string) => { try { return C().describe(u).measure; } catch { return ""; } }, [a, b] = [info(s(from)), info(s(to))];
    return bad("unitConvert", !a || !b ? `unknown unit "${!a ? s(from) : s(to)}"` : a !== b ? `can't convert ${s(from)} (${a}) to ${s(to)} (${b})` : (e as Error).message);
  }
}

export const typeFunctions: Record<string, A2uiFunction> = {
  // money
  /** Exact a + b of decimal strings: moneyAdd("0.1", "0.2") is "0.3". */
  moneyAdd: f(({ a, b }) => dec("moneyAdd", a).plus(dec("moneyAdd", b)).toFixed(), "string"),
  moneySub: f(({ a, b }) => dec("moneySub", a).minus(dec("moneySub", b)).toFixed(), "string"),
  moneyMul: f(({ a, b }) => dec("moneyMul", a).times(dec("moneyMul", b)).toFixed(), "string"),
  /** Sum of `field` over a list (a list of amounts when no field); empty values count 0. */
  moneySum: f(({ list, field }) => (Array.isArray(list) ? list : []).reduce((t, r) => { const v = field && r && typeof r === "object" ? (r as Row)[s(field)] : r; return v == null || v === "" ? t : t.plus(dec("moneySum", v)); }, dec("moneySum", 0)).toFixed(), "string"),
  /** Round to `digits` (default 2): mode even (default, banker's), up, down, floor or ceil. */
  moneyRound: f(({ value, digits, mode }) => round("moneyRound", value, digits, mode).toFixed(), "string"),
  /** "₹1,234.50" in the device's language: rounded half-even to the currency's own digits first. */
  moneyFormat: f(({ value, currency, locale }, ctx) => {
    const nf = new Intl.NumberFormat(s(locale) || ctx.locale, { style: "currency", currency: !s(currency) || s(currency) === "auto" ? currencyOf(s(locale) || ctx.locale) : s(currency) });
    return nf.format(round("moneyFormat", value, nf.resolvedOptions().maximumFractionDigits, "even").toFixed() as unknown as number); // a decimal string: Intl formats it exactly
  }, "string"),
  // dates
  /** date, datetime, instant, duration, month ("2027-03"), year ("1990"), approx ("~1990"), or "" when it is none of those. */
  dateKind: f(({ value }) => kindOf(value), "string"),
  /** value + a duration ("P1M", "PT90M", or {days: 2}); keeps the kind (a date stays a date, "2027-03" a month). Instants count calendar units in `zone`. */
  dateAdd: f(({ value, by, zone }) => dateAdd(value, by, zone, 1), "string"),
  dateSub: f(({ value, by, zone }) => dateAdd(value, by, zone, -1), "string"),
  /** Duration from a to b ("P3D", "PT2H30M"), or with `unit` (day, hour, month...) a whole number. Both the same kind. */
  dateDiff: f(({ from, to, unit, zone }) => dateDiff(from, to, unit, zone)),
  /** A wall-clock time in a zone as an instant. In a daylight-saving gap or overlap `resolve` must say "earlier" or "later". */
  dateAt: f(({ value, zone, resolve }) => {
    const T = need(L.tmp, "date"), r = s(resolve || "reject");
    if (!["earlier", "later", "reject"].includes(r)) bad("dateAt", 'resolve is "earlier" or "later"');
    try { return T.PlainDateTime.from(s(value)).toZonedDateTime(zoneOf(zone), { disambiguation: r as "reject" }).toInstant().toString(); } catch (e) {
      return bad("dateAt", /ambig|skipped|repeated|disambig|reject|multiple|no such|not exist/i.test((e as Error).message) ? `${s(value)} happens twice or not at all in ${zoneOf(zone)}: set resolve to "earlier" or "later"` : `"${s(value)}" is not a date-time in a valid zone`);
    }
  }, "string"),
  /** An instant as a wall-clock date-time ("2027-03-14T09:30") in `zone`. */
  dateIn: f(({ value, zone }) => {
    const T = need(L.tmp, "date");
    try { return T.Instant.from(s(value)).toZonedDateTimeISO(zoneOf(zone)).toPlainDateTime().toString({ smallestUnit: "minute" }); } catch { return bad("dateIn", `"${s(value)}" is not an instant (2027-03-14T09:30:00Z) or "${zoneOf(zone)}" is not a zone`); }
  }, "string"),
  // validators: {valid, code, message}, as input checks (@checks) or in a rule; an empty value is left to `required`
  phoneCheck: f(({ value, country }) => (s(value) === "" || phone("phoneCheck", value, country)?.isValid() ? OK : { valid: false, code: "INVALID_PHONE", message: "Enter a valid phone number" }), "validationResult"),
  moneyCheck: f(({ value, min, max }) => { const v = s(value).trim(); if (v === "") return OK; const d = need(L.dec, "money"); let n; try { n = new d(amountText(v)!); } catch { return { valid: false, code: "NOT_AN_AMOUNT", message: "Enter an amount like 12.50" }; } return min != null && n.lt(s(min)) ? { valid: false, code: "OUT_OF_RANGE", message: `Must be at least ${s(min)}` } : max != null && n.gt(s(max)) ? { valid: false, code: "OUT_OF_RANGE", message: `Must be at most ${s(max)}` } : OK; }, "validationResult"),
  dateRangeCheck: f(({ from, to, min }) => { const a = s(from), b = s(to); if (!a || !b) return OK; if (b < a) return { valid: false, code: "END_BEFORE_START", message: "The end can't be before the start" }; if (min != null && (Date.parse(b) - Date.parse(a)) / 864e5 < Number(min)) return { valid: false, code: "TOO_SHORT", message: `Must span at least ${s(min)} days` }; return OK; }, "validationResult"),
  urlCheck: f(({ value }) => { const v = s(value).trim(); if (v === "") return OK; try { return /^https?:$/.test(new URL(v).protocol) && new URL(v).hostname.includes(".") ? OK : { valid: false, code: "INVALID_URL", message: "Enter a web address like https://example.com" }; } catch { return { valid: false, code: "INVALID_URL", message: "Enter a web address like https://example.com" }; } }, "validationResult"),
  idCheck: f(({ value, kind }) => { const v = s(value).replace(/[\s-]/g, ""), k = s(kind); if (v === "") return OK; if (!(k in ID_CHECKS)) bad("idCheck", `kind is ${Object.keys(ID_CHECKS).join(", ")}`); return ID_CHECKS[k](v) ? OK : { valid: false, code: "INVALID_ID", message: `Not a valid ${k}` }; }, "validationResult"),
  // phone
  /** {valid, e164, national, international, country, ext} or null when it isn't a phone number. A number with no +: pass `country` ("IN"). */
  phoneParse: f(({ value, country }) => { const p = phone("phoneParse", value, country); return p ? { valid: p.isValid(), e164: p.number, national: p.formatNational(), international: p.formatInternational(), country: p.country ?? "", ext: p.ext ?? "" } : null; }),
  phoneValid: f(({ value, country }) => !!phone("phoneValid", value, country)?.isValid(), "boolean"),
  /** format: international (default), national, e164 or rfc3966. Not a phone number: the text back unchanged. */
  phoneFormat: f(({ value, country, format }) => {
    const p = phone("phoneFormat", value, country), m = ({ international: "INTERNATIONAL", national: "NATIONAL", e164: "E.164", rfc3966: "RFC3966" } as Record<string, string>)[s(format || "international")];
    if (!m) bad("phoneFormat", "format is international, national, e164 or rfc3966");
    return p ? p.format(m as "E.164") : s(value);
  }, "string"),
  // units
  unitConvert: f(({ value, from, to }) => convert(value, from, to), "number"),
  /** "5.2 km" in the device's number format; `to` converts first. */
  unitFormat: f(({ value, from, to, digits, locale }, ctx) => {
    const u = to ? s(to) : s(from), n = convert(value, from, u);
    return `${new Intl.NumberFormat(s(locale) || ctx.locale, { maximumFractionDigits: digits == null || digits === "" ? 2 : Number(digits) }).format(n)} ${u}`;
  }, "string"),
  // text
  /** Length in characters a person sees (Telugu "తెలుగు" is 3, not 6). */
  textLen: f(({ value }) => graphemes(s(value)).length, "number"),
  /** The first `max` characters a person sees, then `ellipsis` (default "…") if cut; never splits a letter, a conjunct or an emoji. */
  textCut: f(({ value, max, ellipsis }) => { const g = graphemes(s(value)), n = Math.max(0, Number(max) || 0); return g.length <= n ? s(value) : g.slice(0, n).join("") + (ellipsis == null ? "…" : s(ellipsis)); }, "string"),
  /** A list sorted in the language's order (Intl.Collator; numbers inside text in numeric order: "item 2" before "item 10"). `by` names the field; `desc` reverses. */
  textSort: f(({ list, by, locale, desc }, ctx) => {
    const c = new Intl.Collator(s(locale) || ctx.locale, { numeric: true }), get = (r: unknown) => s(by && r && typeof r === "object" ? (r as Row)[s(by)] : r);
    return [...(Array.isArray(list) ? list : [])].sort((a, b) => c.compare(get(a), get(b)) * (desc === true || desc === "true" ? -1 : 1));
  }),
};

/** What each type function takes (docs/reference, Functions): `name(args)` → result, one line each. */
export const TYPE_DOC: [string, string][] = [
  ["moneyAdd, moneySub, moneyMul(a, b)", "exact decimal strings: moneyAdd(\"0.1\", \"0.2\") is \"0.3\""],
  ["moneySum(list, field?)", "exact sum of a field (or of a list of amounts)"],
  ["moneyRound(value, digits?, mode?)", "default 2 digits, half-even; mode even, up, down, floor, ceil"],
  ["moneyFormat(value, currency, locale?)", "\"$1,234.50\" via Intl, rounded to the currency's digits; currency \"auto\" or none is the device's own"],
  ["dateKind(value)", "date, datetime, instant, duration, month (\"2027-03\"), year, approx (\"~1990\"), or \"\""],
  ["dateAdd, dateSub(value, by, zone?)", "by is \"P1M\", \"PT90M\" or {days: 2}; keeps the kind; instants use calendar units in zone"],
  ["dateDiff(from, to, unit?, zone?)", "\"P14D\"; with unit a whole number; both the same kind"],
  ["dateAt(value, zone, resolve?)", "local date-time to instant; in a daylight-saving gap or overlap resolve \"earlier\" or \"later\" is required"],
  ["dateIn(value, zone)", "an instant as local \"2027-03-14T09:30\""],
  ["phoneParse(value, country?)", "{valid, e164, national, international, country, ext} or null (min metadata: checks length and prefix, not that the line exists)"],
  ["phoneValid(value, country?)", "true or false"],
  ["phoneCheck(value, country?)", "a check for a phone input (empty is left to required): {valid, code INVALID_PHONE, message}"],
  ["moneyCheck(value, min?, max?)", "a check for an amount: NOT_AN_AMOUNT or OUT_OF_RANGE"],
  ["dateRangeCheck(from, to, min?)", "a check that the end isn't before the start (END_BEFORE_START), and spans min days"],
  ["urlCheck(value)", "a check for an http(s) address: INVALID_URL"],
  ["idCheck(value, kind)", "a check digit: luhn, gs1, ean13, isbn10, isbn13, iban or uuid (32 hex digits, dashes ignored): INVALID_ID"],
  ["phoneFormat(value, country?, format?)", "international (default), national, e164, rfc3966; not a phone: the text back"],
  ["unitConvert(value, from, to)", "number; unknown or incompatible units (kg to m) fail with a clear error"],
  ["unitFormat(value, from, to?, digits?)", "\"5.2 km\""],
  ["textLen(value)", "characters a person sees (Telugu \"తెలుగు\" is 3); without Intl.Segmenter an Indic-aware fallback"],
  ["textCut(value, max, ellipsis?)", "first max characters, never splitting a letter or emoji"],
  ["textSort(list, by?, locale?, desc?)", "language order (Intl.Collator), numbers by value"],
];

/** [required, optional] argument names per function: what utopia-check knows (typeCallProblems). */
const ARGS: Record<string, [string[], string[]]> = {
  moneyAdd: [["a", "b"], []], moneySub: [["a", "b"], []], moneyMul: [["a", "b"], []], moneySum: [["list"], ["field"]], moneyRound: [["value"], ["digits", "mode"]], moneyFormat: [["value"], ["currency", "locale"]],
  dateKind: [["value"], []], dateAdd: [["value", "by"], ["zone"]], dateSub: [["value", "by"], ["zone"]], dateDiff: [["from", "to"], ["unit", "zone"]], dateAt: [["value", "zone"], ["resolve"]], dateIn: [["value", "zone"], []],
  phoneParse: [["value"], ["country"]], phoneValid: [["value"], ["country"]], phoneFormat: [["value"], ["country", "format"]],
  unitConvert: [["value", "from", "to"], []], unitFormat: [["value", "from"], ["to", "digits", "locale"]],
  phoneCheck: [["value"], ["country"]], moneyCheck: [["value"], ["min", "max"]], dateRangeCheck: [["from", "to"], ["min"]], urlCheck: [["value"], []], idCheck: [["value", "kind"], []],
  textLen: [["value"], []], textCut: [["value", "max"], ["ellipsis"]], textSort: [["list"], ["by", "locale", "desc"]],
};
const WORDS: Record<string, [arg: string, words: string[]]> = { moneyRound: ["mode", Object.keys(MODES)], dateAt: ["resolve", ["earlier", "later", "reject"]], phoneFormat: ["format", ["international", "national", "e164", "rfc3966"]], idCheck: ["kind", Object.keys(ID_CHECKS)] };

/** Problems in calls to the type functions anywhere in an app file: a misspelt name, a missing or unknown argument, a word an argument doesn't take (literal values only). `own`: the app's own function names, never flagged. */
export function typeCallProblems(app: unknown, own: string[] = []): string[] {
  const out: string[] = [], names = Object.keys(ARGS);
  const near = (n: string) => names.find((k) => k.toLowerCase() === n.toLowerCase() || (Math.abs(k.length - n.length) <= 1 && [...n].filter((c, i) => k[i] === c).length >= n.length - 2));
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Row, name = o["@call"];
    if (typeof name === "string" && /^(money|date|phone|unit|text|url|id)[A-Z]/.test(name) && !own.includes(name)) {
      const a = ARGS[name], args = o.args && typeof o.args === "object" ? (o.args as Row) : {};
      if (!a) { const m = near(name); if (m) out.push(`${name}: no such function; did you mean ${m}?`); }
      else {
        a[0].filter((k) => !(k in args)).forEach((k) => out.push(`${name}: needs ${k}`));
        Object.keys(args).filter((k) => !a[0].includes(k) && !a[1].includes(k)).forEach((k) => out.push(`${name}: no argument "${k}" (it takes ${[...a[0], ...a[1]].join(", ")})`));
        const w = WORDS[name], lit = w ? args[w[0]] : undefined;
        if (w && typeof lit === "string" && !w[1].includes(lit)) out.push(`${name}: ${w[0]} is ${w[1].join(", ")}; not "${lit}"`);
      }
    }
    Object.values(o).forEach(walk);
  };
  walk(app);
  return out;
}
