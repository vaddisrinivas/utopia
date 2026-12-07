// Font file reader: TTF/OTF, TTC collections, WOFF (zlib) and WOFF2 (brotli). Reads tables, never renders.
import { unzlibSync } from "fflate";
import { file, unb64, type Bytes, type Tool } from "./kit";
import { fil, N, T } from "./devutil-lib";
import { unbrotli } from "./files-media-brotli";
import { blockOf } from "./devutil-text";
import { FONT_TTC, FONT_TTF, FONT_VAR, FONT_WOFF, FONT_WOFF2 } from "./devutil-fixtures";

type Face = { container: string; tables: Map<string, Uint8Array> };
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const fixed = (v: DataView, o: number) => Math.round((v.getInt32(o) / 65536) * 1000) / 1000;

function sfnt(b: Uint8Array, at: number, container: string): Face {
  const v = dv(b), n = v.getUint16(at + 4), tables = new Map<string, Uint8Array>();
  for (let k = 0; k < n; k++) { const r = at + 12 + k * 16, off = v.getUint32(r + 8), len = v.getUint32(r + 12); if (off + len > b.length) throw new Error("Truncated font file"); tables.set(tag(b, r), b.subarray(off, off + len)); }
  return { container, tables };
}
function woff(b: Uint8Array): Face {
  const v = dv(b), n = v.getUint16(12), tables = new Map<string, Uint8Array>();
  for (let k = 0; k < n; k++) {
    const r = 44 + k * 20, off = v.getUint32(r + 4), comp = v.getUint32(r + 8), orig = v.getUint32(r + 12), raw = b.subarray(off, off + comp);
    tables.set(tag(b, r), comp < orig ? unzlibSync(raw) : raw);
  }
  return { container: "WOFF", tables };
}
const W2TAGS = "cmap,head,hhea,hmtx,maxp,name,OS/2,post,cvt ,fpgm,glyf,loca,prep,CFF ,VORG,EBDT,EBLC,gasp,hdmx,kern,LTSH,PCLT,VDMX,vhea,vmtx,BASE,GDEF,GPOS,GSUB,EBSC,JSTF,MATH,CBDT,CBLC,COLR,CPAL,SVG ,sbix,acnt,avar,bdat,bloc,bsln,cvar,fdsc,feat,fmtx,fvar,gvar,hsty,just,lcar,mort,morx,opbd,prop,trak,Zapf,Silf,Glat,Gloc,Feat,Sill".split(",");
function woff2(b: Uint8Array): Face {
  const v = dv(b), n = v.getUint16(12);
  if (tag(b, 4) === "ttcf") throw new Error("WOFF2 font collections are not supported");
  let p = 48;
  const u128 = () => { let x = 0; for (let k = 0; k < 5; k++) { const c = b[p++]; x = x * 128 + (c & 127); if (!(c & 128)) return x; } throw new Error("Bad WOFF2 number"); };
  const dir: { t: string; len: number; transformed: boolean }[] = [];
  for (let k = 0; k < n; k++) {
    const fl = b[p++], t = (fl & 63) === 63 ? (p += 4, tag(b, p - 4)) : W2TAGS[fl & 63], ver = fl >> 6, orig = u128();
    const transformed = t === "glyf" || t === "loca" ? ver !== 3 : ver !== 0;
    dir.push({ t, len: transformed ? u128() : orig, transformed });
  }
  const data = unbrotli(b.subarray(p, p + v.getUint32(20))), tables = new Map<string, Uint8Array>();
  let o = 0;
  for (const d of dir) { if (!d.transformed) tables.set(d.t, data.subarray(o, o + d.len)); o += d.len; } // transformed glyf/loca/hmtx are skipped: outlines aren't needed here
  return { container: "WOFF2", tables };
}
function faces(b: Uint8Array): Face[] {
  const sig = tag(b, 0);
  if (sig === "wOFF") return [woff(b)];
  if (sig === "wOF2") return [woff2(b)];
  if (sig === "ttcf") { const v = dv(b); return Array.from({ length: v.getUint32(8) }, (_, k) => sfnt(b, v.getUint32(12 + k * 4), "TTC")); }
  if (sig === "OTTO" || sig === "true" || dv(b).getUint32(0) === 0x10000) return [sfnt(b, 0, sig === "OTTO" ? "OTF" : "TTF")];
  throw new Error("Not a font file (TTF, OTF, TTC, WOFF or WOFF2)");
}

