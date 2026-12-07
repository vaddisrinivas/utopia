// Content streams: parse/serialize operators, and an interpreter for graphics state, paths, images and text
// (positions of every glyph). Text extraction groups glyphs into lines. Shadings/patterns are reported, not painted.
import { apply, bin, concat, decode, IDENT, isName, Lexer, mul, nm, Op, parseObj, PStr, ser, Stream, type Box, type Dict, type Mat, type Obj, type Page, type PDF } from "./pdf-core";
import { fontOf, type Font } from "./pdf-font";

export type COp = { op: string; args: Obj[] };

// ---- parse / write
const COMPS: Record<string, number> = { G: 1, DeviceGray: 1, RGB: 3, DeviceRGB: 3, CMYK: 4, DeviceCMYK: 4, I: 1, Indexed: 1 };
export function parseContent(data: Uint8Array): COp[] {
  const lx = new Lexer(data), out: COp[] = [];
  let args: Obj[] = [];
  for (;;) {
    const t = lx.next();
    if (t === undefined) break;
    if (!(t instanceof Op)) { args.push(t); continue; }
    if (t.v === "[" || t.v === "<<") { args.push(parseObj(lx, t, false)); continue; }
    if (t.v === "]" || t.v === ">>" || t.v === "{" || t.v === "}") continue;
    if (t.v === "BI") { out.push(inlineImage(lx)); args = []; continue; }
    out.push({ op: t.v, args });
    args = [];
  }
  return out;
}
function inlineImage(lx: Lexer): COp {
  const d: Dict = new Map();
  for (;;) {
    const k = lx.next();
    if (k === undefined || (k instanceof Op && k.v === "ID")) break;
    if (isName(k)) d.set(k.v, parseObj(lx, lx.next(), false));
  }
  const b = lx.b, start = lx.p + 1;
  const w = num(d.get("W") ?? d.get("Width")), h = num(d.get("H") ?? d.get("Height")), bpc = d.get("IM") || d.get("ImageMask") ? 1 : num(d.get("BPC") ?? d.get("BitsPerComponent"), 8);
  const cs = d.get("CS") ?? d.get("ColorSpace"), comps = isName(cs) ? COMPS[cs.v] ?? 1 : Array.isArray(cs) ? 1 : 1;
  let end = -1;
  if (!(d.get("F") ?? d.get("Filter"))) { const len = h * Math.ceil((w * bpc * comps) / 8), q = new Lexer(b, start + len); q.ws(); if (b[q.p] === 69 && b[q.p + 1] === 73) end = start + len; }
  if (end < 0) for (let i = start; i < b.length - 1; i++) if (b[i] === 69 && b[i + 1] === 73 && (i === start || b[i - 1] <= 32) && (i + 2 >= b.length || b[i + 2] <= 32)) { end = i; break; }
  if (end < 0) end = b.length;
  const data = b.subarray(start, end);
  lx.p = Math.min(b.length, end + 2);
  return { op: "BI", args: [d, new PStr(data)] };
}
const num = (o: Obj | undefined, d = 0) => (typeof o === "number" ? o : d);
export function writeContent(ops: COp[]): Uint8Array {
  const parts: Uint8Array[] = [];
  let line = "";
  for (const o of ops) {
    if (o.op === "BI") {
      const [d, data] = o.args as [Dict, PStr];
      let s = "BI";
      for (const [k, v] of d) s += ` /${k} ${ser(v)}`;
      parts.push(bin(line + s + " ID "), data.b, bin("\nEI\n"));
      line = "";
      continue;
    }
    line += (o.args.length ? o.args.map((a) => ser(a)).join(" ") + " " : "") + o.op + "\n";
    if (line.length > 65536) parts.push(bin(line)), (line = "");
  }
  parts.push(bin(line));
  return concat(parts);
}

