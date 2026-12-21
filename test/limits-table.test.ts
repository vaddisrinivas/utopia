import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIMITS, bytesOf } from "@utopia/spec/src/format";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("one limits table", () => {
  it("every byte limit has a reason and a value in LIMITS", () => {
    for (const k of ["gameSaveKB", "roomKB", "hookKB", "reviewKB", "modelKB"] as const) expect(LIMITS[k]).toBeGreaterThan(0);
    expect(bytesOf(LIMITS.gameSaveKB)).toBe(1024 * 1024);
  });
  it("no byte literals outside the table in the limit owners", () => {
    for (const p of ["src/games/bridge.ts", "packages/net/guard.ts", "packages/runtime/review.ts", "packages/blocks/scene3d.ts"]) {
      expect(src(p), p).not.toMatch(/\d+ ?\* ?1024|[*/] ?1024\b/);
    }
  });
});
