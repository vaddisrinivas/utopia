// Extension slots (contributes.slots/fills) and per-app opt-in logs/traces with the stripped report (ADR 0067).
import { beforeEach, describe, expect, it } from "vitest";
import { contributesProblems } from "@utopia/runtime/contributes";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
const { enabled, note, report, setEnabled, trace, traces } = await import("@utopia/device/obs");
beforeEach(() => store.clear());

describe("slots", () => {
  it("checks shapes", () => {
    expect(contributesProblems({ slots: { badges: { fields: { text: "text" } } }, fills: { "h.b": [{}] } }, [], [], ["text"])).toEqual([]);
    expect(contributesProblems({ slots: { Bad: { fields: {} } }, fills: { x: [] } }, [], [], ["text"]).length).toBe(2);
  });
});

describe("obs", () => {
  it("keeps nothing until opted in", () => {
    expect(note("a", "boom")).toBe(false);
    expect(trace("a", "open", 5)).toBe(false);
    expect(report("a")).toContain("Nothing is kept");
  });
  it("keeps stripped logs and traces for opted-in app only", () => {
    setEnabled("a", "logs", true); setEnabled("a", "traces", true);
    expect(note("a", 'save failed: "secret value"')).toBe(true);
    trace("a", "open", 12.4);
    expect(note("b", "x")).toBe(false);
    const r = report("a");
    expect(r).toContain("save failed");
    expect(r).not.toContain("secret");
    expect(r).toContain("open 12 ms");
    setEnabled("a", "traces", false);
    expect(traces("a")).toEqual([]);
    expect(enabled("a")).toEqual(["logs"]);
  });
});