// ---- colours
export type RGB = [number, number, number];
export type CS = { kind: string; n: number; base?: CS; lookup?: Uint8Array; hival?: number; name?: string };
const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const cmyk2rgb = (c: number, m: number, y: number, k: number): RGB => [clamp((1 - c) * (1 - k)), clamp((1 - m) * (1 - k)), clamp((1 - y) * (1 - k))];
/** Resolve a colour space (name or array) against resources. */
export function colorSpace(pdf: PDF, o: Obj | undefined, res?: Dict, depth = 0): CS {
  let v = pdf.r(o);
  if (isName(v) && !["DeviceGray", "DeviceRGB", "DeviceCMYK", "Pattern", "G", "RGB", "CMYK"].includes(v.v)) { const named = pdf.d(res?.get("ColorSpace"))?.get(v.v); if (named !== undefined && depth < 8) return colorSpace(pdf, named, res, depth + 1); }
  if (isName(v)) { const k = { G: "DeviceGray", RGB: "DeviceRGB", CMYK: "DeviceCMYK" }[v.v] ?? v.v; return { kind: k, n: k === "DeviceRGB" ? 3 : k === "DeviceCMYK" ? 4 : 1 }; }
  if (!Array.isArray(v) || !v.length) return { kind: "DeviceGray", n: 1 };
  const k = nm(pdf.r(v[0])) ?? "";
  if (k === "ICCBased") { const n = pdf.n(pdf.s(v[1])?.dict.get("N"), 3); return { kind: "ICCBased", n, base: { kind: n === 4 ? "DeviceCMYK" : n === 1 ? "DeviceGray" : "DeviceRGB", n } }; }
  if (k === "CalRGB" || k === "Lab") return { kind: k, n: 3 };
  if (k === "CalGray") return { kind: k, n: 1 };
  if (k === "Indexed" || k === "I") {
    const base = colorSpace(pdf, v[1], res, depth + 1), lk = pdf.r(v[3]);
    return { kind: "Indexed", n: 1, base, hival: pdf.n(v[2]), lookup: lk instanceof PStr ? lk.b : lk instanceof Stream ? decode(lk, pdf) : new Uint8Array(0) };
  }
  if (k === "Separation") return { kind: k, n: 1, name: nm(pdf.r(v[1])), base: colorSpace(pdf, v[2], res, depth + 1) };
  if (k === "DeviceN") return { kind: k, n: pdf.a(v[1]).length || 1, base: colorSpace(pdf, v[2], res, depth + 1) };
  if (k === "Pattern") return { kind: "Pattern", n: 0, base: v[1] ? colorSpace(pdf, v[1], res, depth + 1) : undefined };
  return { kind: k || "DeviceGray", n: 1 };
}
/** Approximate sRGB for components in a colour space (tint transforms approximated as ink coverage). */
export function toRGB(cs: CS, c: number[]): RGB {
  switch (cs.kind) {
    case "DeviceGray": case "CalGray": { const g = clamp(c[0] ?? 0); return [g, g, g]; }
    case "DeviceRGB": case "CalRGB": return [clamp(c[0] ?? 0), clamp(c[1] ?? 0), clamp(c[2] ?? 0)];
    case "Lab": { const L = (c[0] ?? 0) / 100; return [clamp(L + (c[1] ?? 0) / 300), clamp(L), clamp(L - (c[2] ?? 0) / 300)]; }
    case "DeviceCMYK": return cmyk2rgb(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, c[3] ?? 1);
    case "ICCBased": return toRGB(cs.base!, c);
    case "Indexed": {
      const b = cs.base!, i = Math.max(0, Math.min(cs.hival ?? 0, Math.round(c[0] ?? 0))) * b.n;
      return toRGB(b, Array.from({ length: b.n }, (_, k) => (cs.lookup?.[i + k] ?? 0) / 255));
    }
    case "Separation": case "DeviceN": { const t = Math.max(...c.map(clamp), 0); if (cs.name === "None") return [1, 1, 1]; const g = 1 - t; return [g, g, g]; }
    default: return [0.5, 0.5, 0.5];
  }
}

// ---- interpreter
export type Seg = { t: "M" | "L" | "C" | "Z"; p: number[] };
export type State = {
  ctm: Mat; fillCS: CS; strokeCS: CS; fill: RGB; stroke: RGB; fillAlpha: number; strokeAlpha: number; lw: number; dash: number[]; cap: number; join: number;
  font?: Font; fontRes?: string; fs: number; tc: number; tw: number; th: number; tl: number; rise: number; tr: number;
};
export type Glyph = { s: string; code: number; len: number; k: number; x: number; y: number; w: number; size: number; font: Font; vis: boolean; color: RGB; m: Mat; tx: number; space: boolean };
export type Painter = {
  /** each text-showing operator, with its glyphs (op index into `ops`) */
  show?(glyphs: Glyph[], st: State, ops: COp[], i: number): void;
  paint?(path: Seg[], fill: boolean, stroke: boolean, evenOdd: boolean, st: State): void;
  clip?(path: Seg[], evenOdd: boolean, st: State): void;
  image?(img: { stream?: Stream; dict: Dict; data?: Uint8Array; name?: string }, st: State, ops: COp[], i: number, res: Dict): void;
  shading?(st: State): void;
  save?(): void;
  restore?(): void;
};
const DEFAULT = (ctm: Mat): State => ({ ctm, fillCS: { kind: "DeviceGray", n: 1 }, strokeCS: { kind: "DeviceGray", n: 1 }, fill: [0, 0, 0], stroke: [0, 0, 0], fillAlpha: 1, strokeAlpha: 1, lw: 1, dash: [], cap: 0, join: 0, fs: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, tr: 0 });