const MACROMAN = "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";
function names(t?: Uint8Array): Record<number, string> {
  if (!t) return {};
  const v = dv(t), n = v.getUint16(2), store = v.getUint16(4), out: Record<number, [number, string]> = {};
  for (let k = 0; k < n; k++) {
    const r = 6 + k * 12, pl = v.getUint16(r), en = v.getUint16(r + 2), lang = v.getUint16(r + 4), id = v.getUint16(r + 6), len = v.getUint16(r + 8), s = t.subarray(store + v.getUint16(r + 10), store + v.getUint16(r + 10) + len);
    const score = pl === 3 && lang === 0x409 ? 3 : pl === 3 || pl === 0 ? 2 : pl === 1 && en === 0 && lang === 0 ? 1 : 0;
    if (!score || (out[id] && out[id][0] >= score)) continue;
    const text = pl === 1 ? Array.from(s, (c) => (c < 128 ? String.fromCharCode(c) : MACROMAN[c - 128])).join("") : Array.from({ length: len >> 1 }, (_, j) => String.fromCharCode((s[j * 2] << 8) | s[j * 2 + 1])).join("");
    out[id] = [score, text];
  }
  return Object.fromEntries(Object.entries(out).map(([k, [, s]]) => [k, s]));
}
/** Code points mapped to a real glyph. */
function cmapCodes(t?: Uint8Array): number[] {
  if (!t) return [];
  const v = dv(t), n = v.getUint16(2), subs: { pl: number; en: number; off: number; fmt: number }[] = [];
  for (let k = 0; k < n; k++) { const off = v.getUint32(8 + k * 8); subs.push({ pl: v.getUint16(4 + k * 8), en: v.getUint16(6 + k * 8), off, fmt: v.getUint16(off) }); }
  const pick = subs.find((s) => s.fmt === 12 && (s.pl === 3 || s.pl === 0)) ?? subs.find((s) => s.fmt === 4 && (s.pl === 3 || s.pl === 0)) ?? subs.find((s) => s.fmt === 4 || s.fmt === 12);
  if (!pick) return [];
  const o = pick.off, out: number[] = [];
  if (pick.fmt === 12) {
    for (let g = 0, G = v.getUint32(o + 12); g < G; g++) { const r = o + 16 + g * 12, s = v.getUint32(r), e = v.getUint32(r + 4), gid = v.getUint32(r + 8); for (let c = s; c <= e; c++) if (gid + c - s) out.push(c); }
  } else {
    const seg = v.getUint16(o + 6) >> 1, ends = o + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
    for (let k = 0; k < seg; k++) {
      const e = v.getUint16(ends + k * 2), s = v.getUint16(starts + k * 2), d = v.getInt16(deltas + k * 2), ro = v.getUint16(ranges + k * 2);
      for (let c = s; c <= e && c !== 0xffff; c++) {
        let g = ro ? v.getUint16(ranges + k * 2 + ro + (c - s) * 2) : c;
        if (ro && g) g += d; else if (!ro) g = c + d;
        if (g & 0xffff) out.push(c);
      }
    }
  }
  return out;
}
const layoutTags = (t?: Uint8Array) => {
  if (!t) return { scripts: [] as string[], features: [] as string[] };
  const v = dv(t), list = (off: number) => { const n = v.getUint16(off); return [...new Set(Array.from({ length: n }, (_, k) => tag(t, off + 2 + k * 6)))]; };
  return { scripts: list(v.getUint16(4)), features: list(v.getUint16(6)) };
};
function fvar(t: Uint8Array | undefined, nm: Record<number, string>) {
  if (!t) return null;
  const v = dv(t), ao = v.getUint16(4), n = v.getUint16(8), as = v.getUint16(10), ni = v.getUint16(12), is = v.getUint16(14);
  const axes = Array.from({ length: n }, (_, k) => { const r = ao + k * as; return { tag: tag(t, r), name: nm[v.getUint16(r + 18)] ?? tag(t, r), min: fixed(v, r + 4), default: fixed(v, r + 8), max: fixed(v, r + 12) }; });
  const instances = Array.from({ length: ni }, (_, k) => { const r = ao + n * as + k * is; return { name: nm[v.getUint16(r)] ?? `#${k}`, coords: Object.fromEntries(axes.map((a, j) => [a.tag, fixed(v, r + 4 + j * 4)])) }; });
  return { axes, instances };
}
const WEIGHT: Record<number, string> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };
const WIDTH = ["", "UltraCondensed", "ExtraCondensed", "Condensed", "SemiCondensed", "Normal", "SemiExpanded", "Expanded", "ExtraExpanded", "UltraExpanded"];
const embedding = (fs: number) => [(fs & 0xe) === 0 ? "installable" : fs & 2 ? "restricted (no embedding)" : fs & 4 ? "preview & print" : "editable", ...(fs & 0x100 ? ["no subsetting"] : []), ...(fs & 0x200 ? ["bitmap only"] : [])].join(", ");

