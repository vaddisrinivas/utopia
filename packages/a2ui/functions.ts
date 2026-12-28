import { found } from "./regexRun";
import { format } from "date-fns/format"; // the one function, not all of date-fns (Metro bundles a whole index)
import type { Locale } from "date-fns";
import { ar } from "date-fns/locale/ar";
import { de } from "date-fns/locale/de";
import { es } from "date-fns/locale/es";
import { fr } from "date-fns/locale/fr";
import { hi } from "date-fns/locale/hi";
import { id } from "date-fns/locale/id";
import { kn } from "date-fns/locale/kn";
import { ja } from "date-fns/locale/ja";
import { ptBR } from "date-fns/locale/pt-BR";
import { ru } from "date-fns/locale/ru";
import { ta } from "date-fns/locale/ta";
import { te } from "date-fns/locale/te";
import { zhCN } from "date-fns/locale/zh-CN";
import "./pluralrules";
import { ExpressionError, formatString, toBoolean, type A2uiFunction } from "./expressions";
import regions from "./currency-regions.json";

/** The plural category of `n` (Intl.PluralRules, polyfilled on Hermes by ./pluralrules). */
export const pluralCategory = (n: number, locale?: string): Intl.LDMLPluralRule => new Intl.PluralRules(locale).select(n);

export type ValidationResult = { valid: boolean; code?: string; message?: string; severity?: "error" | "warning" | "info" };

const ok: ValidationResult = { valid: true };
const fail = (code: string, message?: string): ValidationResult => ({ valid: false, code, message });
const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(/^\s*-?\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?\s*$/.test(v) ? v.replace(/,/g, "") : v) : NaN);
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

/** Static safety check for the A2UI regex dialect (partial: length, disallowed syntax, nested unbounded quantifiers). */
function checkRegexSafety(pattern: string): void {
  if ([...pattern].length > 256) throw new ExpressionError("regex pattern longer than 256 code points");
  if (/\\[1-9]|\\k<|\(\?<[=!]|\(\?<[A-Za-z]|\\[pP]\{|\\c[A-Za-z]|\(\?[a-z-]/.test(pattern))
    throw new ExpressionError("regex uses syntax outside the A2UI dialect");
  if (/\([^()]*[*+}][^()]*\)\s*([*+]|\{\d+,\d*\})/.test(pattern)) throw new ExpressionError("regex has nested unbounded quantifiers");
}

/** Marathi has no date-fns locale: Hindi's, with month and weekday names from Intl. */
const names = (tag: string, kind: "month" | "weekday") => (n: number, o?: { width?: string }) =>
  new Intl.DateTimeFormat(tag, { [kind]: ({ wide: "long", narrow: "narrow" } as Record<string, "long" | "narrow">)[o?.width ?? ""] ?? "short" }).format(new Date(2000, kind === "month" ? n : 0, kind === "month" ? 1 : 2 + n));
const mr = { ...hi, localize: { ...hi.localize, month: names("mr", "month"), day: names("mr", "weekday") } } as Locale;
/** Month and day names for the shell's languages (src/shell/strings); any other locale gets English names. */
const DATE_LOCALES: Record<string, Locale> = { ar, de, es, fr, hi, id, ja, kn, mr, pt: ptBR, ru, ta, te, zh: zhCN };
/** The Indian number systems' zero code points, for a locale tag like te-IN-u-nu-telu (native digits). */
const ZERO: Record<string, number> = { deva: 0x966, telu: 0xc66, knda: 0xce6, tamldec: 0xbe6 };
/** Latin digits as the locale's own. Intl with native digits also drops the lakh grouping (1,234,567), so numbers are formatted with latn and mapped after. */
const native = (s: string, locale?: string) => {
  const zero = ZERO[/-nu-(\w+)/.exec(locale ?? "")?.[1] ?? ""];
  return zero ? s.replace(/\d/g, (d) => String.fromCodePoint(zero + Number(d))) : s;
};
/** Year, month and day fields in the person's calendar (a `-u-ca-` locale such as islamic-umalqura); date-fns is Gregorian only. */
const inCalendar = (pattern: string, date: Date, locale: string): string => {
  const part = (type: "year" | "month" | "day", opt: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...opt, ...(type === "year" ? { era: undefined } : {}) }).formatToParts(date).find((p) => p.type === type)?.value ?? "";
  const style: Record<string, Intl.DateTimeFormatOptions> = { y: { year: "numeric" }, yy: { year: "2-digit" }, M: { month: "numeric" }, MM: { month: "2-digit" }, MMM: { month: "short" }, MMMM: { month: "long" }, MMMMM: { month: "narrow" }, d: { day: "numeric" }, dd: { day: "2-digit" } };
  return pattern.replace(/'[^']*'|y+|M+|d+/g, (t) => {
    if (t[0] === "'") return t;
    const o = style[t[0] === "y" && t.length > 2 ? "y" : t];
    return o ? `'${part(t[0] === "y" ? "year" : t[0] === "M" ? "month" : "day", o).replace(/'/g, "''")}'` : t;
  });
};
/** Unicode date patterns ("EEE, MMM d", "yyyy-MM-dd HH:mm") via date-fns, in the person's calendar when they chose one. An unset date shows nothing. */
function formatDate(value: unknown, pattern: string, locale?: string): string {
  if (value == null || value === "") return "";
  const date = new Date(typeof value === "number" ? value : /^\d{4}-\d{2}-\d{2}$/.test(str(value)) ? `${str(value)}T00:00` : str(value));
  try {
    const cal = /-ca-(?!gregory)/.test(locale ?? "");
    return native(format(date, cal ? inCalendar(pattern, date, locale as string) : pattern, { locale: DATE_LOCALES[locale?.split("-")[0] ?? ""] }), locale);
  } catch (e) {
    throw new ExpressionError(`formatDate: ${(e as Error).message}`);
  }
}