/** Run a content stream through `p`. Form XObjects recurse (depth-limited). */
export function interpret(pdf: PDF, ops: COp[], res: Dict, ctm: Mat, p: Painter, depth = 0, start?: State) {
  let st: State = start ? { ...start, ctm } : DEFAULT(ctm);
  const stack: State[] = [];
  let tm: Mat = IDENT, tlm: Mat = IDENT, path: Seg[] = [], cx = 0, cy = 0, pendingClip: boolean | undefined;
  const pt = (x: number, y: number) => apply(st.ctm, x, y);
  const res_ = (cat: string, name: Obj) => (isName(name) ? pdf.r(pdf.d(res.get(cat))?.get(name.v)) : null);
  const setColor = (fill: boolean, args: Obj[]) => {
    const cs = fill ? st.fillCS : st.strokeCS, c = args.filter((a): a is number => typeof a === "number");
    const rgb = cs.kind === "Pattern" ? (cs.base && c.length ? toRGB(cs.base, c) : ([0.5, 0.5, 0.5] as RGB)) : toRGB(cs, c);
    if (fill) st.fill = rgb; else st.stroke = rgb;
  };
  const showText = (s: Obj, ops2: COp[], i: number, adj?: Obj[]) => {
    const f = st.font, glyphs: Glyph[] = [];
    if (!f) return;
    const items = adj ?? [s];
    for (const it of items) {
      if (typeof it === "number") { tm = mul([1, 0, 0, 1, (-it / 1000) * st.fs * st.th, 0], tm); continue; }
      if (!(it instanceof PStr)) continue;
      for (const [code, len] of f.codes(it.b)) {
        const w0 = f.width(code) / 1000, m = mul([st.fs * st.th, 0, 0, st.fs, 0, st.rise], mul(tm, st.ctm));
        const space = len === 1 && code === 32, tx = (w0 * st.fs + st.tc + (space ? st.tw : 0)) * st.th;
        glyphs.push({ s: f.text(code), code, len, k: st.fs * st.th, x: m[4], y: m[5], w: Math.hypot(m[0], m[1]) * w0, size: Math.hypot(m[2], m[3]), font: f, vis: st.tr !== 3 && st.tr !== 7, color: st.fill, m, tx, space });
        tm = mul([1, 0, 0, 1, tx, 0], tm);
      }
    }
    p.show?.(glyphs, st, ops2, i);
  };
  const paint = (fill: boolean, stroke: boolean, eo = false) => {
    if (pendingClip !== undefined) p.clip?.(path, pendingClip, st);
    if (fill || stroke) p.paint?.(path, fill, stroke, eo, st);
    pendingClip = undefined;
    path = [];
  };
  for (let i = 0; i < ops.length; i++) {
    const { op, args } = ops[i], a = args.map((x) => (typeof x === "number" ? x : 0));
    switch (op) {
      case "q": stack.push({ ...st }); p.save?.(); break;
      case "Q": if (stack.length) { st = stack.pop()!; p.restore?.(); } break;
      case "cm": st.ctm = mul(a.slice(0, 6) as Mat, st.ctm); break;
      case "w": st.lw = a[0]; break;
      case "J": st.cap = a[0]; break;
      case "j": st.join = a[0]; break;
      case "d": st.dash = Array.isArray(args[0]) ? args[0].map((x) => num(x)) : []; break;
      case "gs": {
        const g = pdf.d(res_("ExtGState", args[0]));
        if (!g) break;
        if (typeof g.get("CA") === "number") st.strokeAlpha = num(g.get("CA"));
        if (typeof g.get("ca") === "number") st.fillAlpha = num(g.get("ca"));
        if (typeof g.get("LW") === "number") st.lw = num(g.get("LW"));
        const f = pdf.a(g.get("Font"));
        if (f.length === 2) { const fd = pdf.d(f[0]); if (fd) (st.font = fontOf(pdf, fd)), (st.fs = pdf.n(f[1])); }
        break;
      }
      case "m": [cx, cy] = [a[0], a[1]]; path.push({ t: "M", p: pt(a[0], a[1]) }); break;
      case "l": [cx, cy] = [a[0], a[1]]; path.push({ t: "L", p: pt(a[0], a[1]) }); break;
      case "c": path.push({ t: "C", p: [...pt(a[0], a[1]), ...pt(a[2], a[3]), ...pt(a[4], a[5])] }); [cx, cy] = [a[4], a[5]]; break;
      case "v": path.push({ t: "C", p: [...pt(cx, cy), ...pt(a[0], a[1]), ...pt(a[2], a[3])] }); [cx, cy] = [a[2], a[3]]; break;
      case "y": path.push({ t: "C", p: [...pt(a[0], a[1]), ...pt(a[2], a[3]), ...pt(a[2], a[3])] }); [cx, cy] = [a[2], a[3]]; break;
      case "h": path.push({ t: "Z", p: [] }); break;
      case "re": { const [x, y, w, h] = a; path.push({ t: "M", p: pt(x, y) }, { t: "L", p: pt(x + w, y) }, { t: "L", p: pt(x + w, y + h) }, { t: "L", p: pt(x, y + h) }, { t: "Z", p: [] }); [cx, cy] = [x, y]; break; }
      case "S": paint(false, true); break;
      case "s": path.push({ t: "Z", p: [] }); paint(false, true); break;
      case "f": case "F": paint(true, false); break;
      case "f*": paint(true, false, true); break;
      case "B": paint(true, true); break;
      case "B*": paint(true, true, true); break;
      case "b": path.push({ t: "Z", p: [] }); paint(true, true); break;
      case "b*": path.push({ t: "Z", p: [] }); paint(true, true, true); break;
      case "n": paint(false, false); break;
      case "W": pendingClip = false; break;
      case "W*": pendingClip = true; break;
      case "CS": st.strokeCS = colorSpace(pdf, args[0], res); st.stroke = toRGB(st.strokeCS, st.strokeCS.kind === "DeviceCMYK" ? [0, 0, 0, 1] : [0]); break;
      case "cs": st.fillCS = colorSpace(pdf, args[0], res); st.fill = toRGB(st.fillCS, st.fillCS.kind === "DeviceCMYK" ? [0, 0, 0, 1] : [0]); break;
      case "SC": case "SCN": setColor(false, args); break;
      case "sc": case "scn": setColor(true, args); break;
      case "G": st.strokeCS = { kind: "DeviceGray", n: 1 }; setColor(false, args); break;
      case "g": st.fillCS = { kind: "DeviceGray", n: 1 }; setColor(true, args); break;
      case "RG": st.strokeCS = { kind: "DeviceRGB", n: 3 }; setColor(false, args); break;
      case "rg": st.fillCS = { kind: "DeviceRGB", n: 3 }; setColor(true, args); break;
      case "K": st.strokeCS = { kind: "DeviceCMYK", n: 4 }; setColor(false, args); break;
      case "k": st.fillCS = { kind: "DeviceCMYK", n: 4 }; setColor(true, args); break;
      case "sh": p.shading?.(st); break;
      case "BT": tm = tlm = IDENT; break;
      case "Tf": { const fd = pdf.d(res_("Font", args[0])); st.font = fd ? fontOf(pdf, fd) : undefined; st.fontRes = nm(args[0]); st.fs = a[1]; break; }
      case "Tc": st.tc = a[0]; break;
      case "Tw": st.tw = a[0]; break;
      case "Tz": st.th = a[0] / 100; break;
      case "TL": st.tl = a[0]; break;
      case "Ts": st.rise = a[0]; break;
      case "Tr": st.tr = a[0]; break;
      case "Td": tm = tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); break;
      case "TD": st.tl = -a[1]; tm = tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); break;
      case "Tm": tm = tlm = a.slice(0, 6) as Mat; break;
      case "T*": tm = tlm = mul([1, 0, 0, 1, 0, -st.tl], tlm); break;
      case "Tj": showText(args[0], ops, i); break;
      case "TJ": showText(null, ops, i, Array.isArray(args[0]) ? args[0] : []); break;
      case "'": tm = tlm = mul([1, 0, 0, 1, 0, -st.tl], tlm); showText(args[0], ops, i); break;
      case '"': st.tw = a[0]; st.tc = a[1]; tm = tlm = mul([1, 0, 0, 1, 0, -st.tl], tlm); showText(args[2], ops, i); break;
      case "BI": p.image?.({ dict: args[0] as Dict, data: (args[1] as PStr).b }, st, ops, i, res); break;
      case "Do": {
        const x = res_("XObject", args[0]);
        if (!(x instanceof Stream)) break;
        const sub = nm(x.dict.get("Subtype"));
        if (sub === "Image") p.image?.({ stream: x, dict: x.dict, name: nm(args[0]) }, st, ops, i, res);
        else if (sub === "Form" && depth < 12) {
          const m = pdf.a(x.dict.get("Matrix")).map((v) => pdf.n(v));
          p.save?.();
          const fres = pdf.d(x.dict.get("Resources")) ?? res, fctm = mul(m.length === 6 ? (m as Mat) : IDENT, st.ctm);
          const bb = pdf.a(x.dict.get("BBox")).map((v) => pdf.n(v));
          if (bb.length === 4 && p.clip) { const c = (u: number, v: number) => apply(fctm, u, v); p.clip([{ t: "M", p: c(bb[0], bb[1]) }, { t: "L", p: c(bb[2], bb[1]) }, { t: "L", p: c(bb[2], bb[3]) }, { t: "L", p: c(bb[0], bb[3]) }, { t: "Z", p: [] }], false, st); }
          interpret(pdf, formOps(pdf, x), fres, fctm, p, depth + 1, st);
          p.restore?.();
        }
        break;
      }
    }
  }
}
const formCache = new WeakMap<Stream, COp[]>(), formBack = new WeakMap<COp[], Stream>();
export function formOps(pdf: PDF, s: Stream): COp[] { let o = formCache.get(s); if (!o) { formCache.set(s, (o = parseContent(decode(s, pdf)))); formBack.set(o, s); } return o; }
/** The form XObject a parsed operator list came from (undefined for page content). */
export const formOf = (ops: COp[]) => formBack.get(ops);

