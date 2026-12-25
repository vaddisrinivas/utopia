// Money text and chart figures for the kit's renderers. The currency formatting is A2UI's own formatCurrency (packages/a2ui/functions.ts, which also reads `currency: "auto"`); this adds only the tolerance a screen needs (ADR 0110).
import { basicFunctions } from "@utopia/a2ui/functions";
import { parseNumber } from "@utopia/util/decimal";

const fc = basicFunctions.formatCurrency;
/** `value` (a number, or text like "3,328.20") as money: `currency` is an ISO code or "auto" (the device's); anything that isn't a number, or a currency Intl doesn't know, comes back as it was. */
export const money = (value: string, currency: string, locale: string): string => {
  const n = parseNumber(value, { decimal: "." }); // a stored value: "." is the decimal point, "3,328.20" groups
  if (n === null) return value;
  try { return fc.run({ value: n, currency }, { locale } as never) as string; } catch { return value; }
};

/** A chart's figures written one way: money when `currency` is set, else numbers with one count of decimals; and the total, a sum rounded (never 0.1 + 0.2 = 0.30000000000000004, never digits run together). */
export const figures = (values: number[], currency: string, locale: string): { fmt: (n: number) => string; total: string } => {
  const dec = values.some((v) => !Number.isInteger(Math.round(v * 100) / 100)) ? 2 : 0;
  const fmt = (n: number) => (currency ? money(String(n), currency, locale) : new Intl.NumberFormat(locale, { minimumFractionDigits: dec, maximumFractionDigits: 2 }).format(n));
  return { fmt, total: fmt(Math.round(values.reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0) * 100) / 100) };
};
