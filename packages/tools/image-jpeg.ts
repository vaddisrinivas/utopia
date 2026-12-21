// JPEG: pixels in and out via jpeg-js. Our own: parsing down to DCT coefficients and writing them back with optimal
// Huffman tables, for the lossless tools (rotate, re-optimise, progressive rewrite, quality estimate).
import { UserError } from "@utopia/util/say";
import { decode as decodeJpegJs, encode as encodeJpegJs } from "jpeg-js";
import { be16, Buf, clamp, type Img } from "./image-core";

import "./buffer-global"; // jpeg-js's encoder returns Buffer.from(...)

export const jpegJs = (img: { width: number; height: number; data: Uint8Array }, q: number) => new Uint8Array(encodeJpegJs(img, q).data);

export const ZZ = (() => { const z: number[] = []; for (let s = 0; s < 15; s++) for (let i = 0; i <= s; i++) { const r = s & 1 ? i : s - i, c = s - r; if (r < 8 && c < 8) z.push(r * 8 + c); } return Int32Array.from(z); })();
export const STD_Q = [
  [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99],
  [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99)],
];
/** IJG quality scaling of the standard tables (natural order). */
export const qTable = (std: number[], quality: number) => { const q = clamp(Math.round(quality), 1, 100), s = q < 50 ? 5000 / q : 200 - q * 2; return Uint16Array.from(std, (v) => clamp(Math.floor((v * s + 50) / 100), 1, 255)); };

export type Comp = { id: number; h: number; v: number; tq: number; bw: number; bh: number; coef: Int16Array; pred: number };
export type Segment = { marker: number; data: Uint8Array };
export type Jpeg = { w: number; h: number; comps: Comp[]; q: Uint16Array[]; progressive: boolean; adobe: number; segments: Segment[]; restart: number };
const geometry = (j: Pick<Jpeg, "w" | "h" | "comps">) => {
  const mh = Math.max(...j.comps.map((c) => c.h)), mv = Math.max(...j.comps.map((c) => c.v));
  return { mh, mv, mx: Math.ceil(j.w / (8 * mh)), my: Math.ceil(j.h / (8 * mv)) };
};
/** Blocks a single-component scan visits (only those covering real pixels, not MCU padding). */
const ownBlocks = (j: Jpeg, c: Comp) => { const { mh, mv } = geometry(j); return [Math.ceil(Math.ceil((j.w * c.h) / mh) / 8), Math.ceil(Math.ceil((j.h * c.v) / mv) / 8)]; };

type Huff = Int32Array; // 65536 entries: (length << 8) | symbol, indexed by the next 16 bits
function buildHuff(counts: ArrayLike<number>, syms: ArrayLike<number>): Huff {
  const t = new Int32Array(65536);
  let code = 0, k = 0;
  for (let len = 1; len <= 16; len++, code <<= 1)
    for (let i = 0; i < counts[len - 1]; i++, code++) { const lo = code << (16 - len), n = 1 << (16 - len); t.fill((len << 8) | syms[k++], lo, lo + n); }
  return t;
}