/** Matrix from page space to its displayed orientation (origin bottom-left of the visible box, y up), and the displayed size. */
export function display(pdf: PDF, page: Page): { m: Mat; w: number; h: number; box: Box } {
  const box = pdf.box(page), rot = pdf.rotation(page), bw = box[2] - box[0], bh = box[3] - box[1];
  const r: Mat = rot === 90 ? [0, -1, 1, 0, 0, bw] : rot === 180 ? [-1, 0, 0, -1, bw, bh] : rot === 270 ? [0, 1, -1, 0, bh, 0] : IDENT;
  return { m: mul([1, 0, 0, 1, -box[0], -box[1]], r), w: rot % 180 ? bh : bw, h: rot % 180 ? bw : bh, box };
}

/** Every glyph shown inside the page's visible box, in display coordinates (y up). */
export function pageGlyphs(pdf: PDF, page: Page): Glyph[] {
  const out: Glyph[] = [], d = display(pdf, page), inside = (g: Glyph) => g.x + g.w / 2 >= -1 && g.x + g.w / 2 <= d.w + 1 && g.y >= -1 && g.y <= d.h + 1;
  interpret(pdf, parseContent(pdf.contents(page)), pdf.resources(page), d.m, { show: (g) => out.push(...g.filter(inside)) });
  return out;
}

