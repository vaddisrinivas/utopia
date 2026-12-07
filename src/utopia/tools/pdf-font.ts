// Fonts for reading and writing text: standard encodings, glyph names → Unicode, ToUnicode / CID CMaps, glyph widths,
// and Helvetica/Courier metrics for laying out text in the 14 standard fonts.
import { decode, isName, Lexer, nm, Op, PStr, Stream, latin1, type Dict, type Obj, type PDF } from "./pdf-core";

// WinAnsi (cp1252) glyph names for codes 32–255 ("." = undefined), zipped with their Unicode to build the name table.
const WIN_NAMES = (
  "space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question " +
  "at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde . " +
  "Euro . quotesinglbase florin quotedblbase ellipsis dagger daggerdbl circumflex perthousand Scaron guilsinglleft OE . Zcaron . . quoteleft quoteright quotedblleft quotedblright bullet endash emdash tilde trademark scaron guilsinglright oe . zcaron Ydieresis " +
  "nbspace exclamdown cent sterling currency yen brokenbar section dieresis copyright ordfeminine guillemotleft logicalnot sfthyphen registered macron degree plusminus twosuperior threesuperior acute mu paragraph periodcentered cedilla onesuperior ordmasculine guillemotright onequarter onehalf threequarters questiondown " +
  "Agrave Aacute Acircumflex Atilde Adieresis Aring AE Ccedilla Egrave Eacute Ecircumflex Edieresis Igrave Iacute Icircumflex Idieresis Eth Ntilde Ograve Oacute Ocircumflex Otilde Odieresis multiply Oslash Ugrave Uacute Ucircumflex Udieresis Yacute Thorn germandbls " +
  "agrave aacute acircumflex atilde adieresis aring ae ccedilla egrave eacute ecircumflex edieresis igrave iacute icircumflex idieresis eth ntilde ograve oacute ocircumflex otilde odieresis divide oslash ugrave uacute ucircumflex udieresis yacute thorn ydieresis"
).split(" ");
const CP1252_HI = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ";
/** Unicode for WinAnsi codes. */
export const WIN: string[] = Array.from({ length: 256 }, (_, c) => (c < 32 ? "" : c < 127 ? String.fromCharCode(c) : c === 127 ? "" : c < 160 ? CP1252_HI[c - 128] : String.fromCharCode(c)));
const MAC_HI = "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";
const MAC: string[] = Array.from({ length: 256 }, (_, c) => (c < 128 ? WIN[c] : MAC_HI[c - 128] ?? ""));
const STD_HI = "A1 exclamdown A2 cent A3 sterling A4 fraction A5 yen A6 florin A7 section A8 currency A9 quotesingle AA quotedblleft AB guillemotleft AC guilsinglleft AD guilsinglright AE fi AF fl B1 endash B2 dagger B3 daggerdbl B4 periodcentered B6 paragraph B7 bullet B8 quotesinglbase B9 quotedblbase BA quotedblright BB guillemotright BC ellipsis BD perthousand BF questiondown C1 grave C2 acute C3 circumflex C4 tilde C5 macron C6 breve C7 dotaccent C8 dieresis CA ring CB cedilla CD hungarumlaut CE ogonek CF caron D0 emdash E1 AE E3 ordfeminine E8 Lslash E9 Oslash EA OE EB ordmasculine F1 ae F5 dotlessi F8 lslash F9 oslash FA oe FB germandbls".split(" ");
const EXTRA_NAMES = "fi ﬁ fl ﬂ ff ﬀ ffi ﬃ ffl ﬄ dotlessi ı Lslash Ł lslash ł fraction ⁄ minus − ring ˚ ogonek ˛ caron ˇ hungarumlaut ˝ breve ˘ dotaccent ˙ nonbreakingspace   middot · overscore ¯ quotesinglbase ‚ Delta ∆ Omega Ω mu1 µ pi π summation ∑ product ∏ radical √ infinity ∞ integral ∫ approxequal ≈ notequal ≠ lessequal ≤ greaterequal ≥ partialdiff ∂ lozenge ◊ apple  alpha α beta β gamma γ delta δ epsilon ε theta θ lambda λ sigma σ tau τ phi φ omega ω arrowright → arrowleft ← arrowup ↑ arrowdown ↓ checkmark ✓ trademarkserif ™ copyrightserif © registerdserif ® dotlessj ȷ commaaccent , uni00A0   Gamma Γ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Phi Φ Psi Ψ zeta ζ eta η iota ι kappa κ nu ν xi ξ omicron ο rho ρ upsilon υ chi χ psi ψ".split(" ");
const GLYPH = new Map<string, string>();
WIN_NAMES.forEach((n, i) => n !== "." && GLYPH.set(n, WIN[i + 32]));
GLYPH.set("nbspace", " "); GLYPH.set("sfthyphen", "­");
for (let i = 0; i < EXTRA_NAMES.length; i += 2) GLYPH.set(EXTRA_NAMES[i], EXTRA_NAMES[i + 1]);
const STD: string[] = WIN.slice(0, 128).map((c, i) => (i === 0x27 ? "’" : i === 0x60 ? "‘" : c)).concat(new Array(128).fill(""));
for (let i = 0; i < STD_HI.length; i += 2) STD[parseInt(STD_HI[i], 16)] = GLYPH.get(STD_HI[i + 1]) ?? "";
const STD_NAMES: string[] = [];
for (let i = 0; i < STD_HI.length; i += 2) STD_NAMES[parseInt(STD_HI[i], 16)] = STD_HI[i + 1];

