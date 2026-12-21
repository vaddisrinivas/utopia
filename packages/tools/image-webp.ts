// WebP via libwebp (@jsquash/webp, wasm): decode lossy and lossless, encode lossless. Its codec is stills-only, so the
// RIFF container and animation compositing are here. The wasm loads on first use (withWebp); calls stay synchronous.
import { UserError } from "@utopia/util/say";
import { gunzipSync } from "fflate";
import { ascii, Buf, le16, le32, newImg, type Img } from "./image-core";

type Codec = { decode(b: Uint8Array): { data: Uint8ClampedArray; width: number; height: number } | null; encode(d: Uint8ClampedArray | Uint8Array, w: number, h: number, o: object): Uint8Array | null };
let codec: { dec: Codec; enc: Codec; options: object } | undefined, missed = false;
const need = () => { if (codec) return codec; missed = true; throw new UserError("WebP codec not loaded yet"); };
export async function loadWebp() {
  if (codec) return;
  const [dec, enc, meta, { default: wasm }] = await Promise.all([import("@jsquash/webp/codec/dec/webp_dec.js"), import("@jsquash/webp/codec/enc/webp_enc.js"), import("@jsquash/webp/meta.js"), import("./image-webp-wasm.json")]);
  // inlined (gzip + base64): the phone's hidden WebView can't fetch a .wasm file from its bundle
  const start = (factory: unknown, b64: string) => (factory as (o: object) => Promise<Codec>)({ noInitialRun: true, locateFile: (f: string) => f, wasmBinary: gunzipSync(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))) });
  codec = { dec: await start(dec.default, wasm.dec), enc: await start(enc.default, wasm.enc), options: meta.defaultOptions };
}
/** Runs `f`; if it needed the codec before it was loaded, loads it and runs `f` again. */
export async function withWebp<T>(f: () => T | Promise<T>): Promise<T> {
  missed = false;
  try { const r = await f(); if (codec || !missed) return r; } catch (e) { if (codec || !missed) throw e; }
  await loadWebp();
  return f();
}

