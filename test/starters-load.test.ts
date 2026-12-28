import { describe, expect, it, vi } from "vitest";
import { loadStarters, startersNow, STARTER_IDS } from "@utopia/runtime/startersLoad";

// PERF2: the starter apps are a separate chunk, read after the layout starts.
describe("starter apps load on demand", () => {
  it("none before the load, all after, ids equal the list the first run uses", async () => {
    expect(startersNow()).toEqual([]);
    const all = await loadStarters();
    expect(all.map((p) => p.utopia.id).sort()).toEqual([...STARTER_IDS].sort());
    expect(startersNow()).toBe(all);
  });
});

describe("shell lists are data", () => {
  it("families.json compiles, every byCategory target exists; starters.json and mcp-presets.json are non-empty lists", async () => {
    const { FAMILIES, familyById } = await import("@utopia/device/families");
    const data = (await import("@utopia/device/families.json")).default;
    expect(FAMILIES.length).toBe(data.families.length);
    for (const id of Object.values(data.byCategory)) expect(familyById(id as string)).toBeDefined();
    expect(STARTER_IDS.length).toBeGreaterThan(0);
    expect((await import("../src/shell/sys/mcp-presets.json")).default.every((p: { name: string; base: string }) => p.name && p.base)).toBe(true);
  });
});

it("a load that failed (offline) is tried again", async () => {
  vi.resetModules();
  await import("@utopia/device/device");
  vi.doMock("@utopia/runtime/starters", () => { throw new Error("offline"); });
  const { loadStarters: load } = await import("@utopia/runtime/startersLoad");
  await expect(load()).rejects.toThrow();
  vi.doUnmock("@utopia/runtime/starters");
  expect((await load()).length).toBe(STARTER_IDS.length);
});