/** Unicode for a glyph name (AGL subset, uniXXXX, uXXXX[XX], ligatures "f_i", suffixes ".sc"). */
export function glyphText(name: string): string {
  const g = GLYPH.get(name);
  if (g !== undefined) return g;
  let m = /^uni((?:[0-9A-F]{4})+)$/i.exec(name);
  if (m) return m[1].match(/.{4}/g)!.map((h) => String.fromCharCode(parseInt(h, 16))).join("");
  if ((m = /^u([0-9A-F]{4,6})$/i.exec(name))) return String.fromCodePoint(parseInt(m[1], 16));
  if (name.includes(".") && !name.startsWith(".")) return glyphText(name.slice(0, name.indexOf(".")));
  if (name.includes("_")) return name.split("_").map(glyphText).join("");
  if (name.length === 1) return name;
  return "";
}
const ENC: Record<string, string[]> = { WinAnsiEncoding: WIN, MacRomanEncoding: MAC, StandardEncoding: STD, PDFDocEncoding: WIN, MacExpertEncoding: STD };

// ---- standard font metrics (widths per 1000 em) for WinAnsi codes 32–126 and a Latin-1 approximation above.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELV_B = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const TIMES = [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541];
// 0x80–0xBF (Helvetica), then letters 0xC0–0xFF by their base letter.
const HI = [556, 0, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0, 0, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 0, 500, 667, 278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611];
const BASE = "AAAAAAÆCEEEEIIIIDNOOOOO×OUUUUYPsaaaaaaæceeeeiiiidnooooo÷ouuuuypy";
function stdWidth(table: number[], code: number, bold: boolean): number {
  if (code >= 32 && code <= 126) return table[code - 32];
  if (code >= 128 && code < 192) return HI[code - 128] || 556;
  if (code >= 192) {
    const b = BASE[code - 192];
    if (b === "Æ") return 1000; if (b === "æ") return bold ? 889 : 889; if (b === "×" || b === "÷") return 584;
    if (b === "s") return 611; if (b === "P") return 667; if (b === "p") return bold ? 611 : 556;
    return table[b.charCodeAt(0) - 32];
  }
  return 0;
}
export type StdFont = "Helvetica" | "Helvetica-Bold" | "Helvetica-Oblique" | "Helvetica-BoldOblique" | "Courier" | "Courier-Bold" | "Courier-Oblique" | "Times-Roman";
/** Width (per 1000 em) of a WinAnsi code in a standard font. */
export function stdCodeWidth(font: string, code: number): number {
  if (/Courier|Mono/i.test(font)) return 600;
  if (/Symbol|Dingbats/i.test(font)) return 500;
  const bold = /Bold|Black|Heavy/i.test(font);
  return stdWidth(/Times|Serif|Roman|Georgia|Garamond/i.test(font) && !/Sans/i.test(font) ? TIMES : bold ? HELV_B : HELV, code, bold);
}
const WIN_CODE = new Map<string, number>();
WIN.forEach((c, i) => c && !WIN_CODE.has(c) && WIN_CODE.set(c, i));
WIN_CODE.set(" ", 32);
/** Text → WinAnsi bytes (what the standard fonts can show); other characters become "?". */
export function winAnsi(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s.replace(/[‘’]/g, (c) => c).replace(/\t/g, "    ")) { const c = WIN_CODE.get(ch); out.push(c ?? (ch.charCodeAt(0) < 32 ? 32 : 63)); }
  return Uint8Array.from(out);
}
/** Width of text in a standard font, in points. */
export function textWidth(s: string, font: StdFont, size: number) { let w = 0; for (const c of winAnsi(s)) w += stdCodeWidth(font, c); return (w * size) / 1000; }
/** PDF string literal for text shown in a standard font. */
export const pdfText = (s: string) => "(" + latin1(winAnsi(s)).replace(/[\\()]/g, "\\$&") + ")";

