// USAGE1: usage counting is off by default, local-only, aggregate, and leaves only by the person's export.
import { beforeEach, describe, expect, it, vi } from "vitest";
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("no network"); }));
});
const { exportUsage, opened, setUsage, usageOn } = await import("@utopia/device/obs/usage");
const T0 = Date.parse("2026-12-20T10:00:00Z");

describe("usage", () => {
  it("is off by default: nothing counted, nothing stored, empty export", () => {
    expect(usageOn()).toBe(false);
    expect(opened("notes", T0)).toBe(false);
    expect(store.size).toBe(0);
    expect(exportUsage()).toBe("");
  });
  it("counts opens per app and the first-app time, as an aggregate", () => {
    setUsage(true, T0);
    opened("notes", T0 + 45_000);
    opened("notes", T0 + 60_000);
    opened("todo", T0 + 86_400_000);
    const out = JSON.parse(exportUsage());
    expect(out).toEqual({ version: 1, since: "2026-12-20", daysUsed: 2, opens: { notes: 2, todo: 1 }, firstApp: { app: "notes", ms: 45_000 } });
  });
  it("turning it off forgets everything", () => {
    setUsage(true, T0);
    opened("notes", T0);
    setUsage(false);
    expect(store.size).toBe(0);
    expect(exportUsage()).toBe("");
  });
  it("never touches the network", () => {
    setUsage(true, T0);
    opened("notes", T0);
    exportUsage();
    expect(fetch).not.toHaveBeenCalled();
  });
});
