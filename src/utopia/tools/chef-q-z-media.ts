import { unzlibSync, zlibSync } from "fflate";
import { sha256 } from "@noble/hashes/sha2.js";
import { b64, file, hex, isBytes, utf8, type Bytes, type Field, type Inputs, type Tool } from "./kit";
import { bytesOf, concat, DELIMS, delimIn, latin1, T } from "./chef-q-z";

// Images (a small PNG/BMP codec), SVG charts, placeholders, viewport units and Wi-Fi QR codes.

export type Img = { width: number; height: number; rgba: Uint8Array };

// ---- PNG / BMP ----
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const be = (n: number) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);
const PNG_SIG = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
export function encodePng({ width, height, rgba }: Img): Uint8Array {
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const chunk = (type: string, data: Uint8Array) => { const td = concat(utf8(type), data); return concat(be(data.length), td, be(crc32(td))); };
  return concat(PNG_SIG, chunk("IHDR", concat(be(width), be(height), Uint8Array.of(8, 6, 0, 0, 0))), chunk("IDAT", zlibSync(raw)), chunk("IEND", new Uint8Array()));
}
function decodePng(b: Uint8Array): Img {
  const d = new DataView(b.buffer, b.byteOffset, b.length), idat: Uint8Array[] = [];
  let width = 0, height = 0, depth = 8, type = 6, interlace = 0, pal: Uint8Array | null = null, trns: Uint8Array | null = null;
  for (let p = 8; p + 8 <= b.length; ) {
    const len = d.getUint32(p), t = String.fromCharCode(...b.subarray(p + 4, p + 8)), body = b.subarray(p + 8, p + 8 + len);
    if (t === "IHDR") [width, height, depth, type, interlace] = [d.getUint32(p + 8), d.getUint32(p + 12), body[8], body[9], body[12]];
    else if (t === "PLTE") pal = body;
    else if (t === "tRNS") trns = body;
    else if (t === "IDAT") idat.push(body);
    else if (t === "IEND") break;
    p += 12 + len;
  }
  if (!width || !height) throw new Error("PNG has no image header");
  const ch = [1, 0, 3, 1, 2, 0, 4][type], bits = ch * depth, bpp = Math.max(1, bits >> 3), raw = unzlibSync(concat(...idat)), rgba = new Uint8Array(width * height * 4);
  const max = (1 << depth) - 1, sample = (row: Uint8Array, i: number) => (depth === 16 ? row[i * 2] : depth === 8 ? row[i] : ((row[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & max));
  const scale = (v: number) => (depth >= 8 ? v : Math.round((v * 255) / max)), full = (row: Uint8Array, i: number) => (depth === 16 ? (row[i * 2] << 8) | row[i * 2 + 1] : ((row[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & max));
  const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  let at = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const pw = Math.ceil((width - x0) / dx), ph = Math.ceil((height - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * bits) / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[at], row = raw.slice(at + 1, at + 1 + stride);
      at += stride + 1;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? row[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        const pred = f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? (() => { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? up : c; })() : 0;
        row[i] = (row[i] + pred) & 255;
      }
      prev = row;
      for (let x = 0; x < pw; x++) {
        const o = ((y0 + y * dy) * width + x0 + x * dx) * 4;
        if (type === 3) { const k = sample(row, x); rgba.set(pal ? pal.subarray(k * 3, k * 3 + 3) : [0, 0, 0], o); rgba[o + 3] = trns && k < trns.length ? trns[k] : 255; continue; }
        const v = Array.from({ length: ch }, (_, c) => scale(sample(row, x * ch + c)));
        const rgb = ch < 3 ? [v[0], v[0], v[0]] : v.slice(0, 3);
        let alpha = ch === 2 || ch === 4 ? v[ch - 1] : 255;
        if (trns && (type === 0 || type === 2)) { const key = Array.from({ length: ch }, (_, c) => (trns![c * 2] << 8) | trns![c * 2 + 1]); if (key.every((k, c) => k === full(row, x * ch + c))) alpha = 0; }
        rgba.set([...rgb, alpha], o);
      }
    }
  }
  return { width, height, rgba };
}
function decodeBmp(b: Uint8Array): Img {
  const d = new DataView(b.buffer, b.byteOffset, b.length), off = d.getUint32(10, true), width = d.getInt32(18, true), h = d.getInt32(22, true), bpp = d.getUint16(28, true), comp = d.getUint32(30, true);
  if ((bpp !== 24 && bpp !== 32) || (comp !== 0 && comp !== 3)) throw new Error("only 24- and 32-bit uncompressed BMP is supported");
  const height = Math.abs(h), stride = Math.ceil((width * bpp) / 32) * 4, rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const s = off + (h > 0 ? height - 1 - y : y) * stride + x * (bpp / 8), o = (y * width + x) * 4;
      rgba.set([b[s + 2], b[s + 1], b[s], bpp === 32 && comp === 0 ? 255 : bpp === 32 ? b[s + 3] : 255], o);
    }
  return { width, height, rgba };
}
export function decodeImage(f: Bytes): Img {
  const b = f.data;
  if (PNG_SIG.every((x, i) => b[i] === x)) return decodePng(b);
  if (b[0] === 0x42 && b[1] === 0x4d) return decodeBmp(b);
  throw new Error(b[0] === 0xff && b[1] === 0xd8 ? "JPEG isn't supported here: save the image as PNG first" : "choose a PNG or BMP image");
}
const imgIn: Field = { name: "image", kind: "file", accept: "image/png,image/bmp" };
/** Seeded PRNG (xorshift32 over an FNV-1a hash of the seed) so a seed gives repeatable colours. */
const prng = (seed: string) => { let s = [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5) || 1; return () => ((s ^= s << 13), (s ^= s >>> 17), (s ^= s << 5), (s >>>= 0)); };

const IMAGE_TYPES: [string, string, (b: Uint8Array) => boolean][] = [
  ["png", "image/png", (b) => PNG_SIG.every((x, i) => b[i] === x)], ["jpg", "image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff], ["gif", "image/gif", (b) => String.fromCharCode(...b.subarray(0, 4)) === "GIF8"],
  ["bmp", "image/bmp", (b) => b[0] === 0x42 && b[1] === 0x4d], ["webp", "image/webp", (b) => String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP"],
  ["ico", "image/x-icon", (b) => b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0], ["tif", "image/tiff", (b) => (b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42)],
  ["svg", "image/svg+xml", (b) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 1024)))],
  ["avif", "image/avif", (b) => String.fromCharCode(...b.subarray(4, 12)) === "ftypavif"], ["heic", "image/heic", (b) => /^ftyphei[cx]$/.test(String.fromCharCode(...b.subarray(4, 12)))],
];

// ---- SVG charts ----
const nice = (lo: number, hi: number) => {
  if (lo === hi) (lo -= 1), (hi += 1);
  const raw = (hi - lo) / 5, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  return { a, b, ticks: Array.from({ length: Math.round((b - a) / step) + 1 }, (_, k) => +(a + k * step).toPrecision(12)) };
};
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PALETTE = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7", "#9c755f", "#bab0ac"];
const W = 600, H = 400, ML = 60, MR = 20, MT = 20, MB = 50;
function chart(points: { x: number; y: number; s: string; c?: string }[], lines: boolean, xl: string, yl: string, radius: number, colour: string) {
  const X = nice(Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x))), Y = nice(Math.min(...points.map((p) => p.y)), Math.max(...points.map((p) => p.y)));
  const sx = (x: number) => +(ML + ((x - X.a) / (X.b - X.a)) * (W - ML - MR)).toFixed(2), sy = (y: number) => +(H - MB - ((y - Y.a) / (Y.b - Y.a)) * (H - MT - MB)).toFixed(2);
  const series = [...new Set(points.map((p) => p.s))], col = (s: string) => (series.length > 1 ? PALETTE[series.indexOf(s) % PALETTE.length] : colour);
  const o: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="sans-serif" font-size="11"><rect width="${W}" height="${H}" fill="#fff"/>`];
  for (const t of X.ticks) o.push(`<line x1="${sx(t)}" y1="${MT}" x2="${sx(t)}" y2="${H - MB}" stroke="#eee"/><text x="${sx(t)}" y="${H - MB + 15}" text-anchor="middle" fill="#555">${t}</text>`);
  for (const t of Y.ticks) o.push(`<line x1="${ML}" y1="${sy(t)}" x2="${W - MR}" y2="${sy(t)}" stroke="#eee"/><text x="${ML - 6}" y="${sy(t) + 4}" text-anchor="end" fill="#555">${t}</text>`);
  o.push(`<line x1="${ML}" y1="${H - MB}" x2="${W - MR}" y2="${H - MB}" stroke="#333"/><line x1="${ML}" y1="${MT}" x2="${ML}" y2="${H - MB}" stroke="#333"/>`);
  if (xl) o.push(`<text x="${(ML + W - MR) / 2}" y="${H - 12}" text-anchor="middle" fill="#222">${xmlEsc(xl)}</text>`);
  if (yl) o.push(`<text transform="translate(16 ${(MT + H - MB) / 2}) rotate(-90)" text-anchor="middle" fill="#222">${xmlEsc(yl)}</text>`);
  for (const s of series) {
    const ps = points.filter((p) => p.s === s);
    if (lines) o.push(`<polyline fill="none" stroke="${col(s)}" stroke-width="2" points="${ps.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")}"/>`);
    for (const p of ps) o.push(`<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="${radius}" fill="${xmlEsc(p.c ?? col(s))}"/>`);
  }
  if (series.length > 1) series.forEach((s, k) => o.push(`<rect x="${W - MR - 110}" y="${MT + 4 + k * 16}" width="10" height="10" fill="${col(s)}"/><text x="${W - MR - 95}" y="${MT + 13 + k * 16}" fill="#222">${xmlEsc(s)}</text>`));
  return file("chart.svg", o.join("") + "</svg>", "image/svg+xml");
}
const rows = (i: Inputs) => {
  const fd = DELIMS[i.fieldDelimiter] ?? ",", rs = String(i.data ?? "").split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(fd === " " ? /\s+/ : fd).map((c) => c.trim()));
  return i.headings ? { head: rs[0] ?? [], body: rs.slice(1) } : { head: [] as string[], body: rs };
};
const chartIn = (extra: Field[]): Field[] => [{ name: "data", kind: "long" }, delimIn("Comma", "fieldDelimiter"), { name: "headings", kind: "bool", label: "First row is headings" }, { name: "xLabel", value: "" }, { name: "yLabel", value: "" }, ...extra];
const svgHas = (...parts: string[]) => (o: unknown) => isBytes(o) && o.mime === "image/svg+xml" && parts.every((p) => new TextDecoder().decode(o.data).includes(p));

