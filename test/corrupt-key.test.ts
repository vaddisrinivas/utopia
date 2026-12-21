import { beforeEach, describe, expect, it } from "vitest";
import { quarantined, read, restoreQuarantined } from "@utopia/device/device";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
};

describe("a corrupt key is quarantined, not lost", () => {
  beforeEach(() => void Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mem() }));
  it("reads the default, keeps the raw text aside, and leaves the original", () => {
    localStorage.setItem("utopia:data:a", "{broken");
    expect(read("utopia:data:a", { ok: 1 })).toEqual({ ok: 1 });
    expect(quarantined()).toEqual({ "utopia:data:a": "{broken" });
    expect(localStorage.getItem("utopia:data:a")).toBe("{broken");
  });
  it("does not overwrite the first copy", () => {
    localStorage.setItem("utopia:data:a", "{one");
    read("utopia:data:a", null);
    localStorage.setItem("utopia:data:a", "{two");
    read("utopia:data:a", null);
    expect(quarantined()["utopia:data:a"]).toBe("{one");
  });
  it("restores only text that parses", () => {
    localStorage.setItem("utopia:bad:utopia:data:a", "{nope");
    expect(restoreQuarantined("utopia:data:a")).toBe(false);
    localStorage.setItem("utopia:bad:utopia:data:a", '{"x":1}');
    expect(restoreQuarantined("utopia:data:a")).toBe(true);
    expect(read("utopia:data:a", null)).toEqual({ x: 1 });
    expect(quarantined()).toEqual({});
  });
});