/** The currency of a locale's region, for `currency: "auto"`: the device's own, else dollars. */
export const currencyOf = (locale: string | undefined): string => {
  let region = "";
  try { region = new Intl.Locale(locale ?? "").maximize().region ?? ""; } catch { /* a tag Intl doesn't know */ }
  return regions.euro.includes(region) ? "EUR" : (regions.region as Record<string, string>)[region] ?? "USD";
};
const numberFormat = (args: Record<string, unknown>, locale: string | undefined, extra: Intl.NumberFormatOptions = {}) => {
  const decimals = args.decimals === undefined ? undefined : num(args.decimals);
  const nf = new Intl.NumberFormat(locale?.replace(/-nu-\w+/, "-nu-latn"), {
    ...extra,
    useGrouping: args.grouping === undefined ? true : toBoolean(args.grouping),
    ...(args.compact !== undefined && toBoolean(args.compact) ? { notation: "compact" as const } : {}), // 12 lakh, 1.2 crore in an Indian locale
    ...(decimals === undefined || Number.isNaN(decimals) ? {} : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  });
  return { format: (n: number) => native(nf.format(n), locale) };
};

/** Basic catalog functions (A2UI v1.0). */
export const basicFunctions: Record<string, A2uiFunction> = {
  required: {
    returnType: "validationResult",
    // 0 and false are answers; unset, "", [] and a "don't know" / "n/a" marker ({"missing":"unknown"}) are not
    run: ({ value }) =>
      value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0) || (typeof value === "object" && !Array.isArray(value) && "missing" in value) ? fail("REQUIRED", "This field is required") : ok,
  },
  regex: {
    returnType: "validationResult",
    run: ({ value, pattern }) => {
      const p = str(pattern);
      checkRegexSafety(p);
      const v = str(value);
      if ([...v].length > 4096) return { valid: false };
      return found(new RegExp(p, "u"), v) ? ok : fail("PATTERN_MISMATCH", "Value has the wrong format");
    },
  },
  length: {
    returnType: "validationResult",
    run: ({ value, min, max }) => {
      const n = [...str(value)].length;
      if (typeof min === "number" && n < min) return fail("TOO_SHORT", `Must be at least ${min} characters`);
      if (typeof max === "number" && n > max) return fail("TOO_LONG", `Must be at most ${max} characters`);
      return ok;
    },
  },
  numeric: {
    returnType: "validationResult",
    run: ({ value, min, max }) => {
      const n = num(value);
      if (Number.isNaN(n)) return fail("NOT_A_NUMBER", "Must be a number");
      if (typeof min === "number" && n < min) return fail("OUT_OF_RANGE", `Must be at least ${min}`);
      if (typeof max === "number" && n > max) return fail("OUT_OF_RANGE", `Must be at most ${max}`);
      return ok;
    },
  },
  email: {
    returnType: "validationResult",
    run: ({ value }) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(value)) ? ok : fail("INVALID_EMAIL", "Enter a valid email address")),
  },
  formatString: { returnType: "string", run: ({ value }, ctx) => formatString(str(value), ctx) },
  formatNumber: { returnType: "string", run: (args, ctx) => numberFormat(args, ctx.locale).format(num(args.value)) },
  formatCurrency: {
    returnType: "string",
    run: (args, ctx) => numberFormat(args, ctx.locale, { style: "currency", currency: str(args.currency) === "auto" ? currencyOf(ctx.locale) : str(args.currency) }).format(num(args.value)),
  },
  formatDate: { returnType: "string", run: ({ value, format }, ctx) => formatDate(value, str(format), ctx.locale) },
  pluralize: {
    returnType: "string",
    run: (args, ctx) => {
      const n = num(args.value);
      if (n === 0 && args.zero !== undefined) return str(args.zero);
      const category = pluralCategory(n, ctx.locale);
      return str(args[category] ?? args.other);
    },
  },
  openUrl: {
    returnType: "void",
    requiresUserActivation: true,
    run: ({ url }, ctx) => {
      const target = str(url);
      if (!/^(https?|mailto|tel):/i.test(target)) throw new ExpressionError("openUrl: unsupported URL scheme");
      void ctx.host?.openUrl?.(target);
    },
  },
  and: { returnType: "boolean", run: ({ values }) => Array.isArray(values) && values.every(toBoolean) },
  or: { returnType: "boolean", run: ({ values }) => Array.isArray(values) && values.some(toBoolean) },
  not: { returnType: "boolean", run: ({ value }) => !toBoolean(value) },
};
