// GIF via omggif (LZW, interlace, transparency, loop). Ours: disposal compositing, palette choice, frame-difference optimisation, delay rewrite.
import { UserError } from "@utopia/util/say";
import { GifReader, GifWriter } from "omggif";
import { ascii, Buf, newImg, quantize, remap, type Img } from "./image-core";

export type GifFrame = { img: Img; delay: number }; // delay in 1/100 s
export type GifRaw = { x: number; y: number; w: number; h: number; delay: number; disposal: number; transparent: number; interlaced: boolean; colors: number; local: boolean };
export type Gif = { w: number; h: number; loop: number | null; globalColors: number; frames: GifFrame[]; raw: GifRaw[]; comments: string[]; version: string };

const subBlocks = (b: Uint8Array, o: number) => { const parts: Uint8Array[] = []; while (o < b.length && b[o]) { parts.push(b.subarray(o + 1, o + 1 + b[o])); o += b[o] + 1; } return { parts, end: o + 1 }; };
const start = (b: Uint8Array) => 13 + (b[10] & 0x80 ? 3 << ((b[10] & 7) + 1) : 0);
/** The blocks after the header: extensions (label, data sub-blocks) and images (label -1), each from `at` to `end`. */
function* blocks(b: Uint8Array) {
  for (let o = start(b); o < b.length; ) {
    const at = o;
    if (b[o] === 0x21) { const { parts, end } = subBlocks(b, o + 2); yield { at, end: (o = end), label: b[at + 1], parts }; }
    else if (b[o] === 0x2c) { const p = o + 10 + (b[o + 9] & 0x80 ? 3 << ((b[o + 9] & 7) + 1) : 0); yield { at, end: (o = subBlocks(b, p + 1).end), label: -1, parts: [] }; }
    else return;
  }
}

/** Frames composited onto the canvas (omggif decodes; we apply disposal), plus per-frame details and comments. */
export function decodeGif(b: Uint8Array, maxFrames = Infinity): Gif {
  const version = ascii(b, 0, 6);
  if (!version.startsWith("GIF8")) throw new UserError("Not a GIF");
  const r = new GifReader(b), { width: w, height: h } = r, d = newImg(w, h).d;
  const comments = [...blocks(b)].filter((k) => k.label === 0xfe).map((k) => k.parts.map((p) => ascii(p, 0, p.length)).join(""));
  const g: Gif = { w, h, loop: r.loopCount() ?? null, globalColors: b[10] & 0x80 ? 2 << (b[10] & 7) : 0, frames: [], raw: [], comments, version };
  for (let i = 0; i < Math.min(r.numFrames(), maxFrames); i++) {
    const f = r.frameInfo(i), saved = f.disposal === 3 ? d.slice() : null;
    r.decodeAndBlitFrameRGBA(i, d);
    g.frames.push({ img: { w, h, d: d.slice() }, delay: f.delay });
    g.raw.push({ x: f.x, y: f.y, w: f.width, h: f.height, delay: f.delay, disposal: f.disposal, transparent: f.transparent_index ?? -1, interlaced: f.interlaced, colors: f.palette_size ?? 0, local: f.has_local_palette });
    if (f.disposal === 2) for (let y = f.y; y < Math.min(h, f.y + f.height); y++) d.fill(0, (y * w + f.x) * 4, (y * w + Math.min(w, f.x + f.width)) * 4);
    else if (saved) d.set(saved);
  }
  if (!g.frames.length) throw new UserError("GIF has no frames");
  return g;
}

/** Palette indices for one frame: exact when it has ≤256 colours, else quantized (optionally dithered). Index `t` is transparent if any. */
function indexFrame(im: Img, maxColors: number, dither: boolean, mask?: Uint8Array): { idx: Uint8Array; pal: Uint8Array; t: number } {
  const n = im.w * im.h, d = im.d, seen = new Map<number, number>(), u = new Uint32Array(d.buffer, d.byteOffset, n);
  let hasT = false;
  for (let i = 0; i < n && seen.size <= maxColors; i++) { if (d[i * 4 + 3] < 128 || mask?.[i]) { hasT = true; continue; } const c = u[i] | 0xff000000; if (!seen.has(c)) seen.set(c, seen.size); }
  const room = maxColors - (hasT ? 1 : 0);
  let pal: Uint8Array, idx: Uint8Array = new Uint8Array(n);
  if (seen.size <= room) {
    pal = new Uint8Array(seen.size * 4);
    for (const [c, i] of seen) pal.set([c & 255, (c >> 8) & 255, (c >> 16) & 255, 255], i * 4);
    for (let i = 0; i < n; i++) idx[i] = d[i * 4 + 3] < 128 || mask?.[i] ? 0 : seen.get(u[i] | 0xff000000)!;
  } else {
    const flat = { w: im.w, h: im.h, d: Uint8ClampedArray.from(d, (v, i) => ((i & 3) === 3 ? 255 : v)) };
    pal = quantize(flat, room).colors;
    idx = remap(flat, pal, dither);
  }
  const t = hasT ? pal.length / 4 : -1;
  if (hasT) for (let i = 0; i < n; i++) if (d[i * 4 + 3] < 128 || mask?.[i]) idx[i] = t;
  return { idx, pal, t };
}