// ---- CMaps
type Range = { lo: number; hi: number; len: number };
export type CMap = { space: Range[]; uni: Map<number, string>; cid?: Map<number, number>; cidRanges?: [number, number, number][] };
const be = (b: Uint8Array) => { let v = 0; for (const x of b) v = v * 256 + x; return v; };
const utf16 = (b: Uint8Array) => { let s = ""; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); return b.length === 1 ? String.fromCharCode(b[0]) : s; };
/** Parse a CMap program (ToUnicode or an embedded CID CMap). */
export function parseCMap(data: Uint8Array): CMap {
  const lx = new Lexer(data), cm: CMap = { space: [], uni: new Map() };
  const stack: Obj[] = [];
  for (;;) {
    const t = lx.next();
    if (t === undefined) break;
    if (!(t instanceof Op)) { stack.push(t); continue; }
    if (t.v === "[") { const a: Obj[] = []; for (let u = lx.next(); u !== undefined && !(u instanceof Op && u.v === "]"); u = lx.next()) if (!(u instanceof Op)) a.push(u); stack.push(a); continue; }
    const s = stack.splice(0);
    if (t.v === "endcodespacerange") for (let i = 0; i + 1 < s.length; i += 2) { const a = s[i], b = s[i + 1]; if (a instanceof PStr && b instanceof PStr) cm.space.push({ lo: be(a.b), hi: be(b.b), len: a.b.length }); }
    if (t.v === "endbfchar") for (let i = 0; i + 1 < s.length; i += 2) { const a = s[i], b = s[i + 1]; if (a instanceof PStr) cm.uni.set(be(a.b), b instanceof PStr ? utf16(b.b) : isName(b) ? glyphText(b.v) : ""); }
    if (t.v === "endbfrange")
      for (let i = 0; i + 2 < s.length; i += 3) {
        const a = s[i], b = s[i + 1], d = s[i + 2];
        if (!(a instanceof PStr) || !(b instanceof PStr)) continue;
        const lo = be(a.b), hi = Math.min(be(b.b), lo + 65535);
        if (Array.isArray(d)) d.forEach((x, k) => lo + k <= hi && x instanceof PStr && cm.uni.set(lo + k, utf16(x.b)));
        else if (d instanceof PStr) {
          const base = d.b.slice();
          for (let c = lo; c <= hi; c++) { cm.uni.set(c, utf16(base)); for (let k = base.length - 1; k >= 0 && ++base[k] === 256; k--) base[k] = 0; }
        }
      }
    if (t.v === "endcidchar") for (let i = 0; i + 1 < s.length; i += 2) { const a = s[i], b = s[i + 1]; if (a instanceof PStr && typeof b === "number") (cm.cid ??= new Map()).set(be(a.b), b); }
    if (t.v === "endcidrange") for (let i = 0; i + 2 < s.length; i += 3) { const a = s[i], b = s[i + 1], c = s[i + 2]; if (a instanceof PStr && b instanceof PStr && typeof c === "number") (cm.cidRanges ??= []).push([be(a.b), be(b.b), c]); }
  }
  return cm;
}
/** Split a string into character codes by codespace ranges (falls back to 1 byte). */
function splitCodes(b: Uint8Array, space: Range[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < b.length; ) {
    let hit = 0;
    for (const r of space) {
      if (i + r.len > b.length) continue;
      const v = be(b.subarray(i, i + r.len));
      if (v >= r.lo && v <= r.hi) { hit = r.len; break; }
    }
    const len = hit || (space.length ? Math.min(...space.map((r) => r.len)) : 1);
    out.push([be(b.subarray(i, i + len)), len]);
    i += len;
  }
  return out;
}

