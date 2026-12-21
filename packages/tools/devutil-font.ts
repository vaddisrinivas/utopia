// Font file reader over fontkit (TTF/OTF, TTC collections, WOFF, WOFF2). Reads tables, never renders.
import { UserError } from "@utopia/util/say";
import { create } from "fontkit";
import { file, unb64, type Bytes, type Tool } from "./kit";
import { fil, N, T } from "./devutil-lib";
import { blockOf } from "./devutil-text";
import { FONT_TTC, FONT_TTF, FONT_VAR, FONT_WOFF, FONT_WOFF2 } from "./devutil-fixtures";

type Face = { x: any; container: string };
const CONTAINER: Record<string, string> = { wOFF: "WOFF", wOF2: "WOFF2", ttcf: "TTC", OTTO: "OTF" };
function faces(b: Uint8Array): Face[] {
  let r: any;
  try { r = create(b as any); } catch { throw new UserError("Not a font file (TTF, OTF, TTC, WOFF or WOFF2)"); }  // error-ok: the cause adds nothing for the reader, the fixed sentence is the message
  const container = CONTAINER[String.fromCharCode(...b.subarray(0, 4))] ?? "TTF";
  return (r.fonts ?? [r]).map((x: any) => ({ x, container }));
}
const fixed = (n: number) => Math.round(n * 1000) / 1000;
const WEIGHT: Record<number, string> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };
const WIDTH = ["", "UltraCondensed", "ExtraCondensed", "Condensed", "SemiCondensed", "Normal", "SemiExpanded", "Expanded", "ExtraExpanded", "UltraExpanded"];
const embedding = (f: Record<string, boolean>) => [f.noEmbedding ? "restricted (no embedding)" : f.viewOnly ? "preview & print" : f.editable ? "editable" : "installable", ...(f.noSubsetting ? ["no subsetting"] : []), ...(f.bitmapOnly ? ["bitmap only"] : [])].join(", ");
const tags = (t: any) => (t?.scriptList ?? []).map((s: any) => s.tag) as string[], feats = (t: any) => (t?.featureList ?? []).map((f: any) => f.tag) as string[];

function describe({ x, container }: Face, deep: boolean) {
  const tables: Record<string, { length: number }> = x.directory.tables, os2 = x["OS/2"], head = x.head, nm = (k: string) => x.name?.records?.[k]?.en as string | undefined;
  const weight = os2?.usWeightClass ?? 400, axes = Object.entries<any>(x.variationAxes ?? {}).map(([tag, a]) => ({ tag, name: a.name, min: a.min, default: a.default, max: a.max }));
  const outlines = "CFF2" in tables ? "CFF2" : "CFF " in tables ? "CFF (PostScript)" : "glyf" in tables ? "TrueType" : ["EBDT", "CBDT", "sbix"].some((t) => t in tables) ? "bitmap" : "unknown";
  const color = ["COLR", "CBDT", "sbix", "SVG "].filter((t) => t in tables).map((t) => t.trim()), cps: number[] = x.characterSet;
  const base = {
    family: nm("preferredFamily") ?? x.familyName ?? "", style: nm("preferredSubfamily") ?? x.subfamilyName ?? "", fullName: x.fullName ?? "", postScriptName: x.postscriptName ?? "", version: x.version ?? `${fixed(head?.fontRevision ?? 0)}`,
    format: `${container} · ${outlines}`, weight: `${weight}${WEIGHT[weight] ? ` (${WEIGHT[weight]})` : ""}`, width: WIDTH[os2?.usWidthClass ?? 5] ?? "Normal", italic: !!(os2?.fsSelection?.italic || head?.macStyle?.italic),
    glyphs: x.numGlyphs, characters: cps.length, unitsPerEm: x.unitsPerEm,
    ...(axes.length ? { variable: axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(", ") } : {}), ...(color.length ? { color: color.join(", ") } : {}),
  };
  if (!deep) return base;
  const blocks = new Map<string, number>(), date = (c?: number[]) => (c ? new Date((c[0] * 2 ** 32 + (c[1] >>> 0) - 2082844800) * 1000).toISOString().slice(0, 10) : null);
  for (const c of cps) { const b = blockOf(c); blocks.set(b, (blocks.get(b) ?? 0) + 1); }
  return {
    ...base, ...(axes.length ? { axes, instances: Object.entries<any>(x.namedVariations).map(([name, coords]) => ({ name, coords })) } : {}),
    designer: nm("designer") ?? null, manufacturer: nm("manufacturer") ?? null, vendor: os2 ? String(os2.vendorID).trim() : null, copyright: nm("copyright") ?? null, license: nm("license") ?? null, licenseUrl: nm("licenseURL") ?? null,
    embedding: os2 ? embedding(os2.fsType) : null, created: date(head?.created), modified: date(head?.modified),
    metrics: {
      ascender: x.hhea ? x.ascent : null, descender: x.hhea ? x.descent : null, lineGap: x.hhea ? x.lineGap : null,
      ...(os2?.version >= 2 ? { xHeight: x.xHeight, capHeight: x.capHeight } : {}), italicAngle: x.italicAngle ?? 0, monospaced: !!x.post?.isFixedPitch,
    },
    scripts: [...new Set([...tags(x.GSUB), ...tags(x.GPOS)])], features: [...new Set([...feats(x.GSUB), ...feats(x.GPOS)])].sort(),
    coverage: Object.fromEntries([...blocks].sort((a, b) => b[1] - a[1])),
    tables: Object.entries(tables).map(([t, d]) => `${t.trim()} ${d.length}`),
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
    (i) => { const fs = faces((i.input as Bytes).data), k = Math.round(N(i.face, 1)); if (k < 1 || k > fs.length) throw new UserError("This file has {a0} face(s)", { a0: fs.length }); return describe(fs[k - 1], true); },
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
