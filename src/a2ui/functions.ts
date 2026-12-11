import { format } from "date-fns/format"; // the one function, not all of date-fns (Metro bundles a whole index)
import type { Locale } from "date-fns";
import { ar } from "date-fns/locale/ar";
import { de } from "date-fns/locale/de";
import { es } from "date-fns/locale/es";
import { fr } from "date-fns/locale/fr";
import { hi } from "date-fns/locale/hi";
import { id } from "date-fns/locale/id";
import { ja } from "date-fns/locale/ja";
import { ptBR } from "date-fns/locale/pt-BR";
import { ru } from "date-fns/locale/ru";
import { zhCN } from "date-fns/locale/zh-CN";
import { ExpressionError, formatString, toBoolean, type A2uiFunction } from "./expressions";

/** The plural category of `n`; Hermes on Android has no Intl.PluralRules, so there it's English's one/other. */
export const pluralCategory = (n: number, locale?: string): Intl.LDMLPluralRule => (typeof Intl.PluralRules === "function" ? new Intl.PluralRules(locale).select(n) : n === 1 ? "one" : "other");

export type ValidationResult = { valid: boolean; code?: string; message?: string; severity?: "error" | "warning" | "info" };

const ok: ValidationResult = { valid: true };
const fail = (code: string, message?: string): ValidationResult => ({ valid: false, code, message });
const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

/** Static safety check for the A2UI regex dialect (partial: length, disallowed syntax, nested unbounded quantifiers). */
function checkRegexSafety(pattern: string): void {
  if ([...pattern].length > 256) throw new ExpressionError("regex pattern longer than 256 code points");
  if (/\\[1-9]|\\k<|\(\?<[=!]|\(\?<[A-Za-z]|\\[pP]\{|\\c[A-Za-z]|\(\?[a-z]/.test(pattern))
    throw new ExpressionError("regex uses syntax outside the A2UI dialect");
  if (/\([^()]*[*+}][^()]*\)\s*([*+]|\{\d+,\d*\})/.test(pattern)) throw new ExpressionError("regex has nested unbounded quantifiers");
}

/** Unicode date patterns ("EEE, MMM d", "yyyy-MM-dd HH:mm") via date-fns. An unset date shows nothing. */
/** Month and day names for the shell's languages (src/shell/strings); any other locale gets English names. */
const DATE_LOCALES: Record<string, Locale> = { ar, de, es, fr, hi, id, ja, pt: ptBR, ru, zh: zhCN };
function formatDate(value: unknown, pattern: string, locale?: string): string {
  if (value == null || value === "") return "";
  const date = new Date(typeof value === "number" ? value : /^\d{4}-\d{2}-\d{2}$/.test(str(value)) ? `${str(value)}T00:00` : str(value));
  try {
    return format(date, pattern, { locale: DATE_LOCALES[locale?.split("-")[0] ?? ""] });
  } catch (e) {
    throw new ExpressionError(`formatDate: ${(e as Error).message}`);
  }
}

const numberFormat = (args: Record<string, unknown>, locale: string | undefined, extra: Intl.NumberFormatOptions = {}) => {
  const decimals = args.decimals === undefined ? undefined : num(args.decimals);
  return new Intl.NumberFormat(locale, {
    ...extra,
    useGrouping: args.grouping === undefined ? true : toBoolean(args.grouping),
    ...(decimals === undefined || Number.isNaN(decimals) ? {} : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  });
};

/** Basic catalog functions (A2UI v1.0). */
export const basicFunctions: Record<string, A2uiFunction> = {
  required: {
    returnType: "validationResult",
    run: ({ value }) =>
      value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0) ? fail("REQUIRED", "This field is required") : ok,
  },
  regex: {
    returnType: "validationResult",
    run: ({ value, pattern }) => {
      const p = str(pattern);
      checkRegexSafety(p);
      const v = str(value);
      if ([...v].length > 4096) return { valid: false };
      return new RegExp(p, "u").test(v) ? ok : fail("PATTERN_MISMATCH", "Value has the wrong format");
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
    run: (args, ctx) => numberFormat(args, ctx.locale, { style: "currency", currency: str(args.currency) }).format(num(args.value)),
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