export type GifOpts = { loop?: number; colors?: number; dither?: boolean; optimize?: boolean };

/** Encode frames (all the same size) as an animated GIF (omggif writes it). With optimize, opaque frames only store the changed rectangle. */
export function encodeGif(frames: GifFrame[], o: GifOpts = {}): Uint8Array {
  const { w, h } = frames[0].img, colors = Math.max(2, Math.min(256, o.colors ?? 256));
  const gw = new GifWriter(new Uint8Array(1024 + frames.length * (w * h * 2 + 1024)), w, h, frames.length > 1 ? { loop: o.loop ?? 0 } : {});
  const allOpaque = frames.every((f) => { for (let i = 3; i < f.img.d.length; i += 4) if (f.img.d[i] < 128) return false; return true; });
  let prev: Img | null = null;
  for (const f of frames) {
    if (f.img.w !== w || f.img.h !== h) throw new UserError("All GIF frames must be the same size");
    let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1, sub = f.img, mask: Uint8Array | undefined;
    if (o.optimize && allOpaque && prev) {
      const a = new Uint32Array(prev.d.buffer, prev.d.byteOffset, w * h), c = new Uint32Array(f.img.d.buffer, f.img.d.byteOffset, w * h);
      (x0 = w), (y0 = h), (x1 = -1), (y1 = -1);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] !== c[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
      if (x1 < 0) (x0 = y0 = 0), (x1 = y1 = 0);
      const sw = x1 - x0 + 1, sh = y1 - y0 + 1;
      sub = newImg(sw, sh); mask = new Uint8Array(sw * sh);
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const s = (y + y0) * w + x + x0; sub.d.set(f.img.d.subarray(s * 4, s * 4 + 4), (y * sw + x) * 4); mask[y * sw + x] = a[s] === c[s] ? 1 : 0; }
    }
    prev = f.img;
    const { idx, pal, t } = indexFrame(sub, colors, !!o.dither, mask), n = pal.length / 4 + (t >= 0 ? 1 : 0);
    let bits = 1; while (1 << bits < n) bits++;
    const palette = Array.from({ length: 1 << bits }, (_, i) => (i * 4 < pal.length ? (pal[i * 4] << 16) | (pal[i * 4 + 1] << 8) | pal[i * 4 + 2] : 0));
    gw.addFrame(x0, y0, sub.w, sub.h, idx as unknown as number[], { palette, delay: Math.max(0, Math.round(f.delay)), disposal: allOpaque ? 1 : 2, ...(t >= 0 ? { transparent: t } : {}) });
  }
  return (gw.getOutputBuffer() as Uint8Array).slice(0, gw.end());
}

/** Rewrite every frame's delay without touching image data (adds a control block where a frame has none). */
export function setGifDelay(b: Uint8Array, delay: number): Uint8Array {
  if (!ascii(b, 0, 4).startsWith("GIF8")) throw new UserError("Not a GIF");
  const out = new Buf().bytes(b.subarray(0, start(b)));
  out.b[3] = 0x38; out.b[4] = 0x39; // GIF89a: needed for graphic control blocks
  let hadGce = false, last = start(b);
  for (const k of blocks(b)) {
    const blk = b.slice(k.at, (last = k.end));
    if (k.label === 0xf9) (blk[4] = delay & 255), (blk[5] = delay >> 8), (hadGce = true);
    else if (k.label < 0) { if (!hadGce) out.bytes([0x21, 0xf9, 4, 0, delay & 255, delay >> 8, 0, 0]); hadGce = false; }
    out.bytes(blk);
  }
  return out.bytes(b.subarray(last)).done();
}
