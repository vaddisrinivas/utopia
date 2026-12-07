// Shared image basics: the RGBA image type, a growable byte writer, colours and colour quantization.

/** An RGBA image: 4 bytes per pixel, rows top to bottom. */
export type Img = { w: number; h: number; d: Uint8ClampedArray };
export type RGBA = [number, number, number, number];

export const newImg = (w: number, h: number, fill?: RGBA): Img => {
  if (!(w > 0 && h > 0) || w * h > 120e6) throw new Error(`Bad image size ${w}x${h}`);
  const d = new Uint8ClampedArray(w * h * 4);
  if (fill && fill.some((v) => v)) new Uint32Array(d.buffer).fill(pack(fill));
  return { w, h, d };
};
export const clone = (im: Img): Img => ({ w: im.w, h: im.h, d: im.d.slice() });
/** RGBA as one little-endian 32-bit word (the layout of a Uint32Array view on the pixels). */
export const pack = ([r, g, b, a]: RGBA) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
export const px = (im: Img, x: number, y: number): RGBA => { const i = (y * im.w + x) * 4, d = im.d; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
export const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
export const clamp = (v: number, lo = 0, hi = 255) => (v < lo ? lo : v > hi ? hi : v);
export const opaque = (im: Img) => { for (let i = 3; i < im.d.length; i += 4) if (im.d[i] !== 255) return false; return true; };

/** Deterministic PRNG (mulberry32) so effects with noise are reproducible. */
export const rng = (seed = 1) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const NAMED: Record<string, string> = {
  white: "fff", black: "000", red: "f00", green: "0f0", lime: "0f0", blue: "00f", yellow: "ff0", cyan: "0ff", magenta: "f0f", gray: "808080", grey: "808080",
  silver: "c0c0c0", orange: "ffa500", purple: "800080", pink: "ffc0cb", brown: "a52a2a", navy: "000080", teal: "008080", maroon: "800000", olive: "808000", gold: "ffd700",
};
/** "#rgb", "#rrggbb", "#rrggbbaa", "rgb(1,2,3)", "rgba(1,2,3,0.5)", a few names, or "transparent"/"none". */
export function parseColor(s: unknown, dflt: RGBA = [0, 0, 0, 255]): RGBA {
  let t = String(s ?? "").trim().toLowerCase();
  if (!t) return dflt;
  if (t === "transparent" || t === "none") return [0, 0, 0, 0];
  const m = /^rgba?\(([^)]+)\)$/.exec(t);
  if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [clamp(p[0] | 0), clamp(p[1] | 0), clamp(p[2] | 0), p.length > 3 ? clamp(Math.round((p[3] > 1 ? p[3] / 255 : p[3]) * 255)) : 255]; }
  t = NAMED[t] ?? t.replace(/^#/, "");
  if (/^[0-9a-f]{3,4}$/.test(t)) t = [...t].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(t)) throw new Error(`Unknown colour "${s}"`);
  const n = (i: number) => parseInt(t.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), t.length === 8 ? n(6) : 255];
}
export const toHex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
/** "800x600" → [800, 600]; either side may be missing ("800x", "x600"). */
export const parseSize = (s: unknown): [number, number] => {
  const m = /^\s*(\d*)\s*[x×*,\s]\s*(\d*)\s*$/i.exec(String(s ?? ""));
  if (!m || (!m[1] && !m[2])) { const n = parseInt(String(s), 10); if (n > 0) return [n, n]; throw new Error(`Size should look like 800x600, not "${s}"`); }
  return [m[1] ? +m[1] : 0, m[2] ? +m[2] : 0];
};