/** Parse a JPEG down to its quantized DCT coefficients. */
export function parseJpeg(b: Uint8Array): Jpeg {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new UserError("Not a JPEG");
  const q: Uint16Array[] = [], dc: Huff[] = [], ac: Huff[] = [], segments: Segment[] = [];
  let j: Jpeg | undefined, adobe = -1, restart = 0, o = 2, progressive = false;
  while (o < b.length) {
    if (b[o] !== 0xff) { o++; continue; }
    const m = b[o + 1];
    if (m === 0xff || m === 0x00 || (m >= 0xd0 && m <= 0xd7)) { o++; continue; }
    if (m === 0xd9) break;
    const len = be16(b, o + 2), s = o + 4, e = o + 2 + len;
    if ((m >= 0xe0 && m <= 0xef) || m === 0xfe) { segments.push({ marker: m, data: b.subarray(s, e) }); if (m === 0xee && b[s] === 65 && b[s + 1] === 100) adobe = b[s + 11]; }
    else if (m === 0xdb) for (let p = s; p < e; ) { const pq = b[p] >> 4, tq = b[p] & 15, t = new Uint16Array(64); p++; for (let i = 0; i < 64; i++) (t[ZZ[i]] = pq ? be16(b, p + i * 2) : b[p + i]); p += pq ? 128 : 64; q[tq] = t; }
    else if (m === 0xc4) for (let p = s; p < e; ) { const tc = b[p] >> 4, th = b[p] & 15, counts = b.subarray(p + 1, p + 17), n = counts.reduce((a, v) => a + v, 0); (tc ? ac : dc)[th] = buildHuff(counts, b.subarray(p + 17, p + 17 + n)); p += 17 + n; }
    else if (m === 0xdd) restart = be16(b, s);
    else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      progressive = m === 0xc2;
      const h = be16(b, s + 1), w = be16(b, s + 3), comps: Comp[] = [];
      for (let i = 0; i < b[s + 5]; i++) { const p = s + 6 + i * 3; comps.push({ id: b[p], h: b[p + 1] >> 4, v: b[p + 1] & 15, tq: b[p + 2], bw: 0, bh: 0, coef: new Int16Array(0), pred: 0 }); }
      if (!w || !h) throw new UserError("JPEG without dimensions");
      j = { w, h, comps, q, progressive, adobe, segments, restart };
      const g = geometry(j);
      for (const c of comps) { c.bw = g.mx * c.h; c.bh = g.my * c.v; c.coef = new Int16Array(c.bw * c.bh * 64); }
    } else if (m >= 0xc3 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) throw new UserError("Lossless/arithmetic-coded JPEG is not supported");
    else if (m === 0xda) {
      if (!j) throw new UserError("JPEG scan before frame header");
      j.restart = restart;
      const ns = b[s], sc = Array.from({ length: ns }, (_, i) => ({ c: j!.comps.find((c) => c.id === b[s + 1 + i * 2])!, td: b[s + 2 + i * 2] >> 4, ta: b[s + 2 + i * 2] & 15 }));
      const p = s + 1 + ns * 2, ss = b[p], se = b[p + 1], ah = b[p + 2] >> 4, al = b[p + 2] & 15;
      o = decodeScan(b, e, j, sc.map((x) => ({ c: x.c, dc: dc[x.td], ac: ac[x.ta] })), ss, se, ah, al, restart);
      continue;
    }
    o = e;
  }
  if (!j) throw new UserError("JPEG has no image");
  j.adobe = adobe;
  return j;
}

