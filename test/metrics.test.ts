import { describe, expect, it } from "vitest";
import { MetricsExport } from "@utopia/device/metrics/schema";
import { createMetrics, retention, type KV } from "@utopia/device/metrics";

const mem = (): KV & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }; };
const at = (d: string) => () => new Date(`${d}T10:00:00Z`);

describe("opt-in metrics", () => {
  it("is off by default and records nothing", () => {
    const kv = mem(), m = createMetrics(kv, at("2026-12-01"));
    expect(m.enabled()).toBe(false);
    m.count("app.opened");
    expect(kv.m.size).toBe(0);
  });
  it("counts per event per day once on, and rejects ids or text", () => {
    const kv = mem(), m = createMetrics(kv, at("2026-12-01"));
    m.enable(true);
    m.count("app.opened"); m.count("app.opened"); m.count("Hello World user@example.com"); m.count("app.opened/abc123");
    expect(m.export().counts).toEqual({ "app.opened": 2 });
    expect(JSON.stringify([...kv.m.values()])).not.toMatch(/user@|abc123/);
  });
  it("export validates against the schema and turning off stops counting but keeps nothing new", () => {
    const m = createMetrics(mem(), at("2026-12-01"));
    m.enable(true); m.count("a.b");
    expect(MetricsExport.safeParse(m.export()).success).toBe(true);
    m.enable(false); m.count("a.b");
    expect(m.export().counts).toEqual({ "a.b": 1 });
  });
  it("a damaged store reads as empty and off instead of throwing", () => {
    const kv = mem(); kv.set("utopia.metrics.v1", "{oops");
    const m = createMetrics(kv, at("2026-12-01"));
    expect(m.enabled()).toBe(false);
    expect(m.export().counts).toEqual({});
  });
  it("clear removes counts", () => {
    const m = createMetrics(mem(), at("2026-12-01"));
    m.enable(true); m.count("a"); m.clear();
    expect(m.export().counts).toEqual({});
  });
  it("clear returns an Undo that puts the counts back", () => {
    const m = createMetrics(mem(), at("2026-12-01"));
    m.enable(true); m.count("a"); m.count("a");
    const undo = m.clear();
    expect(m.export().counts).toEqual({});
    undo();
    expect(m.export().counts).toEqual({ a: 2 });
  });
  it("retention: share of first-seen days that return within 1 and 7 days", () => {
    const e = { format: "utopia-metrics", v: 1, from: "2026-12-01", to: "2026-12-10", counts: { a: 3 }, days: { "2026-12-01": { a: 1 }, "2026-12-02": { a: 1 }, "2026-12-08": { a: 1 } } } as const;
    expect(retention(e as never)).toEqual({ activeDays: 3, span: 10, d1: true, d7: true });
  });
});