/** A font as the text extractor sees it: byte codes → Unicode text and advance widths. */
export class Font {
  base: string;
  type: string;
  cid: boolean;
  embedded: boolean;
  private enc: string[] = [];
  private toUni?: CMap;
  private cmap?: CMap;
  private uniCMap?: "ucs2" | "utf16";
  private widths = new Map<number, number>();
  private dw = 1000;
  private std: string;
  bold: boolean;
  italic: boolean;
  serif: boolean;
  mono: boolean;

  constructor(readonly pdf: PDF, readonly dict: Dict) {
    this.base = (nm(dict.get("BaseFont")) ?? nm(dict.get("Name")) ?? "").replace(/^[A-Z]{6}\+/, "");
    this.type = nm(dict.get("Subtype")) ?? "Type1";
    this.cid = this.type === "Type0";
    const desc = this.cid ? pdf.d(pdf.a(dict.get("DescendantFonts"))[0]) : undefined;
    const fd = pdf.d((desc ?? dict).get("FontDescriptor"));
    this.embedded = !!fd && ["FontFile", "FontFile2", "FontFile3"].some((k) => fd.has(k));
    const flags = pdf.n(fd?.get("Flags"));
    const n = (this.base + " " + (nm(fd?.get("FontFamily")) ?? "")).toLowerCase();
    this.bold = /bold|black|heavy|semibold|demi/.test(n) || pdf.n(fd?.get("FontWeight")) >= 600;
    this.italic = /italic|oblique/.test(n) || (flags & 64) !== 0;
    this.mono = /courier|mono|consol|menlo/.test(n) || (flags & 1) !== 0;
    this.serif = !this.mono && (/times|serif|roman|georgia|garamond|minion|cambria|book/.test(n) && !/sans/.test(n) || ((flags & 2) !== 0 && !/sans|arial|helv/.test(n)));
    this.std = this.base;
    const tu = pdf.s(dict.get("ToUnicode"));
    if (tu) try { this.toUni = parseCMap(decode(tu, pdf)); } catch { /* ignore broken ToUnicode */ }
    if (this.cid) {
      const e = pdf.r(dict.get("Encoding"));
      if (e instanceof Stream) this.cmap = parseCMap(decode(e, pdf));
      else { const en = nm(e) ?? "Identity-H"; if (/^Uni.*UCS2/.test(en)) this.uniCMap = "ucs2"; else if (/^Uni.*UTF16/.test(en)) this.uniCMap = "utf16"; }
      this.dw = pdf.n(desc?.get("DW"), 1000);
      const w = pdf.a(desc?.get("W"));
      for (let i = 0; i < w.length; ) {
        const a = pdf.n(w[i]), b = pdf.r(w[i + 1]);
        if (Array.isArray(b)) { b.forEach((x, k) => this.widths.set(a + k, pdf.n(x))); i += 2; }
        else { const hi = pdf.n(b), v = pdf.n(w[i + 2]); for (let c = a; c <= hi && c - a < 65536; c++) this.widths.set(c, v); i += 3; }
      }
    } else {
      const fc = pdf.n(dict.get("FirstChar")), ws = pdf.a(dict.get("Widths"));
      ws.forEach((x, k) => this.widths.set(fc + k, pdf.n(x)));
      if (this.type === "Type3") { const m = pdf.a(dict.get("FontMatrix")).map((x) => pdf.n(x)); const sc = (m[0] || 0.001) * 1000; for (const [k, v] of this.widths) this.widths.set(k, v * sc); }
      const e = pdf.r(dict.get("Encoding"));
      const symbolic = (flags & 4) !== 0 && !(flags & 32);
      let base = ENC[nm(e) ?? nm(pdf.d(e)?.get("BaseEncoding")) ?? ""];
      if (!base) base = this.builtin(fd) ?? (/Symbol/.test(this.base) ? MAC : symbolic && this.type === "TrueType" ? WIN : this.type === "TrueType" ? WIN : STD);
      this.enc = base.slice();
      const diffs = pdf.a(pdf.d(e)?.get("Differences"));
      let code = 0;
      for (const d of diffs) { const v = pdf.r(d); if (typeof v === "number") code = v; else if (isName(v)) this.enc[code++] = glyphText(v.v) || (/^(g|cid|glyph)\d+$/.test(v.v) ? "" : ""); }
    }
  }
  /** Encoding built into an embedded Type 1 font program ("dup 65 /A put"). */
  private builtin(fd?: Dict): string[] | undefined {
    const ff = this.pdf.s(fd?.get("FontFile"));
    if (!ff) return undefined;
    const head = latin1(decode(ff, this.pdf).subarray(0, 65536));
    if (/\/Encoding\s+StandardEncoding/.test(head)) return STD;
    const out: string[] = new Array(256).fill("");
    let any = false;
    for (const m of head.matchAll(/dup\s+(\d+)\s*\/([^\s/]+)\s+put/g)) { out[+m[1] & 255] = glyphText(m[2]); any = true; }
    return any ? out : undefined;
  }
  /** Character codes in a shown string: [code, byte length]. */
  codes(b: Uint8Array): [number, number][] {
    if (!this.cid) return Array.from(b, (c) => [c, 1] as [number, number]);
    if (this.cmap?.space.length) return splitCodes(b, this.cmap.space);
    if (this.uniCMap === "utf16") { const out: [number, number][] = []; for (let i = 0; i + 1 < b.length; ) { const hi = (b[i] << 8) | b[i + 1], len = hi >= 0xd800 && hi < 0xdc00 ? 4 : 2; out.push([be(b.subarray(i, i + len)), len]); i += len; } return out; }
    return this.toUni?.space.length ? splitCodes(b, this.toUni.space) : Array.from({ length: b.length >> 1 }, (_, i) => [(b[2 * i] << 8) | b[2 * i + 1], 2] as [number, number]);
  }
  private cidOf(code: number) {
    if (!this.cmap) return code;
    const c = this.cmap.cid?.get(code);
    if (c !== undefined) return c;
    for (const [lo, hi, base] of this.cmap.cidRanges ?? []) if (code >= lo && code <= hi) return base + code - lo;
    return 0;
  }
  text(code: number): string {
    const u = this.toUni?.uni.get(code);
    if (u !== undefined) return u;
    if (this.uniCMap === "ucs2") return String.fromCharCode(code);
    if (this.uniCMap === "utf16") return code > 0xffff ? String.fromCharCode(code >> 16, code & 0xffff) : String.fromCharCode(code);
    if (this.cid) return "";
    return this.enc[code] ?? "";
  }
  /** Advance width (per 1000 em) of a code. */
  width(code: number): number {
    const key = this.cid ? this.cidOf(code) : code, w = this.widths.get(key);
    if (w !== undefined && (w > 0 || this.widths.size > 0)) return w;
    if (this.cid) return this.dw;
    const ch = this.text(code), c = WIN_CODE.get(ch);
    return stdCodeWidth(this.std, c ?? code) || 500;
  }
}

const fonts = new WeakMap<Dict, Font>();
export function fontOf(pdf: PDF, d: Dict): Font { let f = fonts.get(d); if (!f) fonts.set(d, (f = new Font(pdf, d))); return f; }
