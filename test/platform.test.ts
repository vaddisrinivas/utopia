// R5: platform differences go through packages/util/platform.ts (`pick`, `isWeb`). The number of direct `Platform.OS` checks only goes down: lower the ceiling when you remove some.
import { execSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";

const rn = vi.hoisted(() => ({ Platform: { OS: "ios" as string } }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(rn) }));

describe("platform adapters", () => {
  it("picks the exact platform, then native for a phone or desktop app, then web, and says so when none fits", async () => {
    const { pick, isWeb } = await import("@utopia/util/platform");
    const a = { web: "w", native: "n", android: "a" };
    expect([pick(a), isWeb()]).toEqual(["n", false]); // ios: no exact one, so native
    rn.Platform.OS = "android";
    expect(pick(a)).toBe("a");
    rn.Platform.OS = "web";
    expect([pick(a), isWeb()]).toEqual(["w", true]);
    expect(pick({ ios: 1 }, 2)).toBe(2);
    expect(() => pick({ ios: 1 })).toThrow(/Not available on web/);
    rn.Platform.OS = "macos";
    expect(pick({ native: "mac" })).toBe("mac");
  });
  it("holds the number of direct Platform.OS checks", () => {
    const n = Number(execSync(`git grep -n "Platform\\.OS" -- src packages ':!*.gen.ts' ':!packages/util/platform.ts' | wc -l`, { encoding: "utf8" }));
    expect(n).toBeLessThanOrEqual(92);
  });
});