function describe(f: Face, deep: boolean) {
  const T_ = f.tables, nm = names(T_.get("name")), os2 = T_.get("OS/2"), head = T_.get("head"), post = T_.get("post"), hhea = T_.get("hhea"), maxp = T_.get("maxp");
  const o = os2 && dv(os2), h = head && dv(head), codes = cmapCodes(T_.get("cmap")), fv = fvar(T_.get("fvar"), nm);
  const weight = o?.getUint16(4) ?? 400, italic = !!(o && o.getUint16(62) & 1) || !!(h && h.getUint16(44) & 2);
  const outlines = T_.has("CFF2") ? "CFF2" : T_.has("CFF ") ? "CFF (PostScript)" : T_.has("glyf") || f.container === "WOFF2" ? "TrueType" : T_.has("EBDT") || T_.has("CBDT") || T_.has("sbix") ? "bitmap" : "unknown";
  const color = ["COLR", "CBDT", "sbix", "SVG "].filter((t) => T_.has(t)).map((t) => t.trim());
  const base = {
    family: nm[16] ?? nm[1] ?? "", style: nm[17] ?? nm[2] ?? "", fullName: nm[4] ?? "", postScriptName: nm[6] ?? "", version: nm[5] ?? (h ? `${fixed(h, 4)}` : ""),
    format: `${f.container} · ${outlines}`, weight: `${weight}${WEIGHT[weight] ? ` (${WEIGHT[weight]})` : ""}`, width: WIDTH[o?.getUint16(6) ?? 5] ?? "Normal", italic,
    glyphs: maxp ? dv(maxp).getUint16(4) : 0, characters: codes.length, unitsPerEm: h?.getUint16(18) ?? 0,
    ...(fv ? { variable: fv.axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(", ") } : {}), ...(color.length ? { color: color.join(", ") } : {}),
  };
  if (!deep) return base;
  const lay = layoutTags(T_.get("GSUB")), pos = layoutTags(T_.get("GPOS")), blocks = new Map<string, number>();
  for (const c of codes) { const b = blockOf(c); blocks.set(b, (blocks.get(b) ?? 0) + 1); }
  const date = (off: number) => (h ? new Date((Number(h.getBigInt64(off)) - 2082844800) * 1000).toISOString().slice(0, 10) : null);
  return {
    ...base, ...(fv ? { axes: fv.axes, instances: fv.instances } : {}),
    designer: nm[9] ?? null, manufacturer: nm[8] ?? null, vendor: os2 ? String.fromCharCode(...os2.subarray(58, 62)).trim() : null, copyright: nm[0] ?? null, license: nm[13] ?? null, licenseUrl: nm[14] ?? null,
    embedding: o ? embedding(o.getUint16(8)) : null, created: date(20), modified: date(28),
    metrics: {
      ascender: hhea ? dv(hhea).getInt16(4) : null, descender: hhea ? dv(hhea).getInt16(6) : null, lineGap: hhea ? dv(hhea).getInt16(8) : null,
      ...(o && o.getUint16(0) >= 2 ? { xHeight: o.getInt16(86), capHeight: o.getInt16(88) } : {}), italicAngle: post ? fixed(dv(post), 4) : 0, monospaced: post ? dv(post).getUint32(12) !== 0 : false,
    },
    scripts: [...new Set([...lay.scripts, ...pos.scripts])], features: [...new Set([...lay.features, ...pos.features])].sort(),
    coverage: Object.fromEntries([...blocks].sort((a, b) => b[1] - a[1])),
    tables: [...T_].map(([t, d]) => `${t.trim()} ${d.length}`),
  };
}
const fontFile = (n: string, b64s: string) => file(n, unb64(b64s), "font/ttf");
const ACCEPT = ".ttf,.otf,.ttc,.woff,.woff2,font/*";
const T1 = (format: string) => ({ family: "Utopia Test", style: "Bold Italic", fullName: "Utopia Test Bold Italic", postScriptName: "UtopiaTest-BoldItalic", version: "Version 1.002", format, weight: "700 (Bold)", width: "Normal", italic: true, glyphs: 5, characters: 5, unitsPerEm: 1000 });
const V1 = { family: "Utopia Var", style: "Regular", fullName: "Utopia Var Regular", postScriptName: "UtopiaVar-Regular", version: "Version 1.002", format: "TTC · TrueType", weight: "400 (Regular)", width: "Normal", italic: false, glyphs: 5, characters: 5, unitsPerEm: 1000 };

