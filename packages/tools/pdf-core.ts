// PDF object model: objects, tokenizer/parser, stream filters, document loading (xref tables, xref streams,
// object streams, damaged-file repair, decryption) and the page tree. Pure TypeScript; fflate does the inflating.
import { Inflate, unzlibSync, zlibSync } from "fflate";
import { openSecurity, cryptBytes, type Security } from "./pdf-crypt";

export class Name { constructor(readonly v: string) {} }
export class Ref { constructor(readonly n: number, readonly g = 0) {} }
export class PStr { constructor(public b: Uint8Array, public hex = false) {} }
export class Stream { constructor(public dict: Dict, public raw: Uint8Array) {} }
/** A bare keyword: content-stream operator, `obj`, punctuation… */
export class Op { constructor(readonly v: string) {} }
export type Dict = Map<string, Obj>;
export type Obj = null | boolean | number | Name | PStr | Ref | Stream | Dict | Obj[];
export type Mat = [number, number, number, number, number, number];
export type Box = [number, number, number, number];

const names = new Map<string, Name>(), ops = new Map<string, Op>();
export const N = (v: string) => { let n = names.get(v); if (!n) names.set(v, (n = new Name(v))); return n; };
const op = (v: string) => { let o = ops.get(v); if (!o) ops.set(v, (o = new Op(v))); return o; };
export const isName = (o: unknown, v?: string): o is Name => o instanceof Name && (v === undefined || o.v === v);
export const isDict = (o: unknown): o is Dict => o instanceof Map;
export const D = (o: Record<string, Obj | undefined>): Dict => new Map(Object.entries(o).filter((e): e is [string, Obj] => e[1] !== undefined));

// ---- bytes & strings
export const latin1 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
export const bin = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
export const concat = (parts: Uint8Array[]) => { const o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let i = 0; for (const p of parts) o.set(p, i), (i += p.length); return o; };
export const indexOf = (b: Uint8Array, pat: string, from = 0, to = b.length) => {
  const c0 = pat.charCodeAt(0);
  outer: for (let i = Math.max(0, from); i <= to - pat.length; i++) { if (b[i] !== c0) continue; for (let j = 1; j < pat.length; j++) if (b[i + j] !== pat.charCodeAt(j)) continue outer; return i; }
  return -1;
};
export const lastIndexOf = (b: Uint8Array, pat: string, from = b.length - pat.length) => {
  outer: for (let i = Math.min(from, b.length - pat.length); i >= 0; i--) { for (let j = 0; j < pat.length; j++) if (b[i + j] !== pat.charCodeAt(j)) continue outer; return i; }
  return -1;
};

