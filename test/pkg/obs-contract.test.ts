// @utopia/device/obs contract: per-app opt-in signals are off by default, per app, and the report says what is kept.
import { beforeEach, describe, expect, it } from "vitest";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
const obs = await import("@utopia/device/obs");
beforeEach(() => store.clear());

describe("obs exports", () => {
  it("are functions", () => { for (const f of [obs.enabled, obs.setEnabled, obs.note, obs.trace, obs.traces, obs.report]) expect(typeof f).toBe("function"); });
});

describe("obs behaviour", () => {
  it("keeps nothing until a signal is turned on for that app", () => {
    expect(obs.enabled("a")).toEqual([]);
    expect(obs.note("a", "boom")).toBe(false);
    expect(obs.trace("a", "step", 5)).toBe(false);
    expect(obs.traces("a")).toEqual([]);
  });
  it("setEnabled is per app and per signal; turning traces off forgets them", () => {
    obs.setEnabled("a", "traces", true);
    expect(obs.enabled("a")).toEqual(["traces"]);
    expect(obs.enabled("b")).toEqual([]);
    expect(obs.trace("a", "step", 4.6, 1)).toBe(true);
    expect(obs.traces("a")).toEqual([{ at: 1, app: "a", name: "step", ms: 5 }]);
    obs.setEnabled("a", "traces", false);
    expect(obs.traces("a")).toEqual([]);
  });
  it("report says nothing is kept when no signal is on, else lists the signal sections", () => {
    expect(obs.report("a", 0)).toMatch(/Nothing is kept for this app/);
    obs.setEnabled("a", "traces", true);
    obs.trace("a", "step", 3);
    expect(obs.report("a", 0)).toMatch(/Traces\n  step 3 ms/);
  });
});
