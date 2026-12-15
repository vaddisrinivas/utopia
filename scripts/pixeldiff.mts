// A small pixel diff for screenshot checks; pngjs comes with Playwright, so no new dependency.
// Tolerant of anti-aliasing: a pixel counts as changed only past `threshold` (0-255, any channel), and a shot fails only past `maxRatio` changed pixels.
import { createRequire } from "node:module";

type Img = { width: number; height: number; data: Buffer };
const { PNG } = createRequire(`${process.cwd()}/`)("pngjs") as { PNG: { new (o: { width: number; height: number }): Img; sync: { read(b: Buffer): Img; write(i: Img, o?: { deflateLevel?: number }): Buffer } } };

export const decode = (b: Buffer) => PNG.sync.read(b);
export const encode = (i: Img) => PNG.sync.write(i, { deflateLevel: 9 });

export type Diff = { ok: boolean; changed: number; ratio: number; image?: Buffer };

/** Compares two PNGs. `image` shows changed pixels red over a faded copy of `a`; a size change fails outright. */
export function diff(a: Buffer, b: Buffer, { threshold = 32, maxRatio = 0.0002 } = {}): Diff {
  const x = decode(a), y = decode(b);
  if (x.width !== y.width || x.height !== y.height) return { ok: false, changed: Math.max(x.width * x.height, y.width * y.height), ratio: 1 };
  const out = new PNG({ width: x.width, height: x.height });
  let changed = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    const d = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2]), Math.abs(x.data[i + 3] - y.data[i + 3]));
    const grey = 255 - (255 - (x.data[i] + x.data[i + 1] + x.data[i + 2]) / 3) * 0.2;
    if (d > threshold) changed++;
    out.data.set(d > threshold ? [255, 0, 0, 255] : [grey, grey, grey, 255], i);
  }
  const ratio = changed / (x.width * x.height);
  return { ok: ratio <= maxRatio, changed, ratio, image: changed ? encode(out) : undefined };
}