// PDFDocEncoding differs from Latin-1 only in 0x18–0x1F and 0x80–0xA0.
const PDFDOC_HI = "•†‡…—–ƒ⁄‹›−‰„“”‘’‚™ﬁﬂŁŒŠŸŽıłœšž�€";
const PDFDOC_LO = "˘ˇˆ˙˝˛˚˜";
/** A PDF text string (title, author, bookmark…) as JS text. */
export function textOf(o: Obj | undefined): string {
  if (typeof o === "number") return String(o);
  if (o instanceof Name) return o.v;
  if (!(o instanceof PStr)) return "";
  const b = o.b;
  if (b[0] === 0xfe && b[1] === 0xff) { let s = ""; for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); return s.replace(/\u001b..\u001b/g, ""); }
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder().decode(b.subarray(3));
  let s = "";
  for (const c of b) s += c >= 0x80 && c <= 0xa0 ? PDFDOC_HI[c - 0x80] : c >= 0x18 && c <= 0x1f ? PDFDOC_LO[c - 0x18] : String.fromCharCode(c);
  return s;
}
/** JS text as a PDF text string: Latin-1 when it fits, otherwise UTF-16BE with a BOM. */
export function pdfStr(s: string): PStr {
  if (/^[ -~¡-ÿ\n\r\t]*$/.test(s)) return new PStr(bin(s));
  const b = new Uint8Array(2 + s.length * 2); b[0] = 0xfe; b[1] = 0xff;
  for (let i = 0; i < s.length; i++) (b[2 + i * 2] = s.charCodeAt(i) >> 8), (b[3 + i * 2] = s.charCodeAt(i) & 255);
  return new PStr(b);
}
export const pdfDate = (d = new Date()) => { const p = (n: number) => String(n).padStart(2, "0"); return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`; };
/** D:YYYYMMDDHHmmSS+hh'mm' → ISO text (best effort). */
export function readDate(s: string) {
  const m = /^(?:D:)?(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?([Zz+-])?(\d\d)?'?(\d\d)?/.exec(s.trim());
  if (!m) return s;
  const [, y, mo = "01", d = "01", h = "00", mi = "00", se = "00", z, zh, zm] = m;
  return `${y}-${mo}-${d}T${h}:${mi}:${se}${!z || z.toUpperCase() === "Z" ? (z ? "Z" : "") : `${z}${zh ?? "00"}:${zm ?? "00"}`}`;
}

// ---- matrices (row-vector convention, as in the PDF spec: [a b c d e f])
export const IDENT: Mat = [1, 0, 0, 1, 0, 0];
export const mul = (m: Mat, n: Mat): Mat => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
export const apply = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const invert = (m: Mat): Mat => { const det = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]; };
export const boxOf = (m: Mat, b: Box): Box => { const p = [apply(m, b[0], b[1]), apply(m, b[2], b[1]), apply(m, b[0], b[3]), apply(m, b[2], b[3])], xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };

// ---- tokenizer
const CH = new Uint8Array(256); // 1 whitespace, 2 delimiter
for (const c of [0, 9, 10, 12, 13, 32]) CH[c] = 1;
for (const c of "()<>[]{}/%") CH[c.charCodeAt(0)] = 2;
const hexv = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)$/;
export type Tok = Obj | Op | undefined;

export class Lexer {
  constructor(public b: Uint8Array, public p = 0) {}
  ws() {
    const b = this.b;
    for (;;) {
      while (this.p < b.length && CH[b[this.p]] === 1) this.p++;
      if (b[this.p] !== 37) return;
      while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++;
    }
  }
  next(): Tok {
    this.ws();
    const b = this.b;
    let p = this.p;
    if (p >= b.length) return undefined;
    const c = b[p];
    if (c === 0x2f) {
      let s = "";
      for (p++; p < b.length && !CH[b[p]]; ) {
        if (b[p] === 0x23 && hexv(b[p + 1]) >= 0 && hexv(b[p + 2]) >= 0) (s += String.fromCharCode(hexv(b[p + 1]) * 16 + hexv(b[p + 2]))), (p += 3);
        else s += String.fromCharCode(b[p++]);
      }
      this.p = p;
      return N(s);
    }
    if (c === 0x28) return this.lit();
    if (c === 0x3c) { if (b[p + 1] === 0x3c) return (this.p = p + 2), op("<<"); return this.hexs(); }
    if (c === 0x3e) return (this.p = p + (b[p + 1] === 0x3e ? 2 : 1)), op(">>");
    if (c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d) return (this.p = p + 1), op(String.fromCharCode(c));
    if (c === 0x29) return (this.p = p + 1), this.next();
    const s0 = p;
    while (p < b.length && !CH[b[p]]) p++;
    this.p = p;
    const w = String.fromCharCode(...b.subarray(s0, Math.min(p, s0 + 256)));
    if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) { if (NUM.test(w)) return Number(w); const f = parseFloat(w.replace(/^[+-]+/, (m) => m[m.length - 1])); return Number.isFinite(f) ? f : 0; }
    return w === "true" ? true : w === "false" ? false : w === "null" ? null : op(w);
  }
  private lit(): PStr {
    const b = this.b, out: number[] = [];
    let p = this.p + 1, depth = 1;
    while (p < b.length) {
      let c = b[p++];
      if (c === 0x5c) {
        c = b[p++];
        if (c === 110) out.push(10); else if (c === 114) out.push(13); else if (c === 116) out.push(9); else if (c === 98) out.push(8); else if (c === 102) out.push(12);
        else if (c === 13) { if (b[p] === 10) p++; }
        else if (c === 10) { /* line continuation */ }
        else if (c >= 48 && c <= 55) { let v = c - 48; for (let k = 0; k < 2 && b[p] >= 48 && b[p] <= 55; k++) v = v * 8 + b[p++] - 48; out.push(v & 255); }
        else if (c !== undefined) out.push(c);
      } else if (c === 0x28) depth++, out.push(c);
      else if (c === 0x29) { if (--depth === 0) break; out.push(c); }
      else out.push(c);
    }
    this.p = p;
    return new PStr(Uint8Array.from(out));
  }
  private hexs(): PStr {
    const b = this.b, out: number[] = [];
    let p = this.p + 1, hi = -1;
    for (; p < b.length && b[p] !== 0x3e; p++) { const v = hexv(b[p]); if (v < 0) continue; if (hi < 0) hi = v; else out.push(hi * 16 + v), (hi = -1); }
    if (hi >= 0) out.push(hi * 16);
    this.p = p + 1;
    return new PStr(Uint8Array.from(out), true);
  }
}

/** One object from the lexer (t = an already-read first token). */
export function parseObj(lx: Lexer, t: Tok = lx.next(), refs = true): Obj {
  if (t instanceof Op) {
    if (t.v === "[") {
      const a: Obj[] = [];
      for (;;) { const u = lx.next(); if (u === undefined || (u instanceof Op && (u.v === "]" || u.v === "endobj"))) return a; if (u instanceof Op && (u.v === ">>" || u.v === "}")) continue; a.push(parseObj(lx, u, refs)); }
    }
    if (t.v === "<<") {
      const d: Dict = new Map();
      for (;;) {
        const k = lx.next();
        if (k === undefined || (k instanceof Op && (k.v === ">>" || k.v === "endobj" || k.v === "stream"))) { if (k instanceof Op && k.v === "stream") lx.p -= 6; return d; }
        if (!(k instanceof Name)) continue;
        const v = lx.next();
        if (v instanceof Op && v.v === ">>") { d.set(k.v, null); return d; }
        d.set(k.v, parseObj(lx, v, refs));
      }
    }
    return null;
  }
  if (refs && typeof t === "number" && Number.isInteger(t) && t >= 0) {
    const save = lx.p, g = lx.next();
    if (typeof g === "number" && Number.isInteger(g) && g >= 0) { const r = lx.next(); if (r instanceof Op && r.v === "R") return new Ref(t, g); }
    lx.p = save;
  }
  return t === undefined ? null : t;
}

// ---- serialization
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : Math.abs(n) < 1e-7 ? "0" : n.toFixed(5).replace(/\.?0+$/, ""));
export const fmtNum = fmt;
const nameEsc = (s: string) => s.replace(/[^\x21-\x7e]|[#()<>[\]{}/%]/g, (c) => "#" + (c.charCodeAt(0) & 255).toString(16).padStart(2, "0"));
function strOut(b: Uint8Array, hex: boolean) {
  if (!hex) { let ok = true; for (const c of b) if (c < 32 ? c !== 10 && c !== 13 && c !== 9 : c > 126) { ok = false; break; } if (ok) return "(" + latin1(b).replace(/[\\()]/g, "\\$&").replace(/\r/g, "\\r").replace(/\n/g, "\\n") + ")"; }
  let s = "<"; for (const c of b) s += (c < 16 ? "0" : "") + c.toString(16); return s + ">";
}
/** Serialize a direct object as PDF source (Latin-1 string). `es` encrypts strings when writing an encrypted file. */
export function ser(o: Obj, es?: (b: Uint8Array) => Uint8Array): string {
  if (o === null || o === undefined) return "null";
  if (typeof o === "boolean") return String(o);
  if (typeof o === "number") return fmt(o);
  if (o instanceof Name) return "/" + nameEsc(o.v);
  if (o instanceof PStr) return es ? strOut(es(o.b), true) : strOut(o.b, o.hex);
  if (o instanceof Ref) return `${o.n} ${o.g} R`;
  if (Array.isArray(o)) return "[" + o.map((x) => ser(x, es)).join(" ") + "]";
  if (o instanceof Map) { let s = "<<"; for (const [k, v] of o) s += "/" + nameEsc(k) + " " + ser(v, es); return s + ">>"; }
  if (o instanceof Stream) return ser(o.dict, es);
  return "null";
}

// ---- filters
export function inflate(d: Uint8Array): Uint8Array {
  try { return unzlibSync(d); } catch { /* damaged: salvage below */ }
  const raw = (d[0] & 0x0f) === 8 ? d.subarray(2) : d, out: Uint8Array[] = [], inf = new Inflate((c) => out.push(c));
  try { for (let i = 0; i < raw.length; i += 4096) inf.push(raw.subarray(i, i + 4096), false); inf.push(new Uint8Array(0), true); } catch { /* keep what decoded */ }
  return concat(out);
}
export const deflate = (d: Uint8Array) => zlibSync(d, { level: 9 });

/** Reverse PNG row filters (also used by the PNG decoder). */
export function unfilter(src: Uint8Array, rowBytes: number, bpp: number, rows = Math.floor(src.length / (rowBytes + 1))): Uint8Array {
  const out = new Uint8Array(rows * rowBytes);
  for (let y = 0; y < rows; y++) {
    const f = src[y * (rowBytes + 1)], s = y * (rowBytes + 1) + 1, o = y * rowBytes, u = o - rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[u + x] : 0, c = y && x >= bpp ? out[u + x - bpp] : 0;
      let v = src[s + x] ?? 0;
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[o + x] = v;
    }
  }
  return out;
}
function predict(d: Uint8Array, p: Obj): Uint8Array {
  if (!(p instanceof Map)) return d;
  const pred = num(p.get("Predictor"), 1);
  if (pred < 2) return d;
  const colors = num(p.get("Colors"), 1), bpc = num(p.get("BitsPerComponent"), 8), cols = num(p.get("Columns"), 1);
  const row = Math.ceil((colors * bpc * cols) / 8), bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  if (pred >= 10) return unfilter(d, row, bpp, Math.ceil(d.length / (row + 1)));
  if (bpc !== 8) return d;
  const o = d.slice();
  for (let r = 0; r < o.length; r += row) for (let i = bpp; i < row && r + i < o.length; i++) o[r + i] += o[r + i - bpp];
  return o;
}
function lzw(d: Uint8Array, early: number): Uint8Array {
  const out: number[] = [];
  let table: number[][] = [], bits = 9, buf = 0, nb = 0, prev: number[] | null = null;
  const reset = () => { table = Array.from({ length: 258 }, (_, i) => [i]); bits = 9; prev = null; };
  reset();
  for (let i = 0; i < d.length; i++) {
    buf = ((buf << 8) | d[i]) >>> 0; nb += 8;
    while (nb >= bits) {
      const code = (buf >>> (nb - bits)) & ((1 << bits) - 1);
      nb -= bits; buf &= (1 << nb) - 1;
      if (code === 256) { reset(); continue; }
      if (code === 257) return Uint8Array.from(out);
      let e: number[];
      if (code < table.length) e = table[code];
      else if (prev) e = [...prev, prev[0]];
      else return Uint8Array.from(out);
      for (const x of e) out.push(x);
      if (prev && table.length < 4096) table.push([...prev, e[0]]);
      prev = e;
      const n = table.length + early;
      bits = n >= 2048 ? 12 : n >= 1024 ? 11 : n >= 512 ? 10 : 9;
    }
  }
  return Uint8Array.from(out);
}
function a85(d: Uint8Array): Uint8Array {
  const out: number[] = [], g: number[] = [];
  const flush = (n: number) => { while (g.length < 5) g.push(84); let v = 0; for (const c of g) v = v * 85 + c; for (let k = 0; k < n - 1; k++) out.push((v >>> (24 - 8 * k)) & 255); g.length = 0; };
  for (let i = d[0] === 60 && d[1] === 126 ? 2 : 0; i < d.length; i++) {
    const c = d[i];
    if (c === 126) break;
    if (c === 122 && !g.length) { out.push(0, 0, 0, 0); continue; }
    if (c < 33 || c > 117) continue;
    g.push(c - 33);
    if (g.length === 5) flush(5);
  }
  if (g.length) flush(g.length);
  return Uint8Array.from(out);
}
function ahx(d: Uint8Array): Uint8Array {
  const out: number[] = [];
  let hi = -1;
  for (const c of d) { if (c === 62) break; const v = hexv(c); if (v < 0) continue; if (hi < 0) hi = v; else out.push(hi * 16 + v), (hi = -1); }
  if (hi >= 0) out.push(hi * 16);
  return Uint8Array.from(out);
}
function rl(d: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < d.length; ) {
    const n = d[i++];
    if (n === 128) break;
    if (n < 128) { for (let k = 0; k <= n && i < d.length; k++) out.push(d[i++]); }
    else { const v = d[i++]; for (let k = 0; k < 257 - n; k++) out.push(v); }
  }
  return Uint8Array.from(out);
}
const ABBR: Record<string, string> = { AHx: "ASCIIHexDecode", A85: "ASCII85Decode", LZW: "LZWDecode", Fl: "FlateDecode", RL: "RunLengthDecode", CCF: "CCITTFaxDecode", DCT: "DCTDecode" };
export const IMAGE_FILTERS = new Set(["DCTDecode", "JPXDecode", "CCITTFaxDecode", "JBIG2Decode"]);
export const filtersOf = (d: Dict): string[] => arr(d.get("Filter") ?? d.get("F")).filter((x): x is Name => x instanceof Name).map((n) => ABBR[n.v] ?? n.v);
export const parmsOf = (d: Dict): Obj[] => { const p = d.get("DecodeParms") ?? d.get("DP"); return Array.isArray(p) ? p : [p ?? null]; };
/** Decode every general filter; image codecs (DCT, JPX, CCITT, JBIG2) stay and are returned in `rest`. */
export type Resolver = { r(o: Obj | undefined): Obj };
export function decodeParts(s: Stream, pdf?: Resolver): { data: Uint8Array; rest: string[]; parms: Obj[] } {
  const fs = filtersOf(s.dict), ps = parmsOf(s.dict).map((p) => (pdf ? pdf.r(p) : p));
  let data = s.raw;
  for (let i = 0; i < fs.length; i++) {
    const f = fs[i], p = ps[i] ?? null;
    if (f === "FlateDecode") data = predict(inflate(data), p);
    else if (f === "LZWDecode") data = predict(lzw(data, p instanceof Map ? num(p.get("EarlyChange"), 1) : 1), p);
    else if (f === "ASCII85Decode") data = a85(data);
    else if (f === "ASCIIHexDecode") data = ahx(data);
    else if (f === "RunLengthDecode") data = rl(data);
    else if (f === "Crypt") continue;
    else return { data, rest: fs.slice(i), parms: ps.slice(i) };
  }
  return { data, rest: [], parms: [] };
}
/** Fully decoded stream bytes (image codecs left encoded). */
export const decode = (s: Stream, pdf?: Resolver) => decodeParts(s, pdf).data;

// ---- small accessors
export const num = (o: Obj | undefined, d = 0) => (typeof o === "number" && Number.isFinite(o) ? o : d);
export const arr = (o: Obj | undefined): Obj[] => (Array.isArray(o) ? o : o === undefined || o === null ? [] : [o]);
export const nm = (o: Obj | undefined) => (o instanceof Name ? o.v : undefined);

type XE = { t: 0 } | { t: 1; off: number; gen: number } | { t: 2; stm: number; idx: number };
export type Page = { ref?: Ref; dict: Dict };
const INHERIT = ["Resources", "MediaBox", "CropBox", "Rotate"];

/** A loaded PDF. Objects load lazily (and are decrypted) on first use; edits made to them are picked up by the writer. */
export class PDF {
  xref = new Map<number, XE>();
  cache = new Map<number, Obj>();
  trailer: Dict = new Map();
  version = "1.4";
  warnings: string[] = [];
  repaired = false;
  sec?: Security;
  encDict?: Dict;
  encNum = -1;
  private stms = new Map<number, { data: Uint8Array; offs: Map<number, number>; first: number }>();
  private _pages?: Page[];

  constructor(readonly bytes: Uint8Array) {}

  /** auth = false skips password checks (only for reading the encryption dictionary). */
  static load(bytes: Uint8Array, password = "", auth = true): PDF {
    const p = new PDF(bytes);
    const head = latin1(bytes.subarray(0, 1024)), m = /%PDF-(\d\.\d+)/.exec(head);
    if (!m) { if (indexOf(bytes, "obj", 0, Math.min(bytes.length, 1 << 20)) < 0) throw new Error("Not a PDF file"); p.warn("missing %PDF header"); }
    else { p.version = m[1]; if (m.index > 0) p.warn(`header at byte ${m.index}, not 0`); }
    try { p.readXref(); } catch (e) { p.warn(`xref unreadable (${(e as Error).message}); rebuilt by scanning`); p.repair(); }
    const enc = p.trailer.get("Encrypt");
    if (enc) {
      if (enc instanceof Ref) p.encNum = enc.n;
      const ed = p.r(enc), id = p.r(p.trailer.get("ID"));
      if (!(ed instanceof Map)) throw new Error("Broken encryption dictionary");
      p.encDict = ed;
      if (!auth) return p;
      p.sec = openSecurity(ed, Array.isArray(id) && id[0] instanceof PStr ? id[0].b : new Uint8Array(0), password);
      for (const k of [...p.cache.keys()]) if (k !== p.encNum) p.cache.delete(k);
      p.stms.clear();
    }
    if (!(p.r(p.trailer.get("Root")) instanceof Map)) { if (!p.repaired) { p.warn("no document catalog via xref; rebuilt by scanning"); p.repair(); } }
    if (!(p.r(p.trailer.get("Root")) instanceof Map)) throw new Error("No document catalog found: not a usable PDF");
    const v = nm(p.root.get("Version"));
    if (v && v > p.version) p.version = v;
    return p;
  }

  warn(m: string) { if (this.warnings.length < 200 && !this.warnings.includes(m)) this.warnings.push(m); }
  get root(): Dict { return this.r(this.trailer.get("Root")) as Dict; }
  get info(): Dict | undefined { const i = this.r(this.trailer.get("Info")); return i instanceof Map ? i : undefined; }
  get maxNum() { let m = 0; for (const k of this.xref.keys()) m = Math.max(m, k); return m; }

  /** Add a new object (kept in memory; the writer picks it up when referenced). */
  add(o: Obj): Ref { const n = this.maxNum + 1; this.xref.set(n, { t: 1, off: -1, gen: 0 }); this.cache.set(n, o); return new Ref(n); }
  /** Follow references. */
  r(o: Obj | undefined): Obj {
    for (let i = 0; o instanceof Ref && i < 32; i++) o = this.get(o.n);
    return o === undefined || o instanceof Ref ? null : o;
  }
  /** Resolved dictionary (a stream's dictionary too), or undefined. */
  d(o: Obj | undefined): Dict | undefined { const v = this.r(o); return v instanceof Map ? v : v instanceof Stream ? v.dict : undefined; }
  a(o: Obj | undefined): Obj[] { const v = this.r(o); return Array.isArray(v) ? v : []; }
  n(o: Obj | undefined, d = 0) { return num(this.r(o), d); }
  s(o: Obj | undefined): Stream | undefined { const v = this.r(o); return v instanceof Stream ? v : undefined; }

  get(n: number): Obj {
    const c = this.cache.get(n);
    if (c !== undefined) return c;
    this.cache.set(n, null); // cycle guard
    const e = this.xref.get(n);
    let o: Obj = null;
    try {
      if (e?.t === 1) {
        let r = this.parseAt(e.off, n);
        if (!r && !this.repaired) { this.warn(`xref offset wrong for object ${n}; rebuilt by scanning`); this.repair(); const e2 = this.xref.get(n); r = e2?.t === 1 ? this.parseAt(e2.off, n) : undefined; if (!r && e2?.t === 2) o = this.fromStm(e2.stm, n); }
        if (r) { o = r.obj; if (this.sec && n !== this.encNum) o = this.decrypt(o, n, r.gen); }
      } else if (e?.t === 2) o = this.fromStm(e.stm, n);
    } catch (err) { this.warn(`object ${n}: ${(err as Error).message}`); }
    this.cache.set(n, o);
    return o;
  }

  private decrypt(o: Obj, n: number, g: number): Obj {
    const sec = this.sec!;
    const walk = (x: Obj): Obj => {
      if (x instanceof PStr) return new PStr(cryptBytes(sec, n, g, x.b, false, "str"), x.hex);
      if (Array.isArray(x)) return x.map(walk);
      if (x instanceof Map) { for (const [k, v] of x) x.set(k, walk(v)); return x; }
      if (x instanceof Stream) {
        const t = nm(x.dict.get("Type"));
        walk(x.dict);
        if (t === "XRef" || (t === "Metadata" && !sec.encMeta) || filtersOf(x.dict).includes("Crypt")) return x;
        return new Stream(x.dict, cryptBytes(sec, n, g, x.raw, false, "stm"));
      }
      return x;
    };
    return walk(o);
  }

  /** Parse "n g obj … endobj" at an offset (verifying the object number when given). */
  parseAt(off: number, expect?: number): { n: number; gen: number; obj: Obj } | undefined {
    const b = this.bytes;
    if (off < 0 || off >= b.length) return undefined;
    const lx = new Lexer(b, off), n = lx.next(), g = lx.next(), kw = lx.next();
    if (typeof n !== "number" || typeof g !== "number" || !(kw instanceof Op) || kw.v !== "obj" || (expect !== undefined && n !== expect)) return undefined;
    const obj = parseObj(lx);
    lx.ws();
    if (obj instanceof Map && indexOf(b, "stream", lx.p, lx.p + 6) === lx.p) {
      let p = lx.p + 6;
      if (b[p] === 13) p++;
      if (b[p] === 10) p++;
      const lenObj = obj.get("Length"), len = lenObj instanceof Ref ? num(this.get(lenObj.n), -1) : num(lenObj, -1);
      let end = -1;
      if (len >= 0 && p + len <= b.length) { const q = new Lexer(b, p + len); q.ws(); if (indexOf(b, "endstream", q.p, q.p + 9) === q.p) end = p + len; }
      if (end < 0) {
        const es = indexOf(b, "endstream", p);
        end = es < 0 ? b.length : es;
        if (b[end - 1] === 10) end--;
        if (b[end - 1] === 13) end--;
        this.warn(`object ${n}: stream /Length ${len < 0 ? "missing" : len} is wrong (actual ${end - p})`);
      }
      return { n, gen: g, obj: new Stream(obj, b.subarray(p, end)) };
    }
    return { n, gen: g, obj };
  }

  private fromStm(stm: number, n: number): Obj {
    let s = this.stms.get(stm);
    if (!s) {
      const st = this.get(stm);
      if (!(st instanceof Stream)) return null;
      const data = decode(st, this), first = num(st.dict.get("First")), count = num(st.dict.get("N")), lx = new Lexer(data), offs = new Map<number, number>();
      for (let i = 0; i < count; i++) { const k = lx.next(), o = lx.next(); if (typeof k !== "number" || typeof o !== "number") break; if (!offs.has(k)) offs.set(k, o); }
      this.stms.set(stm, (s = { data, offs, first }));
    }
    const o = s.offs.get(n);
    return o === undefined ? null : parseObj(new Lexer(s.data, s.first + o));
  }

  private readXref() {
    const b = this.bytes, sx = lastIndexOf(b, "startxref", b.length - 9);
    if (sx < 0) throw new Error("no startxref");
    const lx = new Lexer(b, sx + 9);
    let off = num(lx.next() as Obj, -1);
    const seen = new Set<number>();
    let first = true;
    while (off >= 0 && !seen.has(off)) {
      seen.add(off);
      const t = new Lexer(b, off);
      t.ws();
      let trailer: Dict;
      if (indexOf(b, "xref", t.p, t.p + 4) === t.p) {
        t.p += 4;
        trailer = this.xrefTable(t);
        const xs = trailer.get("XRefStm");
        if (typeof xs === "number") this.xrefStream(xs);
      } else {
        const d = this.xrefStream(off);
        if (!d) throw new Error(`no xref at offset ${off}`);
        trailer = d;
      }
      if (first) for (const [k, v] of trailer) this.trailer.set(k, v);
      else for (const [k, v] of trailer) if (!this.trailer.has(k)) this.trailer.set(k, v);
      first = false;
      off = num(trailer.get("Prev"), -1);
    }
    for (const k of ["Prev", "XRefStm", "Type", "W", "Index", "Filter", "DecodeParms", "Length"]) this.trailer.delete(k);
    if (!this.trailer.has("Root")) throw new Error("trailer has no /Root");
  }
  private xrefTable(lx: Lexer): Dict {
    for (;;) {
      const t = lx.next();
      if (t instanceof Op && t.v === "trailer") { const d = parseObj(lx); return d instanceof Map ? d : new Map(); }
      if (typeof t !== "number") throw new Error("bad xref table");
      const count = lx.next();
      if (typeof count !== "number") throw new Error("bad xref subsection");
      for (let i = 0; i < count; i++) {
        const off = lx.next(), gen = lx.next(), k = lx.next();
        if (typeof off !== "number" || !(k instanceof Op)) throw new Error("bad xref entry");
        const n = t + i;
        if (!this.xref.has(n)) this.xref.set(n, k.v === "n" && off > 0 ? { t: 1, off, gen: num(gen as Obj) } : { t: 0 });
      }
    }
  }
  private xrefStream(off: number): Dict | undefined {
    const r = this.parseAt(off);
    if (!r || !(r.obj instanceof Stream) || !isName(r.obj.dict.get("Type"), "XRef")) return undefined;
    const d = r.obj.dict, data = decode(r.obj), w = arr(d.get("W")).map((x) => num(x)), idx = arr(d.get("Index")).map((x) => num(x));
    if (!idx.length) idx.push(0, num(d.get("Size")));
    const rowLen = w[0] + w[1] + w[2];
    let p = 0;
    const field = (len: number, def: number) => { if (!len) return def; let v = 0; for (let k = 0; k < len; k++) v = v * 256 + data[p++]; return v; };
    for (let s = 0; s < idx.length; s += 2)
      for (let i = 0; i < idx[s + 1] && p + rowLen <= data.length; i++) {
        const type = field(w[0], 1), f2 = field(w[1], 0), f3 = field(w[2], 0), n = idx[s] + i;
        if (this.xref.has(n)) continue;
        this.xref.set(n, type === 1 ? { t: 1, off: f2, gen: f3 } : type === 2 ? { t: 2, stm: f2, idx: f3 } : { t: 0 });
      }
    return d;
  }

  /** Rebuild the xref by scanning the whole file for "n g obj". */
  repair() {
    this.repaired = true;
    this.xref.clear(); this.cache.clear(); this.stms.clear(); this._pages = undefined;
    const b = this.bytes, s = latin1(b), re = /(\d+)[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+obj\b/g;
    for (let m; (m = re.exec(s)); ) this.xref.set(+m[1], { t: 1, off: m.index, gen: +m[2] });
    const trailers: Dict[] = [];
    for (let i = s.indexOf("trailer"); i >= 0; i = s.indexOf("trailer", i + 7)) { const d = parseObj(new Lexer(b, i + 7)); if (d instanceof Map) trailers.push(d); }
    for (const [n, e] of [...this.xref]) {
      if (e.t !== 1) continue;
      const r = this.parseAt(e.off, n);
      if (!(r?.obj instanceof Stream)) continue;
      const t = nm(r.obj.dict.get("Type"));
      if (t === "XRef") trailers.push(r.obj.dict);
      if (t === "ObjStm") { const lx = new Lexer(decode(r.obj)); for (let i = 0; i < num(r.obj.dict.get("N")); i++) { const k = lx.next(); lx.next(); if (typeof k === "number" && !this.xref.has(k)) this.xref.set(k, { t: 2, stm: n, idx: i }); } }
    }
    this.trailer = new Map();
    for (const t of trailers) for (const k of ["Root", "Info", "ID", "Encrypt"]) if (t.has(k)) this.trailer.set(k, t.get(k)!);
    if (!(this.r(this.trailer.get("Root")) instanceof Map) || !isName(this.d(this.trailer.get("Root"))?.get("Type"), "Catalog"))
      for (const n of this.xref.keys()) { const o = this.get(n); if (o instanceof Map && isName(o.get("Type"), "Catalog")) { this.trailer.set("Root", new Ref(n)); break; } }
  }

  /** Every page, in order. Inherited attributes (Resources, MediaBox, CropBox, Rotate) are copied onto each page. */
  pages(): Page[] {
    if (this._pages) return this._pages;
    const out: Page[] = [], seen = new Set<number>();
    const walk = (ref: Obj | undefined, inh: Dict, depth: number) => {
      if (ref instanceof Ref) { if (seen.has(ref.n)) return; seen.add(ref.n); }
      const node = this.r(ref);
      if (!(node instanceof Map) || depth > 64) return;
      const kids = this.r(node.get("Kids")), type = nm(node.get("Type"));
      if (type === "Pages" || (type !== "Page" && Array.isArray(kids))) {
        const next = new Map(inh);
        for (const k of INHERIT) if (node.has(k)) next.set(k, node.get(k)!);
        for (const k of arr(kids)) walk(k, next, depth + 1);
      } else {
        for (const [k, v] of inh) if (!node.has(k)) node.set(k, v);
        if (!this.r(node.get("MediaBox"))) node.set("MediaBox", [0, 0, 612, 792]);
        out.push({ ref: ref instanceof Ref ? ref : undefined, dict: node });
      }
    };
    walk(this.root.get("Pages"), new Map(), 0);
    if (!out.length) {
      this.warn("page tree empty or broken; pages found by scanning");
      for (const n of [...this.xref.keys()].sort((a, b) => a - b)) { const o = this.get(n); if (o instanceof Map && isName(o.get("Type"), "Page")) { if (!this.r(o.get("MediaBox"))) o.set("MediaBox", [0, 0, 612, 792]); out.push({ ref: new Ref(n), dict: o }); } }
    }
    return (this._pages = out);
  }

  /** A page box, normalized [x0 y0 x1 y1]. CropBox falls back to MediaBox; Bleed/Trim/Art fall back to CropBox. */
  box(p: Page, key: "MediaBox" | "CropBox" | "BleedBox" | "TrimBox" | "ArtBox" = "CropBox"): Box {
    const raw = this.a(p.dict.get(key)).map((x) => this.n(x));
    if (raw.length < 4) return key === "MediaBox" ? [0, 0, 612, 792] : this.box(p, key === "CropBox" ? "MediaBox" : "CropBox");
    const b: Box = [Math.min(raw[0], raw[2]), Math.min(raw[1], raw[3]), Math.max(raw[0], raw[2]), Math.max(raw[1], raw[3])];
    if (key === "MediaBox") return b;
    const m = this.box(p, "MediaBox");
    return [Math.max(b[0], m[0]), Math.max(b[1], m[1]), Math.min(b[2], m[2]), Math.min(b[3], m[3])];
  }
  rotation(p: Page) { return ((Math.round(this.n(p.dict.get("Rotate")) / 90) * 90) % 360 + 360) % 360; }
  /** The page's content streams, decoded and joined. */
  contents(p: Page): Uint8Array {
    const c = this.r(p.dict.get("Contents")), parts = (Array.isArray(c) ? c : [c]).map((x) => this.s(x)).filter((x): x is Stream => !!x);
    return concat(parts.flatMap((s, i) => (i ? [bin("\n"), decode(s, this)] : [decode(s, this)])));
  }
  resources(p: Page | Dict): Dict { return this.d((p instanceof Map ? p : p.dict).get("Resources")) ?? new Map(); }
}

/** Page ranges like "1-3,5,7-z", "z-1" (reversed), "r1" (last); empty = all. Returns 0-based indices. */
export function pageList(spec: string | undefined, count: number): number[] {
  const s = String(spec ?? "").trim().toLowerCase();
  if (!s || s === "all") return Array.from({ length: count }, (_, i) => i);
  const one = (t: string) => {
    const v = t === "z" ? count : t.startsWith("r") ? count + 1 - Number(t.slice(1)) : Number(t);
    if (!Number.isInteger(v) || v < 1 || v > count) throw new Error(`Page ${t} is out of range (1–${count})`);
    return v;
  };
  const out: number[] = [];
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(r?\d+|z)(?:-(r?\d+|z))?$/.exec(part);
    if (!m) throw new Error(`Can't read page range "${part}"`);
    const a = one(m[1]), b = m[2] ? one(m[2]) : a;
    for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) out.push(i - 1);
  }
  return out;
}
