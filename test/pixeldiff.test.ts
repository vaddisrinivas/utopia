// @no-shell
// The screenshot comparator (scripts/pixeldiff.mts): passes anti-aliasing noise, fails a 1-px shift or a size change.
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { decode, diff, encode, perceptual } from "../scripts/pixeldiff.mts";

/** A 390×200 light screen with a dark 120×40 box at (x, y), and optional faint noise on its edge. */
const shot = (x: number, y = 60, noise = 0, w = 390) => {
  const img = decode(encode({ width: w, height: 200, data: Buffer.alloc(w * 200 * 4, 0xf4) }));
  for (let j = y; j < y + 40; j++)
    for (let i = x; i < x + 120; i++) {
      const edge = i === x || j === y, v = edge ? 0x20 + noise : 0x20;
      img.data.set([v, v, v, 255], (j * w + i) * 4);
    }
  return encode(img);
};

describe("pixeldiff", () => {
  it("passes the same picture, and anti-aliasing noise under the threshold", () => {
    expect(diff(shot(40), shot(40))).toMatchObject({ ok: true, changed: 0, image: undefined });
    expect(diff(shot(40), shot(40, 60, 20))).toMatchObject({ ok: true, changed: 0 });
  });
  it("fails a box moved by one pixel, with a diff image", () => {
    const d = diff(shot(40), shot(41));
    expect(d.ok).toBe(false);
    expect(d.changed).toBe(80); // the box's left and right columns, 40 px tall
    expect(decode(d.image!).width).toBe(390);
  });
  it("tolerates a few strong changed pixels, up to maxRatio", () => {
    expect(diff(shot(40), shot(40, 60, 100)).changed).toBe(159); // the top row and left column
    expect(diff(shot(40), shot(40, 60, 100), { maxRatio: 0.003 }).ok).toBe(true);
  });
  it("fails a size change outright", () => expect(diff(shot(40), shot(40, 60, 0, 391))).toMatchObject({ ok: false, ratio: 1 }));
});

describe("perceptual", () => {
  it("passes a 1-px shift and noise, fails a moved box and a size change", () => {
    expect(perceptual(shot(40), shot(41)).ok).toBe(true);
    expect(perceptual(shot(40), shot(40, 60, 100)).ok).toBe(true);
    expect(perceptual(shot(40), shot(120)).ok).toBe(false);
    expect(perceptual(shot(40), shot(40, 60, 0, 391)).ok).toBe(false);
  });
});