export const tools: Tool[] = [
  T("design.font-info", "Font Info", "design", "Family, style, weight, format and glyph count of each face in a font file (TTF, OTF, TTC, WOFF, WOFF2).",
    [fil("input", ACCEPT)],
    (i) => faces((i.input as Bytes).data).map((f) => describe(f, false)),
    [[{ input: fontFile("t.ttf", FONT_TTF) }, [T1("TTF · TrueType")]],
      [{ input: fontFile("t.woff", FONT_WOFF) }, [T1("WOFF · TrueType")]],
      [{ input: fontFile("t.woff2", FONT_WOFF2) }, [T1("WOFF2 · TrueType")]],
      [{ input: fontFile("c.ttc", FONT_TTC) }, [T1("TTC · TrueType"), { ...V1, variable: "wght 100–900, wdth 75–100" }]]]),

  T("font-inspector", "Font Inspector", "design", "Deep look at one font face: names, licence, embedding rights, metrics, OpenType features and scripts, variable axes, Unicode coverage and tables.",
    [fil("input", ACCEPT), { name: "face", kind: "number", value: 1, hint: "face number inside a .ttc collection" }],
    (i) => { const fs = faces((i.input as Bytes).data), k = Math.round(N(i.face, 1)); if (k < 1 || k > fs.length) throw new Error(`This file has ${fs.length} face(s)`); return describe(fs[k - 1], true); },
    [[{ input: fontFile("t.ttf", FONT_TTF) }, (o) => {
      const x = o as Record<string, unknown> & { metrics: Record<string, unknown>; coverage: Record<string, number>; tables: string[] };
      return x.designer === "Ada Type" && x.manufacturer === "Utopia Foundry" && x.vendor === "UTOP" && x.license === "SIL Open Font License 1.1" && x.copyright === "(c) 2026 Test" && x.embedding === "installable" && x.created === "1999-01-24"
        && JSON.stringify(x.metrics) === '{"ascender":800,"descender":-200,"lineGap":0,"xHeight":500,"capHeight":700,"italicAngle":-12,"monospaced":false}'
        && JSON.stringify(x.scripts) === '["DFLT","latn"]' && JSON.stringify(x.features) === '["kern","smcp"]' && JSON.stringify(x.coverage) === '{"Basic Latin":3,"Latin-1 Supplement":1,"Emoticons":1}' && x.tables.includes("glyf 104");
    }],
      [{ input: fontFile("v.ttf", FONT_VAR) }, (o) => JSON.stringify((o as { axes: unknown }).axes) === '[{"tag":"wght","name":"Weight","min":100,"default":400,"max":900},{"tag":"wdth","name":"Width","min":75,"default":100,"max":100}]'
        && JSON.stringify((o as { instances: unknown }).instances) === '[{"name":"Thin","coords":{"wght":100,"wdth":100}},{"name":"Bold","coords":{"wght":700,"wdth":100}}]'],
      [{ input: fontFile("c.ttc", FONT_TTC), face: 2 }, (o) => (o as { family: string }).family === "Utopia Var"],
      [{ input: fontFile("t.woff2", FONT_WOFF2) }, (o) => (o as { features: string[] }).features.join() === "kern,smcp" && (o as { characters: number }).characters === 5]]),
];
