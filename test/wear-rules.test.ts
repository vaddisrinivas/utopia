// The pure rules of plugins/wear Wear2.kt (rotary steps, ambient dimming and burn-in shift, screen padding), mirrored here;
// the Kotlin constants are read from the source so the two cannot drift apart.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const kt = readFileSync("plugins/wear/src/main/java/dev/utopia/wear/Wear2.kt", "utf8");
const num = (name: string) => Number(new RegExp(`const val ${name} = ([0-9.]+)f?`).exec(kt)?.[1]);
const EPS = num("EPS_PX"), PX = num("PX_PER_DETENT"), SHIFT = num("SHIFT_PX"), GRAY = num("AMBIENT_GRAY");

const detents = (acc: number, delta: number) => { const sum = acc + delta; const n = Math.trunc((sum + (sum >= 0 ? EPS : -EPS)) / PX); return [n, sum - n * PX] as const; };
const stepped = (v: number, n: number, step: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round((v + n * Math.max(step, 0.001)) * 1000) / 1000));
const dim = (argb: number) => { const l = (0.299 * ((argb >> 16) & 255) + 0.587 * ((argb >> 8) & 255) + 0.114 * (argb & 255)) * GRAY; const g = Math.min(255, Math.max(0, Math.round(l))); return ((argb >>> 24) << 24 | g << 16 | g << 8 | g) >>> 0; };
const shift = (m: number) => { const k = ((m % 9) + 9) % 9; return [((k % 3) - 1) * SHIFT, (Math.floor(k / 3) - 1) * SHIFT]; };

describe("wear rotary", () => {
  it("constants are read from the Kotlin source", () => { expect([PX, SHIFT, GRAY].every(Number.isFinite)).toBe(true); });
  it("a click just short of a full detent (float noise) still counts", () => { expect(detents(0, PX - 0.2)[0]).toBe(1); });
  it("one detent of pixels is one step", () => { expect(detents(0, PX)).toEqual([1, 0]); expect(detents(0, -PX)[0]).toBe(-1); });
  it("a slow turn adds up to a detent, the remainder kept", () => {
    let acc = 0, n = 0;
    for (let i = 0; i < 5; i++) { const [k, r] = detents(acc, PX / 4); n += k; acc = r; }
    expect(n).toBe(1); expect(acc).toBeCloseTo(PX / 4);
  });
  it("water goes +-1 a detent and stays in range", () => {
    expect(stepped(3, 1, 1, 0, 100000)).toBe(4);
    expect(stepped(3, -5, 1, 0, 100000)).toBe(0);
    expect(stepped(1, -1, 1, 1, 180)).toBe(1);
    expect(stepped(0.5, 1, 0.25, 0, 10)).toBeCloseTo(0.75);
  });
  it("starts from the number the app has: large, broken or below zero", () => {
    expect([250000, 72.5, -5].map((v) => stepped(v, 1, 1, -1e9, 1e9))).toEqual([250001, 73.5, -4]);
    expect(kt).toContain("(((value + n * step.coerceAtLeast(0.001f).toDouble()) * 1000).roundToLong() / 1000.0)"); // the rule mirrored above
  });
});

describe("wear ambient", () => {
  it("dims to gray, keeps alpha, white is dimmer, black stays black", () => {
    const w = dim(0xffffffff); expect(w >>> 24).toBe(255); expect((w >> 16) & 255).toBe((w >> 8) & 255); expect(w & 255).toBeLessThan(255);
    expect(dim(0xff000000)).toBe(0xff000000);
    expect(dim(0x80ff0000) >>> 24).toBe(0x80);
  });
  it("burn-in shift visits nine places within +-SHIFT and never repeats back to back", () => {
    const seen = new Set<string>();
    for (let m = 0; m < 1440; m++) { const [x, y] = shift(m); expect(Math.abs(x)).toBeLessThanOrEqual(SHIFT); expect(Math.abs(y)).toBeLessThanOrEqual(SHIFT); seen.add(`${x},${y}`); expect(shift(m + 1)).not.toEqual([x, y]); }
    expect(seen.size).toBe(9);
  });
});