/** A growable byte buffer. */
export class Buf {
  b = new Uint8Array(1024);
  n = 0;
  need(k: number) { if (this.n + k > this.b.length) { const nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); nb.set(this.b.subarray(0, this.n)); this.b = nb; } }
  u8(v: number) { this.need(1); this.b[this.n++] = v; return this; }
  u16(v: number, le = false) { this.need(2); const b = this.b, n = this.n; if (le) (b[n] = v, b[n + 1] = v >> 8); else (b[n] = v >> 8, b[n + 1] = v); this.n += 2; return this; }
  u32(v: number, le = false) { this.need(4); const b = this.b, n = this.n; if (le) (b[n] = v, b[n + 1] = v >> 8, b[n + 2] = v >> 16, b[n + 3] = v >>> 24); else (b[n] = v >>> 24, b[n + 1] = v >> 16, b[n + 2] = v >> 8, b[n + 3] = v); this.n += 4; return this; }
  bytes(a: ArrayLike<number>) { this.need(a.length); this.b.set(a, this.n); this.n += a.length; return this; }
  str(s: string) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); return this; }
  done() { return this.b.slice(0, this.n); }
}
export const be16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
export const be32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
export const le16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
export const le32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
export const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
export const concat = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) (out.set(p, o), (o += p.length)); return out; };

// ---- Colour quantization: histogram (5 bits per colour, 3 for alpha) → median cut → k-means polish.

/** A palette of RGBA colours, 4 bytes each, plus how many pixels went to each. */
export type Palette = { colors: Uint8Array; counts: number[] };
const KEY = (r: number, g: number, b: number, a: number) => ((r >> 3) << 13) | ((g >> 3) << 8) | ((b >> 3) << 3) | (a >> 5);

export function quantize(im: Img, n: number): Palette {
  n = Math.max(2, Math.min(256, n | 0));
  const cnt = new Uint32Array(1 << 18), sum = new Float64Array(4 << 18), d = im.d;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] < 8 ? 0 : d[i + 3], k = a ? KEY(d[i], d[i + 1], d[i + 2], a) : 0;
    cnt[k]++; const s = k * 4; sum[s] += a ? d[i] : 0; sum[s + 1] += a ? d[i + 1] : 0; sum[s + 2] += a ? d[i + 2] : 0; sum[s + 3] += a;
  }
  const keys: number[] = [];
  for (let k = 0; k < cnt.length; k++) if (cnt[k]) keys.push(k);
  const col = new Float64Array(keys.length * 4), w = new Float64Array(keys.length);
  keys.forEach((k, j) => { w[j] = cnt[k]; for (let c = 0; c < 4; c++) col[j * 4 + c] = sum[k * 4 + c] / cnt[k]; });
  // Median cut: split the box with the widest weighted range at its weighted median.
  let boxes: number[][] = [keys.map((_, j) => j)];
  while (boxes.length < n) {
    let best = -1, bc = 0, br = 0;
    boxes.forEach((bx, bi) => {
      if (bx.length < 2) return;
      for (let c = 0; c < 4; c++) { let lo = 1e9, hi = -1; for (const j of bx) { const v = col[j * 4 + c]; if (v < lo) lo = v; if (v > hi) hi = v; } let tw = 0; for (const j of bx) tw += w[j]; const r = (hi - lo) * Math.sqrt(tw); if (r > br) (br = r), (best = bi), (bc = c); }
    });
    if (best < 0) break;
    const bx = boxes[best].sort((p, q) => col[p * 4 + bc] - col[q * 4 + bc]);
    let tw = 0, acc = 0, cut = 1; for (const j of bx) tw += w[j];
    for (let t = 0; t < bx.length - 1; t++) { acc += w[bx[t]]; if (acc >= tw / 2) { cut = t + 1; break; } }
    boxes = [...boxes.slice(0, best), bx.slice(0, cut), bx.slice(cut), ...boxes.slice(best + 1)];
  }
  let pal = boxes.map((bx) => { const m = [0, 0, 0, 0]; let tw = 0; for (const j of bx) { tw += w[j]; for (let c = 0; c < 4; c++) m[c] += col[j * 4 + c] * w[j]; } return m.map((v) => v / tw); });
  // A few k-means rounds over the histogram buckets.
  const assign = new Int32Array(keys.length);
  for (let it = 0; it < 4; it++) {
    const acc = pal.map(() => [0, 0, 0, 0, 0]);
    for (let j = 0; j < keys.length; j++) { const p = nearestF(pal, col[j * 4], col[j * 4 + 1], col[j * 4 + 2], col[j * 4 + 3]); assign[j] = p; const a = acc[p]; for (let c = 0; c < 4; c++) a[c] += col[j * 4 + c] * w[j]; a[4] += w[j]; }
    pal = pal.map((p, i) => (acc[i][4] ? acc[i].slice(0, 4).map((v) => v / acc[i][4]) : p));
  }
  const counts = pal.map(() => 0);
  for (let j = 0; j < keys.length; j++) counts[assign[j]] += w[j];
  const order = pal.map((_, i) => i).filter((i) => counts[i] > 0).sort((a, b) => counts[b] - counts[a]);
  const colors = new Uint8Array(order.length * 4);
  order.forEach((p, i) => colors.set(pal[p].map((v) => Math.round(v)), i * 4));
  return { colors, counts: order.map((p) => counts[p]) };
}
const nearestF = (pal: number[][], r: number, g: number, b: number, a: number) => {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < pal.length; i++) { const p = pal[i], dr = p[0] - r, dg = p[1] - g, db = p[2] - b, da = p[3] - a, dd = dr * dr * 2 + dg * dg * 4 + db * db * 3 + da * da * 3; if (dd < bd) (bd = dd), (bi = i); }
  return bi;
};