function decodeScan(b: Uint8Array, pos: number, j: Jpeg, sc: { c: Comp; dc: Huff; ac: Huff }[], ss: number, se: number, ah: number, al: number, restart: number): number {
  let acc = 0, nb = 0, eobrun = 0;
  const fill = () => {
    while (nb <= 24) {
      let v = 0;
      if (pos < b.length) { v = b[pos]; if (v === 0xff) { if (b[pos + 1] === 0) pos += 2; else v = 0; } else pos++; }
      acc = (acc << 8) | v; nb += 8;
    }
  };
  const bits = (n: number) => { if (nb < n) fill(); nb -= n; return (acc >>> nb) & ((1 << n) - 1); };
  const bit = () => bits(1);
  const huff = (t: Huff) => { if (nb < 16) fill(); const e = t[(acc >>> (nb - 16)) & 0xffff]; if (!e) throw new UserError("Corrupt JPEG data"); nb -= e >> 8; return e & 255; };
  const ext = (s: number) => { if (!s) return 0; const v = bits(s); return v < 1 << (s - 1) ? v - (1 << s) + 1 : v; };
  const prog = j.progressive;
  const block = (s: (typeof sc)[0], off: number) => {
    const c = s.c.coef;
    if (!prog) {
      s.c.pred += ext(huff(s.dc)); c[off] = s.c.pred;
      for (let k = 1; k < 64; ) { const rs = huff(s.ac), r = rs >> 4, z = rs & 15; if (!z) { if (r < 15) break; k += 16; continue; } k += r; if (k > 63) break; c[off + ZZ[k]] = ext(z); k++; }
    } else if (ss === 0) {
      if (!ah) { s.c.pred += ext(huff(s.dc)); c[off] = s.c.pred * (1 << al); } else if (bit()) c[off] |= 1 << al;
    } else if (!ah) {
      if (eobrun > 0) { eobrun--; return; }
      for (let k = ss; k <= se; ) { const rs = huff(s.ac), r = rs >> 4, z = rs & 15; if (!z) { if (r < 15) { eobrun = (1 << r) - 1 + (r ? bits(r) : 0); break; } k += 16; continue; } k += r; if (k > 63) break; c[off + ZZ[k]] = ext(z) * (1 << al); k++; }
    } else {
      const p1 = 1 << al, m1 = -1 << al;
      const refine = (z: number) => { if (bit() && (c[off + z] & p1) === 0) c[off + z] += c[off + z] >= 0 ? p1 : m1; };
      let k = ss;
      if (eobrun <= 0) {
        for (; k <= se; k++) {
          const rs = huff(s.ac);
          let r = rs >> 4, v = rs & 15;
          if (v) v = bit() ? p1 : m1;
          else if (r !== 15) { eobrun = (1 << r) + (r ? bits(r) : 0); break; }
          do { const z = ZZ[k]; if (c[off + z]) refine(z); else if (--r < 0) break; k++; } while (k <= se);
          if (v && k <= 63) c[off + ZZ[k]] = v;
        }
      }
      if (eobrun > 0) { for (; k <= se; k++) if (c[off + ZZ[k]]) refine(ZZ[k]); eobrun--; }
    }
  };
  const { mx, my } = geometry(j);
  const single = sc.length === 1, [sbw, sbh] = single ? ownBlocks(j, sc[0].c) : [mx, my], total = sbw * sbh;
  for (const s of sc) s.c.pred = 0;
  for (let n = 0; n < total; n++) {
    if (restart && n && n % restart === 0) {
      nb = 0; acc = 0; eobrun = 0;
      for (const s of sc) s.c.pred = 0;
      while (pos < b.length && !(b[pos] === 0xff && b[pos + 1] >= 0xd0 && b[pos + 1] <= 0xd7)) pos++;
      pos += 2;
    }
    const x = n % sbw, y = (n / sbw) | 0;
    if (single) block(sc[0], (y * sc[0].c.bw + x) * 64);
    else for (const s of sc) for (let v = 0; v < s.c.v; v++) for (let h = 0; h < s.c.h; h++) block(s, ((y * s.c.v + v) * s.c.bw + x * s.c.h + h) * 64);
  }
  while (pos < b.length - 1 && !(b[pos] === 0xff && b[pos + 1] !== 0 && !(b[pos + 1] >= 0xd0 && b[pos + 1] <= 0xd7))) pos++;
  return pos;
}

/** Pixels via jpeg-js (baseline, progressive, Adobe RGB/CMYK). */
export const decodeJpeg = (b: Uint8Array): Img => { const r = decodeJpegJs(b, { useTArray: true, formatAsRGBA: true }); return { w: r.width, h: r.height, d: new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.data.length) }; };
/** Coefficients → RGBA pixels (written back out losslessly, then decoded). */
export const renderJpeg = (j: Jpeg): Img => decodeJpeg(writeJpeg(j, { segments: j.segments.filter((s) => s.marker === 0xee) }));

