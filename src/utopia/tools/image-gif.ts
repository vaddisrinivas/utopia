// GIF: LZW decode/encode, frames with disposal, transparency, delays, loop count, interlace; frame-difference optimisation.
import { ascii, Buf, newImg, quantize, remap, type Img } from "./image-core";

export type GifFrame = { img: Img; delay: number }; // delay in 1/100 s
export type GifRaw = { x: number; y: number; w: number; h: number; delay: number; disposal: number; transparent: number; interlaced: boolean; colors: number; local: boolean };
export type Gif = { w: number; h: number; loop: number | null; globalColors: number; frames: GifFrame[]; raw: GifRaw[]; comments: string[]; version: string };

const subBlocks = (b: Uint8Array, o: number) => { const parts: Uint8Array[] = []; while (o < b.length && b[o]) { parts.push(b.subarray(o + 1, o + 1 + b[o])); o += b[o] + 1; } return { parts, end: o + 1 }; };

function lzwDecode(data: Uint8Array, min: number, n: number): Uint8Array {
  const out = new Uint8Array(n), prefix = new Int16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), len = new Uint16Array(4096);
  const clear = 1 << min, eoi = clear + 1;
  for (let i = 0; i < clear; i++) (suffix[i] = first[i] = i), (len[i] = 1);
  let size = min + 1, next = eoi + 1, prev = -1, acc = 0, nb = 0, op = 0;
  for (let p = 0; p < data.length && op < n; ) {
    while (nb < size && p < data.length) (acc |= data[p++] << nb), (nb += 8);
    if (nb < size) break;
    const code = acc & ((1 << size) - 1);
    acc >>>= size; nb -= size;
    if (code === clear) { size = min + 1; next = eoi + 1; prev = -1; continue; }
    if (code === eoi) break;
    if (prev < 0) { if (code < clear) out[op++] = code; prev = code; continue; }
    const known = code < next;
    if (!known && code !== next) break; // corrupt stream
    if (next < 4096) { prefix[next] = prev; suffix[next] = known ? first[code] : first[prev]; first[next] = first[prev]; len[next] = len[prev] + 1; next++; if (next >= 1 << size && size < 12) size++; }
    // write the string for `code` (now in the table) backwards
    let k = known ? code : next - 1;
    const l = len[k], end = Math.min(op + l, n);
    for (let i = op + l - 1; i >= op; i--, k = prefix[k]) if (i < end) out[i] = suffix[k];
    op = end;
    prev = code;
  }
  return out;
}

export function decodeGif(b: Uint8Array, maxFrames = Infinity): Gif {
  const version = ascii(b, 0, 6);
  if (!version.startsWith("GIF8")) throw new Error("Not a GIF");
  const w = b[6] | (b[7] << 8), h = b[8] | (b[9] << 8), pk = b[10];
  let o = 13, gct: Uint8Array | null = null;
  if (pk & 0x80) { const n = 3 << ((pk & 7) + 1); gct = b.subarray(o, o + n); o += n; }
  const g: Gif = { w, h, loop: null, globalColors: gct ? gct.length / 3 : 0, frames: [], raw: [], comments: [], version };
  const canvas = newImg(w, h);
  let gce = { delay: 0, disposal: 0, transparent: -1 };
  while (o < b.length && g.frames.length < maxFrames) {
    const t = b[o++];
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[o++], { parts, end } = subBlocks(b, o);
      if (label === 0xf9 && parts[0]?.length >= 4) { const p = parts[0]; gce = { delay: p[1] | (p[2] << 8), disposal: (p[0] >> 2) & 7, transparent: p[0] & 1 ? p[3] : -1 }; }
      else if (label === 0xff && parts[0] && ascii(parts[0], 0, 8) === "NETSCAPE" && parts[1]?.[0] === 1) g.loop = parts[1][1] | (parts[1][2] << 8);
      else if (label === 0xfe) g.comments.push(parts.map((p) => ascii(p, 0, p.length)).join(""));
      o = end;
      continue;
    }
    if (t !== 0x2c) break;
    const fx = b[o] | (b[o + 1] << 8), fy = b[o + 2] | (b[o + 3] << 8), fw = b[o + 4] | (b[o + 5] << 8), fh = b[o + 6] | (b[o + 7] << 8), fp = b[o + 8];
    o += 9;
    let pal = gct;
    if (fp & 0x80) { const n = 3 << ((fp & 7) + 1); pal = b.subarray(o, o + n); o += n; }
    const min = b[o++], { parts, end } = subBlocks(b, o);
    o = end;
    const len = parts.reduce((s, p) => s + p.length, 0), data = new Uint8Array(len);
    parts.reduce((at, p) => (data.set(p, at), at + p.length), 0);
    const idx = lzwDecode(data, min, fw * fh), interlaced = !!(fp & 0x40);
    const rows = interlaced ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([s, st]) => Array.from({ length: Math.max(0, Math.ceil((fh - s) / st)) }, (_, i) => s + i * st)) : null;
    const saved = gce.disposal === 3 ? canvas.d.slice() : null, d = canvas.d;
    for (let r = 0; r < fh; r++) {
      const y = fy + (rows ? rows[r] : r);
      if (y >= h) continue;
      for (let x = 0; x < fw; x++) {
        const p = idx[r * fw + x], X = fx + x;
        if (p === gce.transparent || X >= w || !pal || p * 3 >= pal.length) continue;
        const q = (y * w + X) * 4;
        d[q] = pal[p * 3]; d[q + 1] = pal[p * 3 + 1]; d[q + 2] = pal[p * 3 + 2]; d[q + 3] = 255;
      }
    }
    g.frames.push({ img: { w, h, d: d.slice() }, delay: gce.delay });
    g.raw.push({ x: fx, y: fy, w: fw, h: fh, delay: gce.delay, disposal: gce.disposal, transparent: gce.transparent, interlaced, colors: pal ? pal.length / 3 : 0, local: !!(fp & 0x80) });
    if (gce.disposal === 2) for (let y = fy; y < Math.min(h, fy + fh); y++) d.fill(0, (y * w + fx) * 4, (y * w + Math.min(w, fx + fw)) * 4);
    else if (saved) d.set(saved);
    gce = { delay: 0, disposal: 0, transparent: -1 };
  }
  if (!g.frames.length) throw new Error("GIF has no frames");
  return g;
}

