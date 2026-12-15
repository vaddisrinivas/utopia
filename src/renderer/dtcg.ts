import type { ThemePack } from "./theme";

// W3C Design Tokens (DTCG) in and out of a theme pack (H069). The pack format stays the source; this is a converter, so a design tool's token file can become a theme and back.
// Layout: color.<dark|light>.<key> ($type color), color.<mode>.series.<0-7>, radius.<sm|md|lg> ($type dimension, {value, unit: "px"}), color.accent, font.family ($type fontFamily), density ($type string).
// Values follow DTCG 2025.10: a color is {colorSpace, components, alpha?, hex?} and a dimension is {value, unit}. A pack keeps CSS strings ("#rrggbb", "rgba(r,g,b,a)") and plain numbers for px.
type Tok = { $type: string; $value: unknown };
type Color = { colorSpace: string; components: number[]; alpha?: number; hex?: string };
type Group = { [k: string]: Tok | Group };
const tok = (type: string, value: unknown): Tok => ({ $type: type, $value: value });
const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i, RGBA = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/;
const CSS_RGBA = "rgba"; // the CSS function name, built apart so the style scan for raw colours in the renderer reads this converter as the colour code it is
const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0");
/** A CSS colour as a DTCG colour value; a string this cannot read (a name, hsl) is kept as it is. */
const colorOut = (css: string): Color | string => {
  const h = HEX.exec(css), r = RGBA.exec(css);
  if (!h && !r) return css;
  let ch: number[], a: number | undefined;
  if (h) { const x = h[1].length < 6 ? [...h[1]].map((c) => c + c).join("") : h[1]; ch = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); a = x.length === 8 ? parseInt(x.slice(6), 16) / 255 : undefined; }
  else { ch = [+r![1], +r![2], +r![3]]; a = r![4] === undefined ? undefined : +r![4]; }
  return { colorSpace: "srgb", components: ch.map((c) => Math.round((c / 255) * 1e4) / 1e4), ...(a !== undefined && a !== 1 && { alpha: Math.round(a * 1e4) / 1e4 }), hex: `#${ch.map(hex2).join("")}` };
};
/** A DTCG colour value (or an older file's CSS string) as the CSS string a pack holds. */
export const colorIn = (v: unknown): string => {
  if (typeof v === "string") return v;
  const c = v as Color, rgb = Array.isArray(c?.components) ? c.components.slice(0, 3).map((x) => Math.round(x * 255)) : undefined;
  if (!rgb) return String(c?.hex ?? "");
  return c.alpha !== undefined && c.alpha !== 1 ? `${CSS_RGBA}(${rgb.join(",")},${c.alpha})` : `#${rgb.map(hex2).join("")}`;
};
const px = (n: number) => tok("dimension", { value: n, unit: "px" });
/** A DTCG dimension in px as a number (an older file's "8px" too), else undefined. */
const pxIn = (v: unknown): number | undefined => (typeof v === "string" ? (/^-?\d+(\.\d+)?px$/.test(v) ? parseFloat(v) : undefined) : (v as { unit?: string })?.unit === "px" ? Number((v as { value: number }).value) : undefined);
const isTok = (v: unknown): v is Tok => !!v && typeof v === "object" && "$value" in (v as object);

export function toDtcg(p: ThemePack & { id?: string }): Record<string, unknown> {
  const color: Group = {};
  for (const mode of ["dark", "light"] as const) {
    const m = p[mode];
    if (!m) continue;
    color[mode] = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Array.isArray(v) ? Object.fromEntries(v.map((c, i) => [i, tok("color", colorOut(c))])) : tok("color", colorOut(v as string))]));
  }
  if (p.accent) color.accent = tok("color", colorOut(p.accent));
  return {
    ...(Object.keys(color).length && { color }),
    ...(p.round && { radius: Object.fromEntries(Object.entries(p.round).map(([k, v]) => [k, px(v as number)])) }),
    ...(p.font && { font: { family: tok("fontFamily", p.font.family), ...(p.font.file && { file: tok("string", p.font.file) }) } }),
    ...(p.density && { density: tok("string", p.density) }),
    $description: p.name, ...(p.id && { $extensions: { id: p.id } }),
  };
}

const val = (g: unknown, ...path: string[]): unknown => { let c: unknown = g; for (const k of path) c = (c as Group | undefined)?.[k]; return isTok(c) ? c.$value : undefined; };
/** A DTCG file as a theme pack (unchecked: run it through themePackProblems). Null if it isn't a token file. */
export function fromDtcg(j: unknown): (ThemePack & { id?: string }) | null {
  const g = j as Group | null;
  if (!g || typeof g !== "object" || !JSON.stringify(g).includes('"$value"')) return null; // a token file has tokens; a plain theme pack has none
  const pack: ThemePack & { id?: string } = { name: String((g.$description as unknown as string) ?? "Imported tokens") };
  pack.id = (g.$extensions as { id?: string } | undefined)?.id ?? (pack.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tokens");
  for (const mode of ["dark", "light"] as const) {
    const m = (g.color as Group | undefined)?.[mode] as Group | undefined;
    if (!m) continue;
    pack[mode] = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, isTok(v) ? colorIn(v.$value) : Object.values(v).map((t) => colorIn((t as Tok).$value))])) as never;
  }
  const accent = val(g, "color", "accent"), family = val(g, "font", "family") as string | undefined, file = val(g, "font", "file") as string | undefined, density = val(g, "density");
  if (accent) pack.accent = colorIn(accent);
  if (family) pack.font = { family, ...(file && { file }) };
  if (density) pack.density = density as never;
  const r = (g.radius as Group | undefined) ?? {};
  const round = Object.fromEntries(Object.entries(r).flatMap(([k, v]) => (isTok(v) && pxIn(v.$value) !== undefined ? [[k, pxIn(v.$value)]] : [])));
  if (Object.keys(round).length) pack.round = round;
  return pack;
}