/** RGBA → JPEG via jpeg-js (alpha flattened onto white); extra marker segments go after its APP0, progressive is a lossless rewrite. */
export function encodeJpeg(im: Img, quality = 85, o: { progressive?: boolean; segments?: Segment[] } = {}): Uint8Array {
  const d = Uint8Array.from(im.d, (v, i) => ((i & 3) === 3 ? 255 : (v * im.d[i | 3] + 255 * (255 - im.d[i | 3])) / 255));
  let b = jpegJs({ width: im.w, height: im.h, data: d }, Math.min(100, Math.max(1, Math.round(quality))));
  if (o.segments?.length) { const at = 4 + be16(b, 4), seg = new Buf(); for (const x of o.segments) seg.u16(0xff00 | x.marker).u16(x.data.length + 2).bytes(x.data); b = new Uint8Array([...b.subarray(0, at), ...seg.done(), ...b.subarray(at)]); }
  return o.progressive ? writeJpeg(parseJpeg(b), { progressive: true, segments: parseJpeg(b).segments.filter((x) => x.marker !== 0xe0) }) : b;
}
/** RGBA → quantized coefficients (for coefficient-level tools). */
export const toJpeg = (im: Img, quality = 85, _subsample = true): Jpeg => parseJpeg(encodeJpeg(im, quality));

// ---- Writing: every scan is run twice, first to count symbols (for optimal Huffman tables), then to emit.

/** Optimal length-limited (16-bit) Huffman code from symbol counts, as in JPEG Annex K.2. */
function huffTable(freq: Uint32Array): { counts: number[]; syms: number[]; code: Int32Array; len: Int8Array } {
  const f = Array.from(freq).concat([1]), size = new Array(257).fill(0), others = new Array(257).fill(-1);
  if (!freq.some(Boolean)) f[0] = 1;
  for (;;) {
    let c1 = -1, c2 = -1;
    for (let i = 0; i < 257; i++) if (f[i] && (c1 < 0 || f[i] <= f[c1])) c1 = i;
    for (let i = 0; i < 257; i++) if (f[i] && i !== c1 && (c2 < 0 || f[i] <= f[c2])) c2 = i;
    if (c2 < 0) break;
    f[c1] += f[c2]; f[c2] = 0;
    for (size[c1]++; others[c1] >= 0; ) (c1 = others[c1]), size[c1]++;
    others[c1] = c2;
    for (size[c2]++; others[c2] >= 0; ) (c2 = others[c2]), size[c2]++;
  }
  const bits = new Array(33).fill(0);
  for (let i = 0; i < 257; i++) if (size[i]) bits[size[i]]++;
  for (let i = 32; i > 16; i--)
    while (bits[i] > 0) { let k = i - 2; while (!bits[k]) k--; bits[i] -= 2; bits[i - 1]++; bits[k + 1] += 2; bits[k]--; }
  let top = 16; while (!bits[top]) top--;
  bits[top]--; // drop the reserved all-ones code
  const syms: number[] = [];
  for (let l = 1; l <= 32; l++) for (let s = 0; s < 256; s++) if (size[s] === l) syms.push(s);
  const code = new Int32Array(256), len = new Int8Array(256);
  let c = 0, k = 0;
  for (let l = 1; l <= 16; l++, c <<= 1) for (let i = 0; i < bits[l]; i++) (code[syms[k]] = c++), (len[syms[k++]] = l);
  return { counts: bits.slice(1, 17), syms, code, len };
}

type Scan = { comps: number[]; ss: number; se: number };
const cat = (v: number) => { let a = v < 0 ? -v : v, n = 0; while (a) (a >>= 1), n++; return n; };

