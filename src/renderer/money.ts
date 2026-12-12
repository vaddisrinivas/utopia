// Money as the device writes it: Intl, with the symbol.

/** The currency of a region, for `currency: "auto"`: the device's own, else dollars. */
const REGION_CURRENCY: Record<string, string> = { US: "USD", GB: "GBP", IN: "INR", CA: "CAD", AU: "AUD", NZ: "NZD", JP: "JPY", CN: "CNY", KR: "KRW", BR: "BRL", MX: "MXN", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", ZA: "ZAR", SG: "SGD", HK: "HKD", AE: "AED", TR: "TRY", RU: "RUB", ID: "IDR", TH: "THB", PH: "PHP", NG: "NGN", EG: "EGP", PK: "PKR", BD: "BDT", SA: "SAR", IL: "ILS" };
const EURO = new Set(["DE", "FR", "ES", "IT", "NL", "BE", "AT", "PT", "IE", "FI", "GR", "SK", "SI", "LV", "LT", "EE", "LU", "MT", "CY", "HR"]);
export const currencyOf = (locale: string): string => {
  let region = "";
  try { region = new Intl.Locale(locale).maximize().region ?? ""; } catch { /* a tag Intl doesn't know */ }
  return EURO.has(region) ? "EUR" : REGION_CURRENCY[region] ?? "USD";
};
/** `value` (a number, or text like "3,328.20") as money: `currency` is an ISO code or "auto" (the device's); anything that isn't a number comes back as it was. */
export const money = (value: string, currency: string, locale: string): string => {
  const n = Number(value.replace(/,/g, "").trim());
  if (!value.trim() || !Number.isFinite(n)) return value;
  try { return new Intl.NumberFormat(locale, { style: "currency", currency: currency === "auto" ? currencyOf(locale) : currency.toUpperCase() }).format(n); } catch { return value; }
};

/** A chart's figures written one way: money when `currency` is set, else numbers with one count of decimals; and the total, a sum rounded (never 0.1 + 0.2 = 0.30000000000000004, never digits run together). */
export const figures = (values: number[], currency: string, locale: string): { fmt: (n: number) => string; total: string } => {
  const dec = values.some((v) => !Number.isInteger(Math.round(v * 100) / 100)) ? 2 : 0;
  const fmt = (n: number) => (currency ? money(String(n), currency, locale) : new Intl.NumberFormat(locale, { minimumFractionDigits: dec, maximumFractionDigits: 2 }).format(n));
  return { fmt, total: fmt(Math.round(values.reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0) * 100) / 100) };
};