// ---- Container
export type WebpChunk = { id: string; data: Uint8Array };
export function webpChunks(b: Uint8Array): WebpChunk[] {
  if (ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") throw new UserError("Not a WebP");
  const out: WebpChunk[] = [], end = Math.min(b.length, le32(b, 4) + 8);
  for (let o = 12; o + 8 <= end; ) { const n = le32(b, o + 4); out.push({ id: ascii(b, o, 4), data: b.subarray(o + 8, o + 8 + n) }); o += 8 + n + (n & 1); }
  return out;
}
const u24 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const riff = (chunks: [string, Uint8Array][]) => {
  const body = new Buf().str("WEBP");
  for (const [id, data] of chunks) { body.str(id).u32(data.length, true).bytes(data); if (data.length & 1) body.u8(0); }
  const b = body.done();
  return new Buf().str("RIFF").u32(b.length, true).bytes(b).done();
};
const size24 = (w: number, h: number) => [w - 1, h - 1].flatMap((v) => [v & 255, (v >> 8) & 255, v >> 16]);
const vp8x = (flags: number, w: number, h: number) => Uint8Array.of(flags, 0, 0, 0, ...size24(w, h));
const decodeStill = (b: Uint8Array): Img => { const r = need().dec.decode(b); if (!r) throw new UserError("Bad WebP data"); return { w: r.width, h: r.height, d: new Uint8ClampedArray(r.data) as Img["d"] }; };
/** One frame's chunks, rewrapped as a still file (lossy-with-alpha needs a VP8X header). */
function frameImage(chunks: WebpChunk[], w: number, h: number): Img {
  const image = chunks.filter((c) => c.id === "VP8L" || c.id === "VP8 " || c.id === "ALPH");
  if (!image.some((c) => c.id !== "ALPH")) throw new UserError("WebP has no image data");
  const parts = image.map((c): [string, Uint8Array] => [c.id, c.data]);
  return decodeStill(riff(image.some((c) => c.id === "ALPH") ? [["VP8X", vp8x(0x10, w, h)], ...parts] : parts));
}

export type WebpAnim = { w: number; h: number; loop: number; frames: { img: Img; delay: number }[] };
export function decodeWebpAnim(b: Uint8Array): WebpAnim {
  const cs = webpChunks(b), x = cs.find((c) => c.id === "VP8X");
  if (!x || !(x.data[0] & 2)) { const img = decodeStill(b); return { w: img.w, h: img.h, loop: 0, frames: [{ img, delay: 0 }] }; }
  const W = u24(x.data, 4) + 1, H = u24(x.data, 7) + 1, anim = cs.find((c) => c.id === "ANIM"), canvas = newImg(W, H), frames: WebpAnim["frames"] = [];
  let dispose: number[] | null = null;
  for (const f of cs.filter((c) => c.id === "ANMF")) {
    const d = f.data, fx = u24(d, 0) * 2, fy = u24(d, 3) * 2, dur = u24(d, 12), flags = d[15];
    if (dispose) for (let y = dispose[1]; y < dispose[3]; y++) canvas.d.fill(0, (y * W + dispose[0]) * 4, (y * W + dispose[2]) * 4);
    const sub: WebpChunk[] = [];
    for (let o = 16; o + 8 <= d.length; ) { const n = le32(d, o + 4); sub.push({ id: ascii(d, o, 4), data: d.subarray(o + 8, o + 8 + n) }); o += 8 + n + (n & 1); }
    const im = frameImage(sub, u24(d, 6) + 1, u24(d, 9) + 1), blend = !(flags & 2);
    for (let y = 0; y < im.h && fy + y < H; y++)
      for (let xx = 0; xx < im.w && fx + xx < W; xx++) {
        const s = (y * im.w + xx) * 4, t = ((fy + y) * W + fx + xx) * 4, a = im.d[s + 3] / 255;
        if (!blend || a === 1) canvas.d.set(im.d.subarray(s, s + 4), t);
        else if (a > 0) { const da = canvas.d[t + 3] / 255, oa = a + da * (1 - a); for (let c = 0; c < 3; c++) canvas.d[t + c] = (im.d[s + c] * a + canvas.d[t + c] * da * (1 - a)) / oa; canvas.d[t + 3] = oa * 255; }
      }
    frames.push({ img: { w: W, h: H, d: canvas.d.slice() }, delay: dur / 10 });
    dispose = flags & 1 ? [fx, fy, Math.min(W, fx + im.w), Math.min(H, fy + im.h)] : null;
  }
  return { w: W, h: H, loop: anim ? le16(anim.data, 4) : 0, frames };
}
export const decodeWebp = (b: Uint8Array) => decodeWebpAnim(b).frames[0].img;

export function webpInfo(b: Uint8Array) {
  const cs = webpChunks(b), x = cs.find((c) => c.id === "VP8X"), l = cs.find((c) => c.id === "VP8L"), v = cs.find((c) => c.id === "VP8 ");
  let w = 0, h = 0, alpha = false;
  if (x) (w = u24(x.data, 4) + 1), (h = u24(x.data, 7) + 1), (alpha = !!(x.data[0] & 16));
  else if (l) (w = ((l.data[1] | (l.data[2] << 8)) & 0x3fff) + 1), (h = ((le32(l.data, 1) >>> 14) & 0x3fff) + 1), (alpha = !!(l.data[4] & 16));
  else if (v) (w = le16(v.data, 6) & 0x3fff), (h = le16(v.data, 8) & 0x3fff);
  const frames = cs.filter((c) => c.id === "ANMF"), anim = cs.find((c) => c.id === "ANIM");
  return {
    width: w, height: h, alpha, animated: frames.length > 0, frames: frames.length || 1,
    ...(anim && { loop: le16(anim.data, 4) || "forever", durationsMs: frames.map((f) => u24(f.data, 12)) }),
    compression: l || frames.some((f) => ascii(f.data, 16, 4) === "VP8L") ? "lossless (VP8L)" : "lossy (VP8)",
    chunks: cs.map((c) => ({ id: c.id.trim(), size: c.data.length })),
  };
}

// ---- Encoding

/** A lossless still. Quality 100 is exact; lower is libwebp's near-lossless preprocessing. */
export function encodeWebp(im: Img, quality = 100): Uint8Array {
  const { enc, options } = need(), out = enc.encode(im.d, im.w, im.h, { ...options, lossless: 1, exact: 1, quality: 75, near_lossless: Math.max(0, Math.min(100, Math.round(quality))) });
  if (!out) throw new UserError("WebP encoding failed");
  return new Uint8Array(out); // copied out of wasm memory
}

/** Animated lossless WebP. Opaque animations store only each frame's changed rectangle (unchanged pixels transparent, blended). */
export function encodeWebpAnim(frames: { img: Img; delay: number }[], loop = 0, quality = 100): Uint8Array {
  const { w, h } = frames[0].img;
  const allOpaque = frames.every((f) => { for (let i = 3; i < f.img.d.length; i += 4) if (f.img.d[i] !== 255) return false; return true; });
  const chunks: [string, Uint8Array][] = [
    ["VP8X", vp8x(0x12, w, h)],
    ["ANIM", new Buf().u32(0, true).u16(loop, true).done()],
  ];
  let prev: Img | null = null;
  for (const f of frames) {
    let x0 = 0, y0 = 0, x1 = w, y1 = h;
    const a = prev && new Uint32Array(prev.d.buffer, prev.d.byteOffset, w * h), c = new Uint32Array(f.img.d.buffer, f.img.d.byteOffset, w * h);
    if (a && allOpaque) {
      (x0 = w), (y0 = h), (x1 = 0), (y1 = 0);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] !== c[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = y + 1; }
      if (!x1) (x0 = y0 = 0), (x1 = y1 = 1);
      x0 &= ~1; y0 &= ~1;
    }
    const sub = newImg(x1 - x0, y1 - y0);
    for (let y = 0; y < sub.h; y++) for (let x = 0; x < sub.w; x++) { const s = (y + y0) * w + x + x0; if (!(a && allOpaque && a[s] === c[s])) sub.d.set(f.img.d.subarray(s * 4, s * 4 + 4), (y * sub.w + x) * 4); }
    const bits = webpChunks(encodeWebp(sub, quality)).find((x) => x.id === "VP8L")!.data, ms = Math.round(f.delay * 10);
    const hdr = new Buf().u8((x0 / 2) & 255).u8((x0 / 2) >> 8).u8(0).u8((y0 / 2) & 255).u8((y0 / 2) >> 8).u8(0);
    for (const v of [sub.w - 1, sub.h - 1, ms]) hdr.u8(v & 255).u8((v >> 8) & 255).u8(v >> 16);
    hdr.u8(a && allOpaque ? 0 : 2).str("VP8L").u32(bits.length, true).bytes(bits);
    if (bits.length & 1) hdr.u8(0);
    chunks.push(["ANMF", hdr.done()]);
    prev = f.img;
  }
  return riff(chunks);
}