// ---- QR codes (byte mode, versions 1–40) ----
const ECC_PER_BLOCK = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const NUM_BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];
const ECL = ["L", "M", "Q", "H"], ECL_FORMAT = [1, 0, 3, 2];
const rawModules = (v: number) => { let r = (16 * v + 128) * v + 64; if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; } return r; };
export const dataCodewords = (v: number, e: number) => Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[e][v - 1] * NUM_BLOCKS[e][v - 1];
const gf = (a: number, b: number) => { let r = 0; for (let i = 7; i >= 0; i--) { r = (r << 1) ^ ((r >>> 7) * 0x11d); r ^= ((b >>> i) & 1) * a; } return r & 255; };
function rsEcc(data: number[], degree: number) {
  const div = new Array<number>(degree).fill(0);
  div[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = gf(root, 2)) for (let j = 0; j < degree; j++) { div[j] = gf(div[j], root); if (j + 1 < degree) div[j] ^= div[j + 1]; }
  const res = new Array<number>(degree).fill(0);
  for (const b of data) { const f = b ^ res.shift()!; res.push(0); div.forEach((d, k) => (res[k] ^= gf(d, f))); }
  return res;
}
export function qrMatrix(text: Uint8Array, e: number): boolean[][] {
  let v = 1;
  while (v <= 40 && 4 + (v < 10 ? 8 : 16) + 8 * text.length > dataCodewords(v, e) * 8) v++;
  if (v > 40) throw new Error("too much data for a QR code");
  const cap = dataCodewords(v, e), bits: number[] = [], put = (x: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); };
  put(4, 4);
  put(text.length, v < 10 ? 8 : 16);
  text.forEach((b) => put(b, 8));
  put(0, Math.min(4, cap * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < cap * 8; p ^= 0xec ^ 0x11) put(p, 8);
  const cw = Array.from({ length: cap }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, x) => (a << 1) | x, 0));
  // Split into blocks, add Reed–Solomon codewords, interleave.
  const nb = NUM_BLOCKS[e][v - 1], ecLen = ECC_PER_BLOCK[e][v - 1], raw = Math.floor(rawModules(v) / 8), short = nb - (raw % nb), shortLen = Math.floor(raw / nb), blocks: number[][] = [];
  for (let i = 0, k = 0; i < nb; i++) { const dat = cw.slice(k, (k += shortLen - ecLen + (i < short ? 0 : 1))), ecc = rsEcc(dat, ecLen); if (i < short) dat.push(-1); blocks.push([...dat, ...ecc]); }
  const all: number[] = [];
  for (let i = 0; i < blocks[0].length; i++) for (const b of blocks) if (b[i] !== -1) all.push(b[i]);
  // Function patterns.
  const n = v * 4 + 17, M = Array.from({ length: n }, () => new Array<boolean>(n).fill(false)), F = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const set = (x: number, y: number, dark: boolean) => { M[y][x] = dark; F[y][x] = true; };
  for (let i = 0; i < n; i++) (set(6, i, i % 2 === 0), set(i, 6, i % 2 === 0));
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, dist = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, dist !== 2 && dist !== 4); }
  if (v > 1) {
    const na = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (na * 2 - 2)) * 2, pos = [6];
    for (let p = n - 7; pos.length < na; p -= step) pos.splice(1, 0, p);
    pos.forEach((x, i) => pos.forEach((y, j) => { if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  }
  const format = (mask: number) => {
    const data = (ECL_FORMAT[e] << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const fb = ((data << 10) | rem) ^ 0x5412, bit = (i: number) => ((fb >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const vb = (v << 12) | rem;
    for (let i = 0; i < 18; i++) { const bit = ((vb >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, bit); set(b, a, bit); }
  }
  // Data in the zigzag.
  let bi = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert;
        if (!F[y][x] && bi < all.length * 8) (M[y][x] = ((all[bi >>> 3] >>> (7 - (bi & 7))) & 1) === 1), bi++;
      }
  }
  // Try each mask, keep the one with the lowest penalty.
  const masks: ((x: number, y: number) => boolean)[] = [(x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const apply = (m: number) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!F[y][x] && masks[m](x, y)) M[y][x] = !M[y][x]; };
  const penalty = () => {
    let p = 0, dark = 0;
    const lineScore = (get: (i: number) => boolean) => {
      let s = 0, run = 1;
      for (let i = 1; i <= n; i++) if (i < n && get(i) === get(i - 1)) run++; else { if (run >= 5) s += run - 2; run = 1; }
      const str = "0000" + Array.from({ length: n }, (_, i) => (get(i) ? "1" : "0")).join("") + "0000";
      for (const pat of ["10111010000", "00001011101"]) for (let k = str.indexOf(pat); k >= 0; k = str.indexOf(pat, k + 1)) s += 40;
      return s;
    };
    for (let y = 0; y < n; y++) (p += lineScore((x) => M[y][x])), (p += lineScore((x) => M[x][y]));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (M[y][x]) dark++; if (x < n - 1 && y < n - 1 && M[y][x] === M[y][x + 1] && M[y][x] === M[y + 1][x] && M[y][x] === M[y + 1][x + 1]) p += 3; }
    return p + (Math.ceil(Math.abs(dark * 20 - n * n * 10) / (n * n)) - 1) * 10;
  };
  let best = 0, bestP = Infinity;
  for (let m = 0; m < 8; m++) { apply(m); format(m); const s = penalty(); if (s < bestP) (best = m), (bestP = s); apply(m); }
  apply(best);
  format(best);
  return M;
}
export function qrSvg(M: boolean[][], border = 4) {
  const n = M.length + border * 2, d = M.flatMap((row, y) => row.map((on, x) => (on ? `M${x + border},${y + border}h1v1h-1z` : ""))).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
export function qrPng(M: boolean[][], scale = 8, border = 4) {
  const n = (M.length + border * 2) * scale, rgba = new Uint8Array(n * n * 4).fill(255);
  M.forEach((row, y) => row.forEach((on, x) => { if (!on) return; for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) { const o = (((y + border) * scale + dy) * n + (x + border) * scale + dx) * 4; rgba[o] = rgba[o + 1] = rgba[o + 2] = 0; } }));
  return encodePng({ width: n, height: n, rgba });
}
const wifiEsc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
export const wifiPayload = (i: Inputs) => {
  const t = i.encryption === "None" ? "nopass" : i.encryption === "WEP" ? "WEP" : "WPA";
  return `WIFI:T:${t};S:${wifiEsc(String(i.ssid ?? ""))};${t === "nopass" ? "" : `P:${wifiEsc(String(i.password ?? ""))};`}${i.hidden ? "H:true;" : ""};`;
};

// WIFI:T:WPA;S:Home;P:secret123;; at level M is version 3 (29×29). This SVG was rendered and decoded back with zbar; its SHA-256:
const QR_SHA = "cb70741676e8ef8d387ecd12d449c6a6b3f053cfbc8fbc579f0b22503d528999";
const QR_SVG_OK = (svg: string) => svg.includes('viewBox="0 0 37 37"') && hex(sha256(utf8(svg))) === QR_SHA;
// Test fixtures: tiny PNGs written by Python's zlib (independent of this codec).
const PNG_RGB = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP8zwACTIz/GRgZ/gMAEyADA05WBcoAAAAASUVORK5CYII=";
const PNG_PAL = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAABAgMAAACEUudeAAAADFBMVEUAAAD/AAAA/wAAAP+bwBPcAAAACklEQVR4nGOQBgAAHQAcjvT1IQAAAABJRU5ErkJggg==";
const img = (data: string, name = "t.png"): Bytes => ({ name, mime: "image/png", data: bytesOf(data, "Base64") });
const decoded = (o: unknown) => (isBytes(o) ? decodeImage(o) : null);

export const tools: Tool[] = [
  T({
    id: "randomize-colour-palette", name: "Randomize Colour Palette", summary: "Give every distinct colour in an image a random new colour, revealing hidden near-identical shades (PNG/BMP).", group: "image",
    in: [imgIn, { name: "seed", value: "", hint: "same seed, same colours (empty = random)" }],
    run: (i) => {
      const im = decodeImage(i.image), next = prng(String(i.seed || crypto.getRandomValues(new Uint32Array(1))[0])), map = new Map<number, number>(), px = im.rgba;
      for (let o = 0; o < px.length; o += 4) {
        const key = (px[o] << 16) | (px[o + 1] << 8) | px[o + 2];
        if (!map.has(key)) map.set(key, next() & 0xffffff);
        const c = map.get(key)!;
        px[o] = c >> 16; px[o + 1] = (c >> 8) & 255; px[o + 2] = c & 255;
      }
      return file("randomised.png", encodePng(im), "image/png");
    },
    tests: [
      [{ image: img(PNG_RGB), seed: "x" }, (o) => { const d = decoded(o)!, px = (k: number) => [...d.rgba.subarray(k * 4, k * 4 + 3)].join(); return d.width === 2 && d.height === 2 && px(0) === px(1) && px(0) !== px(2) && px(2) !== px(3) && px(0) !== "255,0,0"; }],
      [{ image: img(PNG_PAL), seed: "x" }, (o) => { const d = decoded(o)!; return d.width === 4 && new Set([0, 1, 2, 3].map((k) => [...d.rgba.subarray(k * 4, k * 4 + 3)].join())).size === 4; }],
    ],
  }),
  T({
    id: "view-bit-plane", name: "View Bit Plane", summary: "Show one bit of one colour channel as a black-and-white image (finds steganography) (PNG/BMP).", group: "image",
    in: [imgIn, { name: "colour", kind: "choice", options: ["Red", "Green", "Blue", "Alpha"], value: "Red" }, { name: "bit", kind: "number", value: 0, label: "Bit (0 = least significant)" }],
    run: (i) => {
      const im = decodeImage(i.image), c = ["Red", "Green", "Blue", "Alpha"].indexOf(i.colour), bit = Math.max(0, Math.min(7, Math.floor(+i.bit) || 0)), px = im.rgba;
      for (let o = 0; o < px.length; o += 4) { const on = (px[o + Math.max(0, c)] >> bit) & 1 ? 255 : 0; px.set([on, on, on, 255], o); }
      return file(`bitplane-${i.colour}-${bit}.png`, encodePng(im), "image/png");
    },
    tests: [
      // PNG_RGB pixels: red, red / green, blue.
      [{ image: img(PNG_RGB), colour: "Red", bit: 7 }, (o) => [...decoded(o)!.rgba].join() === "255,255,255,255,255,255,255,255,0,0,0,255,0,0,0,255"],
      [{ image: img(PNG_PAL), colour: "Green", bit: 0 }, (o) => [...decoded(o)!.rgba].filter((_, k) => k % 4 === 0).join() === "0,0,255,0"],
    ],
  }),
  T({
    id: "render-image", name: "Render Image", summary: "Turn Base64, hex or raw image data back into a viewable image file.", group: "image",
    in: [{ name: "input", kind: "long" }, { name: "inputFormat", kind: "choice", options: ["Base64", "Hex", "Latin-1"], value: "Base64" }],
    run: (i) => {
      const b = bytesOf(String(i.input ?? "").replace(/^data:[^,]*,/, ""), i.inputFormat), t = IMAGE_TYPES.find(([, , ok]) => b.length > 3 && ok(b));
      return t ? file(`image.${t[0]}`, b, t[1]) : "Error: that data isn't a recognised image (PNG, JPEG, GIF, BMP, WebP, ICO, TIFF, SVG, AVIF, HEIC)";
    },
    tests: [
      [{ input: `data:image/png;base64,${PNG_RGB}` }, (o) => isBytes(o) && o.mime === "image/png" && o.name === "image.png" && o.data.length === 77],
      [{ input: b64(utf8('<svg xmlns="http://www.w3.org/2000/svg"/>')) }, (o) => isBytes(o) && o.mime === "image/svg+xml"],
      [{ input: "47494638396101000100", inputFormat: "Hex" }, (o) => isBytes(o) && o.name === "image.gif"],
      [{ input: "aGVsbG8=" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "render-pdf", name: "Render PDF", summary: "Turn Base64, hex or raw PDF data back into a PDF file you can open.", group: "pdf",
    in: [{ name: "input", kind: "long" }, { name: "inputFormat", kind: "choice", options: ["Base64", "Hex", "Latin-1"], value: "Base64" }],
    run: (i) => {
      const b = bytesOf(String(i.input ?? "").replace(/^data:[^,]*,/, ""), i.inputFormat), at = latin1(b.subarray(0, 1024)).indexOf("%PDF-");
      return at >= 0 ? file("document.pdf", b.subarray(at), "application/pdf") : "Error: that data isn't a PDF (no %PDF- header)";
    },
    tests: [[{ input: b64(utf8("%PDF-1.4\n%%EOF")) }, (o) => isBytes(o) && o.mime === "application/pdf" && o.data.length === 14], [{ input: "aGVsbG8=" }, "Error: that data isn't a PDF (no %PDF- header)"]],
  }),
  T({
    id: "scatter-chart", name: "Scatter Chart", summary: "Plot x,y pairs (one per line) as an SVG scatter chart.", group: "data",
    in: chartIn([{ name: "colour", value: "#4e79a7" }, { name: "radius", kind: "number", value: 4, label: "Point radius" }, { name: "colourInInput", kind: "bool", label: "Third column is a colour" }]),
    run: (i) => {
      const { body } = rows(i), pts = body.map((r) => ({ x: Number(r[0]), y: Number(r[1]), s: "", c: i.colourInInput ? r[2] : undefined })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
      return pts.length ? chart(pts, false, i.xLabel, i.yLabel, Number(i.radius) || 4, String(i.colour)) : "Error: no numeric x,y rows";
    },
    tests: [
      [{ data: "0,0\n10,10\n5,2.5" }, svgHas('<circle cx="60" cy="350" r="4" fill="#4e79a7"/>', '<circle cx="580" cy="20" r="4"', '<circle cx="320" cy="267.5"')],
      [{ data: "x y c\n1 1 red\n2 4 blue", fieldDelimiter: "Space", headings: true, colourInInput: true, xLabel: "Time & date" }, svgHas('fill="red"', 'fill="blue"', "Time &amp; date")],
      [{ data: "a,b" }, "Error: no numeric x,y rows"],
    ],
  }),
  T({
    id: "series-chart", name: "Series Chart", summary: "Plot one or more named series (rows of series,x,y) as an SVG line chart.", group: "data",
    in: chartIn([{ name: "radius", kind: "number", value: 2, label: "Point radius" }]),
    run: (i) => {
      const { body } = rows(i), pts = body.map((r) => ({ s: r[0], x: Number(r[1]), y: Number(r[2]) })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
      return pts.length ? chart(pts, true, i.xLabel, i.yLabel, Number(i.radius) || 2, PALETTE[0]) : "Error: no series,x,y rows";
    },
    tests: [
      [{ data: "cats,0,0\ncats,10,10\ndogs,0,10\ndogs,10,0" }, svgHas('<polyline fill="none" stroke="#4e79a7" stroke-width="2" points="60,350 580,20"/>', 'stroke="#f28e2b" stroke-width="2" points="60,20 580,350"', ">dogs</text>")],
      [{ data: "only,1,2" }, svgHas("<polyline", '<circle cx="320"')],
    ],
  }),
  T({
    id: "svg-placeholder-generator", name: "SVG Placeholder Generator", summary: "Make a placeholder image of any size as SVG, with its dimensions or your text.", group: "design",
    in: [{ name: "width", kind: "number", value: 600 }, { name: "height", kind: "number", value: 350 }, { name: "background", value: "#cccccc" }, { name: "textColour", value: "#333333" }, { name: "fontSize", kind: "number", value: 26 }, { name: "text", value: "", hint: "default: WIDTHxHEIGHT" }, { name: "output", kind: "choice", options: ["SVG code", "Data URI", "File"], value: "SVG code" }],
    run: (i) => {
      const w = Math.max(1, Math.round(+i.width) || 600), h = Math.max(1, Math.round(+i.height) || 350), text = xmlEsc(String(i.text || `${w}x${h}`));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${xmlEsc(String(i.background))}"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" font-size="${+i.fontSize || 26}px" fill="${xmlEsc(String(i.textColour))}">${text}</text></svg>`;
      return i.output === "Data URI" ? `data:image/svg+xml;base64,${b64(utf8(svg))}` : i.output === "File" ? file(`placeholder-${w}x${h}.svg`, svg, "image/svg+xml") : svg;
    },
    tests: [
      [{ width: 300, height: 150 }, '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150" viewBox="0 0 300 150"><rect width="300" height="150" fill="#cccccc"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" font-size="26px" fill="#333333">300x150</text></svg>'],
      [{ width: 10, height: 10, text: "<hi>", output: "Data URI" }, (o) => String(o).startsWith("data:image/svg+xml;base64,") && atob(String(o).split(",")[1]).includes("&lt;hi&gt;")],
    ],
  }),
  T({
    id: "viewport-calculator", name: "Viewport Unit Calculator", summary: "Convert between pixels and vw / vh / vmin / vmax for a given screen size.", group: "design",
    in: [{ name: "value", kind: "number", value: 16 }, { name: "unit", kind: "choice", options: ["px", "vw", "vh", "vmin", "vmax"], value: "px" }, { name: "viewportWidth", kind: "number", value: 1440 }, { name: "viewportHeight", kind: "number", value: 900 }],
    run: (i) => {
      const w = +i.viewportWidth, h = +i.viewportHeight, v = +i.value;
      if (!(w > 0 && h > 0) || !Number.isFinite(v)) return "Error: enter a value and a positive viewport size";
      const per: Record<string, number> = { px: 1, vw: w / 100, vh: h / 100, vmin: Math.min(w, h) / 100, vmax: Math.max(w, h) / 100 }, px = v * per[i.unit];
      return Object.fromEntries(Object.entries(per).map(([k, f]) => [k, +(px / f).toFixed(4)]));
    },
    tests: [[{ value: 36 }, { px: 36, vw: 2.5, vh: 4, vmin: 4, vmax: 2.5 }], [{ value: 10, unit: "vw", viewportWidth: 1440, viewportHeight: 900 }, { px: 144, vw: 10, vh: 16, vmin: 16, vmax: 10 }], [{ value: 1, viewportWidth: 0 }, "Error: enter a value and a positive viewport size"]],
  }),
  T({
    id: "wifi-qr-code-generator", name: "Wi-Fi QR Code Generator", summary: "Make a QR code that joins a Wi-Fi network when scanned.", group: "network",
    in: [{ name: "ssid", label: "Network name (SSID)" }, { name: "password", kind: "secret" }, { name: "encryption", kind: "choice", options: ["WPA/WPA2/WPA3", "WEP", "None"], value: "WPA/WPA2/WPA3" }, { name: "hidden", kind: "bool", label: "Hidden network" }, { name: "errorCorrection", kind: "choice", options: ECL, value: "M" }, { name: "output", kind: "choice", options: ["SVG", "PNG", "Wi-Fi text"], value: "SVG" }],
    run: (i) => {
      if (!String(i.ssid ?? "")) return "Error: enter the network name";
      const p = wifiPayload(i);
      if (i.output === "Wi-Fi text") return p;
      const M = qrMatrix(utf8(p), Math.max(0, ECL.indexOf(i.errorCorrection)));
      return i.output === "PNG" ? file("wifi-qr.png", qrPng(M), "image/png") : file("wifi-qr.svg", qrSvg(M), "image/svg+xml");
    },
    tests: [
      [{ ssid: "Home;Net", password: 'p@ss"word', output: "Wi-Fi text" }, 'WIFI:T:WPA;S:Home\\;Net;P:p@ss\\"word;;'],
      [{ ssid: "Cafe", encryption: "None", hidden: true, output: "Wi-Fi text" }, "WIFI:T:nopass;S:Cafe;H:true;;"],
      [{ ssid: "Home", password: "secret123" }, (o) => isBytes(o) && QR_SVG_OK(new TextDecoder().decode(o.data))],
      [{ ssid: "Home", password: "secret123", output: "PNG", errorCorrection: "H" }, (o) => { const d = decoded(o); return !!d && d.width === (33 + 8) * 8 && d.rgba[(4 * 8 * d.width + 4 * 8) * 4] === 0; }],
      [{ ssid: "" }, "Error: enter the network name"],
    ],
  }),
];
