// One haptics table (packages/util/feel.ts): every kind has a duration and a stated meaning, and the kinds used in source are in it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HAPTIC_MS, isHaptic } from "@utopia/util/feel";

describe("haptics table", () => {
  it("every kind has a duration and a meaning in the guide", () => {
    const guide = readFileSync("docs/contributor/packages.md", "utf8").split("\n").find((l) => l.startsWith("Haptics have one table"))!;
    for (const k of Object.keys(HAPTIC_MS)) expect(guide).toContain(`\`${k}\` `);
    for (const ms of Object.values(HAPTIC_MS)) expect(ms).toBeGreaterThan(0);
  });
  it("heavier feedback buzzes longer than a selection", () => {
    expect(HAPTIC_MS.select).toBeLessThan(HAPTIC_MS.light);
    expect(HAPTIC_MS.light).toBeLessThan(HAPTIC_MS.medium);
    expect(HAPTIC_MS.medium).toBeLessThan(HAPTIC_MS.heavy);
  });
  it("isHaptic accepts table kinds only", () => {
    expect(isHaptic("success")).toBe(true);
    expect(isHaptic("toString")).toBe(false);
    expect(isHaptic(3)).toBe(false);
  });
  it("the phone's haptic op reads this table, and the game cue kinds are all in it", () => {
    expect(readFileSync("packages/native/device.ts", "utf8")).toContain("HAPTIC_MS");
    const kinds = /const KINDS = \[((?:"\w+",? ?)+)\]/.exec(readFileSync("packages/kit/capabilities/game/renderer.tsx", "utf8"))?.[1].match(/"(\w+)"/g)?.map((x) => x.slice(1, -1)) ?? [];
    expect(kinds.length).toBeGreaterThan(0);
    for (const k of kinds) expect(isHaptic(k), k).toBe(true);
  });
});
