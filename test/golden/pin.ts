// UTC and en-US for the golden run, whatever machine it is on: a date or number an app formats with the default locale or zone
// reads the same everywhere. Restores both after.
const LOCALE = "en-US";
type Ctor = new (locales?: string | string[], options?: object) => object;

export function pinned(): () => void {
  const zone = process.env.TZ, undo: (() => void)[] = [];
  process.env.TZ = "UTC";
  const swap = <T extends object, K extends keyof T>(o: T, k: K, v: T[K]) => {
    const old = o[k];
    Object.defineProperty(o, k, { configurable: true, writable: true, value: v });
    undo.push(() => Object.defineProperty(o, k, { configurable: true, writable: true, value: old }));
  };
  for (const name of ["DateTimeFormat", "NumberFormat", "PluralRules", "Collator", "RelativeTimeFormat", "ListFormat"] as const) {
    const Real = Intl[name] as unknown as Ctor;
    const Pinned = function (this: unknown, locales?: string | string[], options?: object) { return new Real(locales ?? LOCALE, options); } as unknown as Ctor;
    Object.assign(Pinned, Real);
    (Pinned as { prototype: unknown }).prototype = Real.prototype;
    swap(Intl, name, Pinned as never);
  }
  for (const k of ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"] as const) {
    const real = Date.prototype[k];
    swap(Date.prototype, k, function (this: Date, l?: string | string[], o?: Intl.DateTimeFormatOptions) { return real.call(this, l ?? LOCALE, o); });
  }
  const num = Number.prototype.toLocaleString;
  swap(Number.prototype, "toLocaleString", function (this: number, l?: string | string[], o?: Intl.NumberFormatOptions) { return num.call(this, l ?? LOCALE, o); });
  const cmp = String.prototype.localeCompare;
  swap(String.prototype, "localeCompare", function (this: string, that: string, l?: string | string[], o?: Intl.CollatorOptions) { return cmp.call(this, that, l ?? LOCALE, o); });
  return () => {
    undo.reverse().forEach((f) => f());
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  };
}
