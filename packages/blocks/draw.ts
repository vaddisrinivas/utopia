// Drawing as data (Svg, Skia, VegaChart, Rive; packages/kit/components/draw.tsx): the pure half. No React, so apps' checks and tests use it directly.

/** A host an app listed (subdomains included), over https. */
export const hostOk = (url: string, hosts: readonly string[]) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
};
/** An address as a browser reads it: no spaces or line breaks around or inside it, a backslash is a slash. */
export const address = (url: string) => url.replace(/[^!-\uffff]+/g, "").replace(/\\/g, "/");
/** The host an address names, for a "blocked" note; a half-written one ("https://") comes back as written instead of throwing. */
export const hostName = (url: string) => { try { return new URL(url, "file:///").hostname || "that file"; } catch { return url; } }; // error-ok: render fallback, not a message
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const at = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), o);

/** SVG markup an app may show: no scripts, no foreign content, no event handlers, and a link or `url()` only to a picture inside the file, an embedded image or a declared host. */
export function cleanSvg(xml: string, hosts: readonly string[] = []): string {
  const okRef = (r: string) => /^#/.test(r) || /^data:image\/(png|jpe?g|gif|webp);/i.test(r) || hostOk(r, hosts);
  return xml
    .replace(/<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?(\]>|>)|<!--[\s\S]*?-->|<!\[CDATA\[|\]\]>/gi, "")
    .replace(/<(script|foreignObject|iframe|object|embed|handler|listener|set|animate|animateMotion|animateTransform)\b[\s\S]*?(<\/\1\s*>|\/>)/gi, "")
    .replace(/<\/?(script|foreignObject|iframe|object|embed)\b[^>]*>/gi, "")
    .replace(/(?<=[\s"'/])(on[a-z]+|xmlns:xlink|xml:base)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (m, name: string) => (name === "xmlns:xlink" ? m : ""))
    .replace(/(?<=[\s"'/])((?:xlink:)?href|src)\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, _n, _q, a?: string, b?: string) => (okRef((a ?? b ?? "").trim()) ? m : ""))
    .replace(/url\(\s*(["']?)([^)"']*)\1\s*\)/gi, (m, _q, r: string) => (okRef(r.trim()) ? m : "none"))
    .replace(/@import[^;]*;?/gi, "");
}

/** Puts app values into markup: `{{name}}` (or `{{a.b}}`) becomes the value, escaped; an unknown name becomes empty. */
export const bindSvg = (xml: string, values: unknown): string => xml.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, k: string) => esc(String(at(values, k) ?? "")));

/** One Vega-Lite spec with the app's rows as its data. A spec of its own `url` data must name a declared host; anything else is refused with a reason. */
export function vegaSpec(spec: unknown, data: unknown, hosts: readonly string[] = []): { spec?: Record<string, unknown>; problem?: string } {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return { problem: "no spec" };
  let bad = "";
  JSON.stringify(spec, (k, v) => ((bad ||= k === "url" && typeof v === "string" && !hostOk(v, hosts) ? v : ""), v));
  if (bad) return { problem: `data from ${bad.slice(0, 40)} isn't in this app's hosts` };
  const s = structuredClone(spec) as Record<string, unknown>;
  if (Array.isArray(data)) s.data = { values: data };
  return { spec: s };
}

/** What a Skia drawing may hold: shapes, paths, text, images, groups (with a transform) and shaders. */
const SKIA_SHAPES = ["rect", "circle", "oval", "line", "path", "text", "image", "group", "shader"] as const;
export type Cmd = Record<string, unknown> & { t: (typeof SKIA_SHAPES)[number] };
const MAX_CMDS = 2000, MAX_DEPTH = 6;
/** The drawing commands of a value, unknown or malformed ones dropped, at most 2000 and 6 groups deep. */
export function parseDraw(v: unknown, depth = 0, left = { n: MAX_CMDS }): Cmd[] {
  if (!Array.isArray(v) || depth > MAX_DEPTH) return [];
  const out: Cmd[] = [];
  for (const c of v) {
    if (!c || typeof c !== "object" || !(SKIA_SHAPES as readonly unknown[]).includes((c as Cmd).t) || left.n-- <= 0) continue;
    out.push((c as Cmd).t === "group" ? { ...(c as Cmd), draw: parseDraw((c as Cmd).draw, depth + 1, left) } : (c as Cmd));
  }
  return out;
}
/** Every `image` url in a drawing that isn't local or on a declared host. */
export const drawBlocked = (cmds: Cmd[], hosts: readonly string[]): string[] =>
  cmds.flatMap((c) => {
    if (c.t === "group") return drawBlocked(c.draw as Cmd[], hosts);
    const u = c.t === "image" && typeof c.url === "string" ? address(c.url) : "";
    return /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(u) && !/^(file|blob|data|media):/i.test(u) && !hostOk(u, hosts) ? [c.url as string] : [];
  });
