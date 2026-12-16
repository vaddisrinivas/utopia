// Extension slots (contributes.slots/fills) and per-app opt-in logs/traces with the stripped report (ADR 0067).
import { beforeEach, describe, expect, it } from "vitest";
import { contributesProblems, slotItems } from "../packages/runtime/contributes";
import type { UtopiaPackage } from "../packages/runtime/package";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
const { enabled, note, report, setEnabled, trace, traces } = await import("../packages/obs");
const pkg = (id: string, contributes: unknown) => ({ name: id, description: "", utopia: { v: 1, id, contributes } }) as unknown as UtopiaPackage;
beforeEach(() => store.clear());

describe("slots", () => {
  const host = pkg("host", { slots: { badges: { fields: { text: "text" }, max: 2 } } });
  it("fills only declared fields, capped, and ignores unknown slots", () => {
    const a = pkg("a", { fills: { "host.badges": [{ text: "x", secret: "y" }, { text: "z" }, { text: "q" }], "host.nope": [{ text: "1" }] } });
    expect(slotItems([host, a], "host.badges")).toEqual([{ app: "a", item: { text: "x" } }, { app: "a", item: { text: "z" } }]);
    expect(slotItems([host, a], "host.nope")).toEqual([]);
    expect(slotItems([a], "host.badges")).toEqual([]);
  });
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