/** Map every pixel to its nearest palette entry, optionally with Floyd–Steinberg error diffusion. */
export function remap(im: Img, colors: Uint8Array, dither = false): Uint8Array {
  const n = colors.length / 4, out = new Uint8Array(im.w * im.h), cache = new Int16Array(1 << 18).fill(-1), d = im.d;
  const near = (r: number, g: number, b: number, a: number) => {
    const k = KEY(r, g, b, a);
    if (cache[k] >= 0) return cache[k];
    let bi = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const dr = colors[i * 4] - r, dg = colors[i * 4 + 1] - g, db = colors[i * 4 + 2] - b, da = colors[i * 4 + 3] - a, dd = dr * dr * 2 + dg * dg * 4 + db * db * 3 + da * da * 3; if (dd < bd) (bd = dd), (bi = i); }
    return (cache[k] = bi);
  };
  if (!dither) { for (let i = 0, p = 0; p < out.length; i += 4, p++) out[p] = near(d[i], d[i + 1], d[i + 2], d[i + 3] < 8 ? 0 : d[i + 3]); return out; }
  const w = im.w, err = new Float32Array((w + 2) * 2 * 4); // two rows of error, padded by one pixel each side
  for (let y = 0; y < im.h; y++) {
    const cur = (y & 1) * (w + 2) * 4, nxt = ((y + 1) & 1) * (w + 2) * 4;
    err.fill(0, nxt, nxt + (w + 2) * 4);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, e = cur + (x + 1) * 4, v = [0, 0, 0, 0];
      for (let c = 0; c < 4; c++) v[c] = clamp(Math.round(d[i + c] + err[e + c]));
      if (v[3] < 8) v[3] = 0;
      const p = near(v[0], v[1], v[2], v[3]); out[y * w + x] = p;
      for (let c = 0; c < 4; c++) {
        const q = v[c] - colors[p * 4 + c];
        err[e + 4 + c] += (q * 7) / 16; err[nxt + x * 4 + c] += (q * 3) / 16; err[nxt + (x + 1) * 4 + c] += (q * 5) / 16; err[nxt + (x + 2) * 4 + c] += q / 16;
      }
    }
  }
  return out;
}
/** Indices + palette back to an RGBA image. */
export const unmap = (w: number, h: number, idx: Uint8Array, colors: Uint8Array): Img => {
  const im = newImg(w, h);
  for (let p = 0; p < idx.length; p++) im.d.set(colors.subarray(idx[p] * 4, idx[p] * 4 + 4), p * 4);
  return im;
};