/** A text line; x0, x1, y and xs (each glyph's x) are in the line's own reading frame (rotated text is turned upright). */
export type Line = { x0: number; x1: number; y: number; size: number; text: string; glyphs: Glyph[]; xs: number[] };
const isWs = (s: string) => !s || /^\s+$/.test(s);
const unit = (g: Glyph) => { const l = Math.hypot(g.m[0], g.m[1]) || 1; return [g.m[0] / l, g.m[1] / l]; };
/** Whether a word space belongs between two glyphs of a line (gap measured along the writing direction). */
export const needsSpace = (prev: Glyph, g: Glyph) => { const [ux, uy] = unit(prev); return !isWs(prev.s) && !isWs(g.s) && (g.x - prev.x) * ux + (g.y - prev.y) * uy - prev.w > Math.max(g.size, 1) * 0.18; };
/** Group glyphs into lines (top to bottom), inserting spaces at gaps. Each writing direction is read separately, the most common first. */
export function textLines(glyphs: Glyph[]): Line[] {
  const groups = new Map<number, Glyph[]>();
  for (const g of glyphs) {
    if (!g.vis || !g.s) continue;
    const a = Math.round((Math.atan2(g.m[1], g.m[0]) * 180) / Math.PI), k = [...groups.keys()].find((x) => Math.abs(x - a) <= 2) ?? a;
    groups.set(k, [...(groups.get(k) ?? []), g]);
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length).flatMap(([deg, gs]) => linesAlong(gs, (deg * Math.PI) / 180));
}
function linesAlong(glyphs: Glyph[], angle: number): Line[] {
  const c = Math.cos(angle), s = Math.sin(angle), X = new Map<Glyph, number>(), Y = new Map<Glyph, number>();
  for (const g of glyphs) { X.set(g, g.x * c + g.y * s); Y.set(g, g.y * c - g.x * s); }
  const x = (g: Glyph) => X.get(g)!, y = (g: Glyph) => Y.get(g)!;
  const runs: Glyph[][] = [];
  let cur: Glyph[] | undefined, last: Glyph | undefined;
  for (const g of glyphs) {
    const sz = Math.max(g.size, 1);
    if (cur && last && Math.abs(y(g) - y(last)) < sz * 0.5 && x(g) > x(last) - sz * 0.5 && x(g) - (x(last) + last.w) < sz * 6) cur.push(g);
    else runs.push((cur = [g]));
    last = g;
  }
  const lines: { y: number; size: number; runs: Glyph[][] }[] = [];
  for (const r of runs.sort((a, b) => y(b[0]) - y(a[0]))) {
    const size = Math.max(...r.map((g) => g.size), 1), l = lines.find((l) => Math.abs(l.y - y(r[0])) < Math.min(size, l.size) * 0.4);
    if (l) { l.runs.push(r); l.size = Math.max(l.size, size); } else lines.push({ y: y(r[0]), size, runs: [r] });
  }
  return lines.sort((a, b) => b.y - a.y).map((l) => {
    const gs = l.runs.sort((a, b) => x(a[0]) - x(b[0])).flat();
    let text = "", prev: Glyph | undefined;
    for (const g of gs) {
      if (prev && needsSpace(prev, g)) text += " ";
      text += g.s;
      prev = g;
    }
    const xs = gs.map(x);
    return { x0: Math.min(...xs), x1: Math.max(...gs.map((g) => x(g) + g.w)), y: l.y, size: l.size, text: text.replace(/\s+$/, "").replace(/\u00a0/g, " "), glyphs: gs, xs };
  }).filter((l) => l.text.trim());
}
/** Plain text of a page (one line per text line). */
export const pageText = (pdf: PDF, page: Page) => textLines(pageGlyphs(pdf, page)).map((l) => l.text).join("\n");
/** Text laid out on a character grid, keeping columns and blank-line gaps. */
export function layoutText(lines: Line[]): string {
  if (!lines.length) return "";
  const ws = lines.flatMap((l) => l.glyphs.filter((g) => g.w > 0 && !isWs(g.s)).map((g) => g.w)).sort((a, b) => a - b);
  const cw = Math.max(ws[ws.length >> 1] ?? 5, 1), minX = Math.min(...lines.map((l) => l.x0)), out: string[] = [];
  let prevY: number | undefined, lh = lines[0].size * 1.2;
  for (const l of lines) {
    if (prevY !== undefined) { const gap = prevY - l.y; if (gap > lh * 1.7) out.push(...new Array(Math.min(3, Math.round(gap / lh) - 1)).fill("")); lh = Math.max(l.size * 1.1, Math.min(gap, l.size * 2)); }
    let s = "", prev: Glyph | undefined;
    let px = 0;
    l.glyphs.forEach((g, k) => {
      const gx = l.xs[k], col = Math.round((gx - minX) / cw);
      if (prev && !isWs(g.s) && gx - (px + prev.w) > Math.max(g.size, 1) * 0.18 && !s.endsWith(" ")) s += " ";
      if (col > s.length + 1 && (!prev || gx - (px + prev.w) > cw * 1.5)) s = s.padEnd(col, " ");
      s += g.s;
      prev = g; px = gx;
    });
    out.push(s.replace(/\s+$/, ""));
    prevY = l.y;
  }
  return out.join("\n");
}
