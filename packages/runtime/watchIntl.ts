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
  // The engine's Date follows the watch's own zone, daylight saving included. It has no zone database: another named zone is refused, never answered as UTC.
  const zone = () => (globalThis as { host?: { zone?(): string | null } }).host?.zone?.() || "Etc/Local";
  /** The wall clock at `ms` in `z`, as a Date whose UTC fields hold it. */
  const wall = (ms: number, z: string) => {
    const fixed = /^([+-])(\d\d):?(\d\d)$/.exec(z);
    if (z === "UTC") return new Date(ms);
    if (fixed) return new Date(ms + (fixed[1] === "-" ? -1 : 1) * (Number(fixed[2]) * 60 + Number(fixed[3])) * 6e4);
    if (z !== zone() && z !== "Etc/Local") throw new RangeError(`The watch only knows its own time zone, not ${z}: open this on your phone`);
    const x = new Date(ms);
    return new Date(ms - x.getTimezoneOffset() * 6e4);
  };
  class DateTimeFormat {
    constructor(_l?: unknown, private o: Record<string, unknown> = {}) {}
    private get z() { return String(this.o.timeZone ?? zone()); }
    format(d: Date | number = new Date()) {
      const x = wall(new Date(d).getTime(), this.z), p = (n: number) => String(n).padStart(2, "0"), date = `${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}, ${x.getUTCFullYear()}`;
      return this.o.hour !== undefined || this.o.timeStyle ? `${this.o.year || this.o.month || this.o.day ? date + ", " : ""}${p(x.getUTCHours())}:${p(x.getUTCMinutes())}` : this.o.weekday && !this.o.month ? DAYS[x.getUTCDay()] : `${this.o.weekday ? DAYS[x.getUTCDay()] + ", " : ""}${date}`;
    }
    formatToParts(d: Date | number = new Date()) {
      if (this.o.era === undefined) return [{ type: "literal", value: this.format(d) }];
      const x = wall(new Date(d).getTime(), this.z), y = x.getUTCFullYear(); // the numbers temporal-polyfill reads a zone's offset from
      return Object.entries({ era: y > 0 ? "AD" : "BC", year: y > 0 ? y : 1 - y, month: x.getUTCMonth() + 1, day: x.getUTCDate(), hour: x.getUTCHours(), minute: x.getUTCMinutes(), second: x.getUTCSeconds() }).map(([type, v]) => ({ type, value: String(v) }));
    }
    resolvedOptions() { return { locale: "en", calendar: "gregory", numberingSystem: "latn", ...this.o, timeZone: this.z }; }
  }
  class Collator {
    constructor(_l?: unknown, private o: { numeric?: boolean } = {}) {}
    compare = (a: string, b: string) => String(a).localeCompare(String(b), undefined, this.o as never);
  }
  class PluralRules {
    select(n: number) { return n === 1 ? "one" : "other"; }
    resolvedOptions() { return { locale: "en" }; }
  }
  // as the real ones, these work without `new` (the runtime calls Intl.DateTimeFormat() for the zone)
  const plain = <T extends new (l?: unknown, o?: never) => object>(C: T) => Object.assign(function (l?: unknown, o?: never) { return new C(l, o); }, { prototype: C.prototype });
  g.Intl = { NumberFormat: plain(NumberFormat), DateTimeFormat: plain(DateTimeFormat), Collator, PluralRules, getCanonicalLocales: (l?: string | string[]) => (l == null ? [] : Array.isArray(l) ? l : [l]), supportedValuesOf: () => [] };
}
// no event loop in the bare engine: a timer runs at the next job (the host pumps jobs after every call), its delay is ignored
const t = globalThis as unknown as Record<string, unknown>;
if (!t.setTimeout) { t.setTimeout = (f: () => void) => (Promise.resolve().then(f), 0); t.clearTimeout = () => undefined; }
if (!t.performance) t.performance = { now: () => Date.now() };
export {};
