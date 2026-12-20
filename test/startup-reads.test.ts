import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// PERF1: start-up read ~2000 keys that do not exist; JSON.parse("") on each threw a SyntaxError (1.5 s of the first load). A missing key answers its default without parsing.
describe("a missing localStorage key", () => {
  beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }); });
  afterEach(() => vi.unstubAllGlobals());
  it("device read() gives the fallback and never calls JSON.parse", async () => {
    const { read } = await import("../packages/device/device");
    const parse = vi.spyOn(JSON, "parse");
    expect(read("utopia:locks", { none: true })).toEqual({ none: true });
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });
  it("still parses a stored value and survives a corrupt one", async () => {
    const { read } = await import("../packages/device/device");
    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "a" ? '{"x":1}' : "{oops"), setItem: () => undefined });
    expect(read("a", null)).toEqual({ x: 1 });
    expect(read("b", "fallback")).toBe("fallback");
  });
  it("library.get parses a stored package once until the stored text changes", async () => {
    const store: Record<string, string> = { "utopia:pkg:x": JSON.stringify({ name: "X", utopia: { v: 1, id: "x" } }) };
    vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: () => undefined });
    const { library } = await import("../packages/device/device");
    const parse = vi.spyOn(JSON, "parse");
    for (let i = 0; i < 50; i++) expect(library.get("x")?.name).toBe("X");
    expect(parse).toHaveBeenCalledTimes(1);
    store["utopia:pkg:x"] = JSON.stringify({ name: "Y", utopia: { v: 1, id: "x" } });
    expect(library.get("x")?.name).toBe("Y");
    parse.mockRestore();
  });
});
