// The one reader of written numbers and amounts. What is not a number is null: never 0, never the digits picked out of other text.
//
// Which mark is the decimal point:
//  1. "." and "," both present: the last one; the other groups thousands.
//  2. One kind, repeated ("1.234.567"): it groups. Spaces and apostrophes always group.
//  3. One mark, once, not followed by exactly three digits, or with nothing but 0 (or four or more digits) before it: decimal.
//  4. "1,234" or "1.234" could be either. In order: the column's other values (`decimal`, from decimalMark); then
//     "," is a decimal only where the locale writes it so; "." is a decimal, except in money, where it groups unless the locale writes "." decimals.
export type Mark = "." | ",";
export type NumberHint = {
  /** What the rest of the column shows (decimalMark), or what a typed field's locale writes. null: the column contradicts itself, so a value that could be either is not read. */
  decimal?: Mark | null;
  locale?: string;
  /** A bank amount: CR and DR are read (elsewhere "Cr" may mean crore), and there is no third decimal to assume. Currency words and signs are read either way. */
  money?: boolean;
};

const DIGIT = /\p{Nd}/u;
/** Any script's digits as 0-9: Unicode's decimal digits come in runs of ten starting at zero. */
export const asciiDigits = (s: string) => s.replace(/(?![0-9])\p{Nd}/gu, (d) => {
  let at = d.codePointAt(0)!, n = 0;
  while (DIGIT.test(String.fromCodePoint(at - 1))) { at--; n++; }
  return String(n % 10);
});

const CURRENCY = "(?:[A-Z]{0,3}\\$|\\p{Sc}|(?:\\p{Script=Arabic}\\.\\s?){2,3}|(?:Rs|Re|kr|Fr|руб|р|лв|रु|ரூ|రూ|ರೂ)\\.?|INR|USD|EUR|GBP|JPY|CNY|CAD|AUD|NZD|CHF|SEK|NOK|DKK|PLN|CZK|HUF|RON|RUB|BRL|MXN|ZAR|AED|SAR|QAR|KWD|BHD|OMR|EGP|PKR|LKR|NPR|BDT|SGD|HKD|THB|IDR|MYR|PHP|VND|KRW|TRY|ILS|NGN|KES|zł|Kč|Ft|lei|元|円|원)";
const HEAD = new RegExp(`^${CURRENCY}\\s*`, "iu"), TAIL = new RegExp(`\\s*${CURRENCY}$`, "iu");
const SPACE_OR_APOSTROPHE = /[\s'’]/g;

/** The mark a locale writes before decimals; undefined with no locale or no Intl. */
export const localeMark = (locale?: string): Mark | undefined => {
  if (!locale) return undefined;
  try { return new Intl.NumberFormat(locale).format(1.5).includes(",") ? "," : "."; } catch { return undefined; }
};

/** A written number without its sign and currency: digits and separators, in ASCII; "" or text otherwise. */
function body(text: string, money: boolean): { s: string; neg: boolean } | null {
  let s = asciiDigits(text).replace(/[\u200e\u200f\u061c\u2066-\u2069]/g, "").replace(/\u066b/g, ".").replace(/\u066c/g, ",").replace(/[\u2212\u2013]/g, "-").trim();
  let signs = 0, neg = false, was = "";
  const sign = (minus: boolean) => { signs++; neg ||= minus; };
  while (s !== was) {
    was = s;
    s = s.replace(/\/-$/, "").replace(/^\((.*)\)$/, (_, v: string) => (sign(true), v))
      .replace(/^[+-]|[+-]$/, (c) => (sign(c === "-"), ""));
    if (money) s = s.replace(/(?<!\p{L})(cr|dr)\.?$|^(cr|dr)(?!\p{L})\.?/iu, (c) => (sign(/dr/i.test(c)), ""));
    s = s.trim().replace(HEAD, "").replace(TAIL, "");
    s = s.trim();
  }
  return signs > 1 || !/^[\d.,\s'’]*\d[\d.,\s'’]*$/.test(s) ? null : { s, neg };
}

const grouped = (s: string, g: string) => new RegExp(`^\\d{1,3}(\\${g}\\d{3})+$`).test(s) || (g === "," && /^\d{1,2}(,\d{2})*,\d{3}$/.test(s)); // 1,234,567 or 12,34,567

/** A written number as the text `Number` and decimal libraries read ("-1234.50"), or null. */
export function numberText(v: unknown, hint: NumberHint = {}): string | null {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v !== "string") return null;
  const b = body(v, !!hint.money);
  if (!b) return null;
  let s = b.s;
  const spaced = s.search(SPACE_OR_APOSTROPHE) >= 0;
  if (spaced) {
    const head = s.split(/[.,]/)[0];
    if (!/^\d{1,3}([\s'’]\d{3})+$/.test(head) || s.slice(head.length).search(SPACE_OR_APOSTROPHE) >= 0) return null;
    s = s.replace(SPACE_OR_APOSTROPHE, "");
  }
  const marks = s.match(/[.,]/g) ?? [];
  if (marks.length) {
    const last = marks.at(-1)! as Mark, at = s.lastIndexOf(last), head = s.slice(0, at), tail = s.slice(at + 1);
    let decimal = true;
    if (marks.every((m) => m === last)) {
      if (marks.length > 1) decimal = false;
      else if (!spaced && tail.length === 3 && /^[1-9]\d{0,2}$/.test(head)) { // rule 4: could be either
        if (hint.decimal === null) return null;
        const local = localeMark(hint.locale);
        decimal = hint.decimal ? hint.decimal === last : last === "," ? local === "," : hint.money ? local === "." : true;
      }
    } else if (head.includes(last)) return null;
    const whole = decimal ? head : s, group = whole.match(/[.,]/)?.[0];
    if (group && !grouped(whole, group)) return null;
    s = whole.replace(/[.,]/g, "") + (decimal && tail ? `.${tail}` : "");
  }
  return `${b.neg ? "-" : ""}${s || "0"}`;
}

export const parseNumber = (v: unknown, hint?: NumberHint): number | null => { const t = numberText(v, hint); return t === null ? null : Number(t); };

/** A STORED amount as decimal text: what Utopia writes ("1.234") is read as written, anything else as a written amount. Null when it isn't one. */
export const amountText = (v: unknown): string | null => { const x = String(v ?? "").trim(); return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(x) ? x : numberText(x); }; // error-ok: a number-format check; no error text comes of it

/** The decimal mark a column of written numbers shows, from the values that can only be read one way; undefined when none says, null when they disagree. */
export function decimalMark(values: readonly unknown[], money = true): Mark | null | undefined {
  const seen = new Set<Mark>();
  for (const v of values) {
    const s = typeof v === "string" ? body(v, money)?.s.replace(SPACE_OR_APOSTROPHE, "") : undefined, marks = s?.match(/[.,]/g);
    if (!marks) continue;
    const last = marks.at(-1)! as Mark, [head, tail] = [s!.slice(0, s!.lastIndexOf(last)), s!.slice(s!.lastIndexOf(last) + 1)], other = last === "." ? "," : ".";
    if (marks.includes(other)) seen.add(last);
    else if (marks.length > 1) seen.add(other);
    else if (tail.length !== 3 || !/^[1-9]\d{0,2}$/.test(head)) seen.add(last);
  }
  return seen.size > 1 ? null : [...seen][0];
}
