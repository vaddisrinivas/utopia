/**
 * quickjs-ng has no Intl (ADR 0074): the few pieces the runtime's functions call, in English, so a wrist app still formats a date, a figure and a sort.
 * Where the engine has Intl (a test under Node, a future build with it) nothing here runs.
 */
const g = globalThis as { Intl?: unknown };
if (!g.Intl) {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const SYMBOL: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", INR: "₹", JPY: "¥", CAD: "CA$", AUD: "A$" };
  type NumOpts = { style?: string; currency?: string; maximumFractionDigits?: number; minimumFractionDigits?: number; useGrouping?: boolean };
  class NumberFormat {
    constructor(_l?: unknown, private o: NumOpts = {}) {}
    format(n: number) {
      const cur = this.o.style === "currency", pct = this.o.style === "percent", v = pct ? n * 100 : n;
      const max = this.o.maximumFractionDigits ?? (cur ? 2 : 3), min = this.o.minimumFractionDigits ?? (cur ? 2 : 0);
      let [i, f = ""] = Math.abs(v).toFixed(Math.max(max, min)).split(".");
      f = f.replace(/0+$/, "").padEnd(min, "0");
      if (this.o.useGrouping !== false) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      return `${v < 0 ? "-" : ""}${cur ? (SYMBOL[this.o.currency ?? ""] ?? `${this.o.currency} `) : ""}${i}${f ? "." + f : ""}${pct ? "%" : ""}`;
    }
    resolvedOptions() { return { locale: "en", ...this.o }; }
  }
  class DateTimeFormat {
    constructor(_l?: unknown, private o: Record<string, unknown> = {}) {}
    format(d: Date | number = new Date()) {
      const x = new Date(d), p = (n: number) => String(n).padStart(2, "0"), date = `${MONTHS[x.getMonth()]} ${x.getDate()}, ${x.getFullYear()}`;
      return this.o.hour !== undefined || this.o.timeStyle ? `${this.o.year || this.o.month || this.o.day ? date + ", " : ""}${p(x.getHours())}:${p(x.getMinutes())}` : this.o.weekday && !this.o.month ? DAYS[x.getDay()] : `${this.o.weekday ? DAYS[x.getDay()] + ", " : ""}${date}`;
    }
    formatToParts(d?: Date | number) { return [{ type: "literal", value: this.format(d) }]; }
    resolvedOptions() { return { locale: "en", timeZone: "UTC", calendar: "gregory", numberingSystem: "latn", ...this.o }; }
  }
  class Collator {
    constructor(_l?: unknown, private o: { numeric?: boolean } = {}) {}
    compare = (a: string, b: string) => String(a).localeCompare(String(b), undefined, this.o as never);
  }
  class PluralRules {
    select(n: number) { return n === 1 ? "one" : "other"; }
    resolvedOptions() { return { locale: "en" }; }
  }
  g.Intl = { NumberFormat, DateTimeFormat, Collator, PluralRules, getCanonicalLocales: (l?: string | string[]) => (l == null ? [] : Array.isArray(l) ? l : [l]), supportedValuesOf: () => [] };
}
// no event loop in the bare engine: a timer runs at the next job (the host pumps jobs after every call), its delay is ignored
const t = globalThis as unknown as Record<string, unknown>;
if (!t.setTimeout) { t.setTimeout = (f: () => void) => (Promise.resolve().then(f), 0); t.clearTimeout = () => undefined; }
if (!t.performance) t.performance = { now: () => Date.now() };
export {};