export function writeJpeg(j: Jpeg, o: { progressive?: boolean; segments?: Segment[] } = {}): Uint8Array {
  const out = new Buf().u16(0xffd8);
  const seg = (m: number, data: ArrayLike<number>) => out.u16(0xff00 | m).u16(data.length + 2).bytes(data);
  seg(0xe0, [74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  for (const s of o.segments ?? []) seg(s.marker, s.data);
  j.q.forEach((t, i) => { if (t) { const qb = t.some((v) => v > 255); seg(0xdb, [(qb ? 16 : 0) | i, ...Array.from(ZZ, (z) => t[z]).flatMap((v) => (qb ? [v >> 8, v & 255] : [v]))]); } });
  const prog = !!o.progressive, n = j.comps.length;
  seg(prog ? 0xc2 : 0xc0, [8, j.h >> 8, j.h & 255, j.w >> 8, j.w & 255, n, ...j.comps.flatMap((c) => [c.id, (c.h << 4) | c.v, c.tq])]);
  const all = j.comps.map((_, i) => i);
  const scans: Scan[] = !prog ? [{ comps: all, ss: 0, se: 63 }] : [{ comps: all, ss: 0, se: 0 }, ...all.flatMap((i): Scan[] => (i ? [{ comps: [i], ss: 1, se: 63 }] : [{ comps: [0], ss: 1, se: 5 }, { comps: [0], ss: 6, se: 63 }]))];
  const { mx, my } = geometry(j);
  for (const sc of scans) {
    const comps = sc.comps.map((i) => j.comps[i]), tid = (c: Comp) => (c === j.comps[0] ? 0 : 1);
    const fdc = [new Uint32Array(256), new Uint32Array(256)], fac = [new Uint32Array(256), new Uint32Array(256)];
    const run = (sym: (t: number, ac: boolean, s: number) => void, put: (v: number, n: number) => void) => {
      let eob = 0, eobT = 0;
      const flush = () => { if (!eob) return; const r = cat(eob) - 1; sym(eobT, true, r << 4); if (r) put(eob - (1 << r), r); eob = 0; };
      const enc = (c: Comp, off: number) => {
        const k0 = c.coef, t = tid(c);
        if (sc.ss === 0) { const diff = k0[off] - c.pred; c.pred = k0[off]; const s = cat(diff); sym(t, false, s); if (s) put(diff < 0 ? diff - 1 : diff, s); if (sc.se === 0) return; }
        let r = 0;
        for (let k = Math.max(1, sc.ss); k <= sc.se; k++) {
          const v = k0[off + ZZ[k]];
          if (!v) { r++; continue; }
          flush();
          for (; r > 15; r -= 16) sym(t, true, 0xf0);
          const s = cat(v); sym(t, true, (r << 4) | s); put(v < 0 ? v - 1 : v, s); r = 0;
        }
        if (r) { if (!prog) sym(t, true, 0); else { eobT = t; if (++eob === 0x7fff) flush(); } }
      };
      for (const c of comps) c.pred = 0;
      if (comps.length === 1) { const c = comps[0], [bw, bh] = ownBlocks(j, c); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) enc(c, (y * c.bw + x) * 64); }
      else for (let y = 0; y < my; y++) for (let x = 0; x < mx; x++) for (const c of comps) for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) enc(c, ((y * c.v + v) * c.bw + x * c.h + h) * 64);
      flush();
    };
    run((t, ac, s) => (ac ? fac : fdc)[t][s]++, () => {});
    const used = [...new Set(comps.map(tid))], tdc: ReturnType<typeof huffTable>[] = [], tac: typeof tdc = [];
    for (const t of used) for (const ac of [false, true]) {
      if ((ac && sc.se === 0) || (!ac && sc.ss > 0)) continue;
      const ht = huffTable((ac ? fac : fdc)[t]);
      (ac ? tac : tdc)[t] = ht;
      seg(0xc4, [(ac ? 16 : 0) | t, ...ht.counts, ...ht.syms]);
    }
    seg(0xda, [comps.length, ...comps.flatMap((c) => [c.id, (tid(c) << 4) | tid(c)]), sc.ss, sc.se, 0]);
    let acc = 0, nb = 0;
    const put = (v: number, n: number) => {
      acc = (acc << n) | (v & ((1 << n) - 1)); nb += n;
      while (nb >= 8) { const byte = (acc >> (nb - 8)) & 255; out.u8(byte); if (byte === 255) out.u8(0); nb -= 8; }
      acc &= (1 << nb) - 1;
    };
    run((t, ac, s) => { const ht = (ac ? tac : tdc)[t]; put(ht.code[s], ht.len[s]); }, put);
    if (nb) put(0x7f, 8 - nb);
  }
  return out.u16(0xffd9).done();
}

