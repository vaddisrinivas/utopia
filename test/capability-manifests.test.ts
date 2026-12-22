// The building-block generator (scripts/language.mts, scripts/lib/capabilities.mts): the lists it builds from packages/capabilities/*/manifest.ts equal the expected ones.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("the capability generator", () => {
  it("builds the lists from the manifests, in their order, and they match the generated files", async () => {
    // @ts-expect-error tsx-only script path
    const { loadCapabilities, folders } = await import("../scripts/lib/capabilities.mts");
    const { componentsOf, permissionsOf, screenOf } = await import("@utopia/capabilities/pure");
    const caps = await loadCapabilities();
    expect(folders()).toEqual(["ar", "game", "plot3d", "rtc", "scene3d", "thumb3d"]);
    expect(caps.map((c) => c.name)).toEqual(["game", "ar", "rtc", "scene3d", "plot3d", "thumb3d"]); // by `order`
    expect(componentsOf(caps).map((c) => c.name)).toEqual(["Game", "ARScene", "Scene3D", "Plot3D", "Thumb3D"]);
    expect(permissionsOf(caps)).toEqual(["ar", "rtc"]);
    expect(screenOf(caps)).toEqual(["arStart", "rtcJoin"]);
    const gen = readFileSync("packages/spec/src/language.gen.ts", "utf8");
    expect(gen).toContain('export const CAP_PERMISSIONS = ["ar", "rtc"] as const;');
    expect(gen).toContain('export const CAP_SCREEN: readonly string[] = ["arStart", "rtcJoin"];');
    expect(gen).toMatch(/"Skia", "Game", "Rive", "ARScene", "Scene3D", "Plot3D", "Thumb3D", "VegaChart"\]/); // each in its old place (`after`)
    const reg = readFileSync("packages/capabilities/registry.gen.ts", "utf8"), rend = readFileSync("packages/kit/capabilities/index.gen.ts", "utf8");
    expect(reg).toContain("export const MANIFESTS: readonly Capability[] = [cap0, cap1, cap2, cap3, cap4, cap5];");
    expect(rend).toContain("...gameBlocks, ...arBlocks, ...plot3dBlocks, ...thumb3dBlocks"); // Scene3D's renderer stays in draw.tsx: no `renderer`
  });
});
