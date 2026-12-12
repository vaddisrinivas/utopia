import type { ThemePack } from "./theme";

// W3C Design Tokens (DTCG) in and out of a theme pack (H069). The pack format stays the source; this is a converter, so a design tool's token file can become a theme and back.
// Layout: color.<dark|light>.<key> ($type color), color.<mode>.series.<0-7>, radius.<sm|md|lg> ($type dimension, "Npx"), color.accent, font.family ($type fontFamily), density ($type string).
type Tok = { $type: string; $value: string };
type Group = { [k: string]: Tok | Group };
const tok = (type: string, value: string): Tok => ({ $type: type, $value: value });
const isTok = (v: unknown): v is Tok => !!v && typeof v === "object" && "$value" in (v as object);

export function toDtcg(p: ThemePack & { id?: string }): Record<string, unknown> {
  const color: Group = {};
  for (const mode of ["dark", "light"] as const) {
    const m = p[mode];
    if (!m) continue;
    color[mode] = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Array.isArray(v) ? Object.fromEntries(v.map((c, i) => [i, tok("color", c)])) : tok("color", v as string)]));
  }
  if (p.accent) color.accent = tok("color", p.accent);
  return {
    ...(Object.keys(color).length && { color }),
    ...(p.round && { radius: Object.fromEntries(Object.entries(p.round).map(([k, v]) => [k, tok("dimension", `${v}px`)])) }),
    ...(p.font && { font: { family: tok("fontFamily", p.font.family), ...(p.font.file && { file: tok("string", p.font.file) }) } }),
    ...(p.density && { density: tok("string", p.density) }),
    $description: p.name, ...(p.id && { $extensions: { id: p.id } }),
  };
}

const val = (g: unknown, ...path: string[]): string | undefined => { let c: unknown = g; for (const k of path) c = (c as Group | undefined)?.[k]; return isTok(c) ? c.$value : undefined; };
/** A DTCG file as a theme pack (unchecked: run it through themePackProblems). Null if it isn't a token file. */
export function fromDtcg(j: unknown): (ThemePack & { id?: string }) | null {
  const g = j as Group | null;
  if (!g || typeof g !== "object" || !JSON.stringify(g).includes('"$value"')) return null; // a token file has tokens; a plain theme pack has none
  const pack: ThemePack & { id?: string } = { name: String((g.$description as unknown as string) ?? "Imported tokens") };
  pack.id = (g.$extensions as { id?: string } | undefined)?.id ?? (pack.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tokens");
  for (const mode of ["dark", "light"] as const) {
    const m = (g.color as Group | undefined)?.[mode] as Group | undefined;
    if (!m) continue;
    pack[mode] = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, isTok(v) ? v.$value : Object.values(v).map((t) => (t as Tok).$value)])) as never;
  }
  const accent = val(g, "color", "accent"), family = val(g, "font", "family"), file = val(g, "font", "file"), density = val(g, "density");
  if (accent) pack.accent = accent;
  if (family) pack.font = { family, ...(file && { file }) };
  if (density) pack.density = density as never;
  const r = (g.radius as Group | undefined) ?? {};
  const round = Object.fromEntries(Object.entries(r).flatMap(([k, v]) => (isTok(v) && /^\d+(\.\d+)?px$/.test(v.$value) ? [[k, parseFloat(v.$value)]] : [])));
  if (Object.keys(round).length) pack.round = round;
  return pack;
}