/** Estimated IJG quality (1–100) from the luminance quantization table. */
export function jpegQuality(j: Jpeg): number {
  const t = j.q[j.comps[0].tq];
  let best = 75, bd = Infinity;
  for (let q = 1; q <= 100; q++) { const r = qTable(STD_Q[0], q); let e = 0; for (let i = 0; i < 64; i++) e += Math.abs(r[i] - t[i]); if (e < bd) (bd = e), (best = q); }
  return best;
}

/** Lossless 90/180/270° rotation in the DCT domain. Edge blocks that would move to the top/left are trimmed (like jpegtran -trim). */
export function rotateJpeg(j: Jpeg, angle: 90 | 180 | 270): Jpeg {
  const { mh, mv } = geometry(j), uw = 8 * mh, uh = 8 * mv;
  const w = angle === 90 ? j.w : Math.floor(j.w / uw) * uw, h = angle === 270 ? j.h : Math.floor(j.h / uh) * uh;
  if (!w || !h) throw new UserError("Image too small to rotate losslessly");
  const turn = angle !== 180;
  const comps = j.comps.map((c) => ({ ...c, h: turn ? c.v : c.h, v: turn ? c.h : c.v }));
  const nj: Jpeg = { ...j, w: turn ? h : w, h: turn ? w : h, comps, q: turn ? j.q.map((t) => t && Uint16Array.from(t, (_, i) => t[(i & 7) * 8 + (i >> 3)])) : j.q };
  const g = geometry(nj);
  comps.forEach((c, k) => {
    const src = j.comps[k], cw = ((w * src.h) / mh) >> 3, ch = ((h * src.v) / mv) >> 3; // whole source blocks kept
    c.bw = g.mx * c.h; c.bh = g.my * c.v; c.coef = new Int16Array(c.bw * c.bh * 64);
    for (let by = 0; by < c.bh; by++)
      for (let bx = 0; bx < c.bw; bx++) {
        const [sx, sy] = angle === 90 ? [by, ch - 1 - bx] : angle === 270 ? [cw - 1 - by, bx] : [cw - 1 - bx, ch - 1 - by];
        const sxc = Math.min(sx, src.bw - 1), syc = Math.min(sy, src.bh - 1);
        if (sxc < 0 || syc < 0) continue;
        const so = (syc * src.bw + sxc) * 64, o = (by * c.bw + bx) * 64;
        for (let r = 0; r < 8; r++)
          for (let cc = 0; cc < 8; cc++) {
            const v = turn ? src.coef[so + cc * 8 + r] : src.coef[so + r * 8 + cc], neg = angle === 90 ? cc & 1 : angle === 270 ? r & 1 : (r + cc) & 1;
            c.coef[o + r * 8 + cc] = neg ? -v : v;
          }
      }
  });
  return nj;
}

/** Marker segments before the first scan, for metadata and stripping without decoding. */
export function jpegSegments(b: Uint8Array): { segments: (Segment & { at: number; end: number })[]; sos: number } {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new UserError("Not a JPEG");
  const segments: (Segment & { at: number; end: number })[] = [];
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) throw new UserError("Corrupt JPEG markers");
    const m = b[o + 1];
    if (m === 0xff) { o++; continue; }
    if (m === 0xda || m === 0xd9) return { segments, sos: o };
    const end = o + 2 + be16(b, o + 2);
    segments.push({ marker: m, data: b.subarray(o + 4, end), at: o, end });
    o = end;
  }
  return { segments, sos: o };
}
