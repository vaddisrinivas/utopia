// The loading port (packages/util/loadPort.ts): with no owner loaded it throws, so an erase can't pass for done.
import { describe, expect, it, vi } from "vitest";

describe("load port", () => {
  it("throws until the owner has said how to load it", async () => {
    vi.resetModules();
    const { load, setLoads } = await import("@utopia/util/loadPort");
    expect(() => load("erase")).toThrow(/erase used before/);
    const owner = { eraseAll: async () => [], goOnErasing: async () => undefined, eraseWorkspace: async () => [] };
    setLoads({ erase: async () => owner });
    expect(await load("erase")).toBe(owner);
  });
});
