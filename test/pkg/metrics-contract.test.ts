// @utopia/device/metrics contract: opt-in local counters, the export schema and retention.
import { describe, expect, it } from "vitest";
import { createMetrics, retention } from "@utopia/device/metrics";
import { DAY, EVENT, MetricsExport, MetricsStore } from "@utopia/device/metrics/schema";

const kv = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), m }; };
const clock = (d: string) => () => new Date(`${d}T12:00:00Z`);

describe("metrics exports", () => {
  it("has the expected kinds", () => {
    expect(typeof createMetrics).toBe("function");
    expect(typeof retention).toBe("function");
    expect(EVENT).toBeInstanceOf(RegExp);
    expect(DAY).toBeInstanceOf(RegExp);
    expect(typeof MetricsStore.safeParse).toBe("function");
  });
});

describe("createMetrics", () => {
  it("counts nothing until enabled, drops bad names, and counts per day", () => {
    const s = kv();
    let day = "2026-01-01";
    const m = createMetrics(s, () => new Date(`${day}T12:00:00Z`));
    m.count("open");
    expect(m.enabled()).toBe(false);
    expect(m.export().counts).toEqual({});
    m.enable(true);
    m.count("open"); m.count("open"); m.count("Bad Name");
    day = "2026-01-02";
    m.count("open");
    expect(m.export()).toMatchObject({ format: "utopia-metrics", from: "2026-01-01", to: "2026-01-02", counts: { open: 3 } });
    m.clear();
    expect(m.export().counts).toEqual({});
  });
  it("restarts empty and off when the stored value is damaged", () => {
    const s = kv();
    s.set("utopia.metrics.v1", "{not json");
    expect(createMetrics(s, clock("2026-01-01")).enabled()).toBe(false);
  });
  it("export parses with the exported schema", () => expect(MetricsExport.safeParse(createMetrics(kv(), clock("2026-01-01")).export()).success).toBe(true));
});

describe("retention", () => {
  const e = (days: string[]) => MetricsExport.parse({ format: "utopia-metrics", v: 1, from: days[0], to: days.at(-1), counts: { a: days.length }, days: Object.fromEntries(days.map((d) => [d, { a: 1 }])) });
  it("flags next-day and week-later returns", () => {
    expect(retention(e(["2026-01-01", "2026-01-02", "2026-01-09"]))).toEqual({ activeDays: 3, span: 9, d1: true, d7: true });
    expect(retention(e(["2026-01-01"]))).toEqual({ activeDays: 1, span: 1, d1: false, d7: false });
  });
});