function lzwEncode(out: Buf, idx: Uint8Array, min: number) {
  const clear = 1 << min, eoi = clear + 1;
  let size = min + 1, next = eoi + 1, dict = new Map<number, number>(), acc = 0, nb = 0;
  const block: number[] = [];
  const put = (code: number) => {
    acc |= code << nb; nb += size;
    while (nb >= 8) { block.push(acc & 255); acc >>>= 8; nb -= 8; if (block.length === 255) (out.u8(255).bytes(block), (block.length = 0)); }
  };
  out.u8(min);
  put(clear);
  let pre = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i], key = (pre << 8) | k, hit = dict.get(key);
    if (hit !== undefined) { pre = hit; continue; }
    put(pre);
    if (next === 4096) { put(clear); dict = new Map(); next = eoi + 1; size = min + 1; }
    else { if (next >= 1 << size) size++; dict.set(key, next++); }
    pre = k;
  }
  put(pre);
  put(eoi);
  if (nb > 0) block.push(acc & 255);
  if (block.length) out.u8(block.length).bytes(block);
  out.u8(0);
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

/** Encode frames (all the same size) as an animated GIF. With optimize, opaque frames only store the changed rectangle. */
export function encodeGif(frames: GifFrame[], o: GifOpts = {}): Uint8Array {
  const { w, h } = frames[0].img, colors = Math.max(2, Math.min(256, o.colors ?? 256));
  const out = new Buf().str("GIF89a").u16(w, true).u16(h, true).u8(0x70).u8(0).u8(0);
  if (frames.length > 1) out.u8(0x21).u8(0xff).u8(11).str("NETSCAPE2.0").u8(3).u8(1).u16(o.loop ?? 0, true).u8(0);
  const allOpaque = frames.every((f) => { for (let i = 3; i < f.img.d.length; i += 4) if (f.img.d[i] < 128) return false; return true; });
  let prev: Img | null = null;
  for (const f of frames) {
    if (f.img.w !== w || f.img.h !== h) throw new Error("All GIF frames must be the same size");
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
    const disposal = allOpaque ? 1 : 2;
    out.u8(0x21).u8(0xf9).u8(4).u8((disposal << 2) | (t >= 0 ? 1 : 0)).u16(Math.max(0, Math.round(f.delay)), true).u8(t >= 0 ? t : 0).u8(0);
    out.u8(0x2c).u16(x0, true).u16(y0, true).u16(sub.w, true).u16(sub.h, true).u8(0x80 | (bits - 1));
    for (let i = 0; i < 1 << bits; i++) out.bytes(i * 4 < pal.length ? pal.subarray(i * 4, i * 4 + 3) : [0, 0, 0]);
    lzwEncode(out, idx, Math.max(2, bits));
  }
  return out.u8(0x3b).done();
}

/** Rewrite every frame's delay without touching image data (adds a control block where a frame has none). */
export function setGifDelay(b: Uint8Array, delay: number): Uint8Array {
  if (!ascii(b, 0, 4).startsWith("GIF8")) throw new Error("Not a GIF");
  const out = new Buf();
  let o = 13;
  if (b[10] & 0x80) o += 3 << ((b[10] & 7) + 1);
  out.bytes(b.subarray(0, o));
  out.b[3] = 0x38; out.b[4] = 0x39; // GIF89a: needed for graphic control blocks
  let hadGce = false;
  while (o < b.length) {
    const t = b[o];
    if (t === 0x21) {
      const { end } = subBlocks(b, o + 2), blk = b.slice(o, end);
      if (b[o + 1] === 0xf9) { blk[4] = delay & 255; blk[5] = delay >> 8; hadGce = true; }
      out.bytes(blk); o = end; continue;
    }
    if (t === 0x2c) {
      if (!hadGce) out.bytes([0x21, 0xf9, 4, 0, delay & 255, delay >> 8, 0, 0]);
      hadGce = false;
      let p = o + 10;
      if (b[o + 9] & 0x80) p += 3 << ((b[o + 9] & 7) + 1);
      const { end } = subBlocks(b, p + 1);
      out.bytes(b.subarray(o, end)); o = end; continue;
    }
    out.bytes(b.subarray(o)); break;
  }
  return out.done();
}
