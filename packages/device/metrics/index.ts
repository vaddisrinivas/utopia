import { DAY, EVENT, MetricsExport, MetricsStore } from "./schema";
import { utcDay } from "@utopia/util/date";

export interface KV { get(k: string): string | null; set(k: string, v: string): void }
const KEY = "utopia.metrics.v1";
const blank = (): MetricsStore => ({ v: 1, on: false, days: {} });
const DAYMS = 864e5;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Local counters behind a consent switch. Nothing here sends anything: the only way out is `export()`, saved by hand. */
export function createMetrics(kv: KV, now: () => Date = () => new Date()) {
  const load = (): MetricsStore => {
    const raw = kv.get(KEY);
    if (!raw) return blank();
    let j: unknown;
    try { j = JSON.parse(raw); } catch { return blank(); } // a damaged store restarts empty, off
    const p = MetricsStore.safeParse(j);
    return p.success ? p.data : blank();
  };
  const save = (s: MetricsStore) => kv.set(KEY, JSON.stringify(s));
  return {
    enabled: () => load().on,
    enable(on: boolean) { const s = load(); s.on = on; save(s); },
    /** Adds 1 to a named counter for today. Names are fixed words, never ids or text; anything else is dropped. */
    count(name: string) {
      const s = load();
      if (!s.on || !EVENT.test(name)) return;
      const day = utcDay(now()), d = (s.days[day] ??= {});
      d[name] = (d[name] ?? 0) + 1;
      save(s);
    },
    clear() { const s = load(), was = s.days; s.days = {}; save(s); return () => { const c = load(); c.days = was; save(c); }; },
    export(): MetricsExport {
      const { days } = load(), keys = Object.keys(days).sort(), counts: Record<string, number> = {};
      for (const d of Object.values(days)) for (const [n, c] of Object.entries(d)) counts[n] = (counts[n] ?? 0) + c;
      const today = utcDay(now());
      return MetricsExport.parse({ format: "utopia-metrics", v: 1, from: keys[0] ?? today, to: keys.at(-1) ?? today, counts, days });
    },
  };
}

/** Retention from one export: did the person come back the next day (d1) and a week after the first day or later (d7). */
export function retention(e: MetricsExport) {
  const days = Object.keys(e.days).filter((d) => DAY.test(d)).sort();
  if (!days.length) return { activeDays: 0, span: 0, d1: false, d7: false };
  const first = t(days[0]), gap = days.map((d) => Math.round((t(d) - first) / DAYMS));
  return { activeDays: days.length, span: Math.round((t(e.to) - first) / DAYMS) + 1, d1: gap.includes(1), d7: gap.some((g) => g >= 7) };
}
