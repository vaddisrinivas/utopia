// SVG rasterizer (paths incl. arcs, basic shapes, transforms, groups, <use>, CSS classes, linear/radial gradients,
// dashed strokes, embedded raster images, simple text) and a bitmap tracer that turns black-and-white images into paths.
import { clamp, newImg, parseColor, type Img, type RGBA } from "./image-core";
import { applyMask, drawText, measureText, polygonCoverage, segDist, stopAt, type Mask } from "./image-draw";
import { decodeImage } from "./image-formats";
import { sample } from "./image-ops";
import { unb64 } from "./kit";

// ---- XML

export type El = { tag: string; a: Record<string, string>; kids: El[]; text: string };
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const unent = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m));
export function parseXml(src: string): El {
  const root: El = { tag: "#root", a: {}, kids: [], text: "" }, stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(src)); ) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { if (stack.length > 1) stack.pop(); }
    else if (m[3]) {
      const el: El = { tag: m[3].replace(/^svg:/, ""), a: {}, kids: [], text: "" };
      for (const am of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.a[am[1].replace(/^xlink:/, "")] = unent(am[2] ?? am[3]);
      top.kids.push(el);
      if (!m[5]) stack.push(el);
    } else if (m[6]) top.text += unent(m[6]);
  }
  return root;
}
const find = (e: El, f: (x: El) => boolean): El | undefined => { if (f(e)) return e; for (const k of e.kids) { const r = find(k, f); if (r) return r; } };

// ---- Geometry helpers

type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
const mul = (p: M, q: M): M => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
const inv = (m: M): M => { const d = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const ap = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const nums = (s: string) => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
export function parseTransform(s = ""): M {
  let m = ID;
  for (const [, fn, args] of s.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = nums(args), r = ((v[0] ?? 0) * Math.PI) / 180;
    const t: M = fn === "matrix" ? (v.slice(0, 6) as M) : fn === "translate" ? [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0] : fn === "scale" ? [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]
      : fn === "rotate" ? mul(mul([1, 0, 0, 1, v[1] ?? 0, v[2] ?? 0], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [1, 0, 0, 1, -(v[1] ?? 0), -(v[2] ?? 0)])
      : fn === "skewX" ? [1, 0, Math.tan(r), 1, 0, 0] : fn === "skewY" ? [1, Math.tan(r), 0, 1, 0, 0] : ID;
    m = mul(m, t);
  }
  return m;
}

/** Path data → subpaths of points (device space after `m`). Curves and arcs are flattened finely enough for `m`'s scale. */
export function pathPoints(d: string, m: M = ID): number[][][] {
  const toks = d.match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [], scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  const subs: number[][][] = [];
  let cur: number[][] = [], x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, cmd = "", i = 0, prev = "";
  const n = () => +toks[i++];
  const add = (px: number, py: number) => cur.push(ap(m, px, py));
  const bez = (pts: number[][]) => {
    const dp = pts.map(([a, b]) => ap(m, a, b)), len = dp.slice(1).reduce((s, p, k) => s + Math.hypot(p[0] - dp[k][0], p[1] - dp[k][1]), 0), steps = clamp(Math.ceil(Math.sqrt(len) * 1.5), 2, 200);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, u = 1 - t;
      if (pts.length === 3) cur.push(ap(m, u * u * pts[0][0] + 2 * u * t * pts[1][0] + t * t * pts[2][0], u * u * pts[0][1] + 2 * u * t * pts[1][1] + t * t * pts[2][1]));
      else cur.push(ap(m, u * u * u * pts[0][0] + 3 * u * u * t * pts[1][0] + 3 * u * t * t * pts[2][0] + t * t * t * pts[3][0], u * u * u * pts[0][1] + 3 * u * u * t * pts[1][1] + 3 * u * t * t * pts[2][1] + t * t * t * pts[3][1]));
    }
  };
  const arc = (rx: number, ry: number, rot: number, large: number, sweep: number, x2: number, y2: number) => {
    // Endpoint → centre parameterisation (SVG implementation notes F.6.5).
    if (!rx || !ry) return add(x2, y2);
    rx = Math.abs(rx); ry = Math.abs(ry);
    const phi = (rot * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi), dx = (x - x2) / 2, dy = (y - y2) / 2, x1p = c * dx + s * dy, y1p = -s * dx + c * dy;
    const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) (rx *= Math.sqrt(lam)), (ry *= Math.sqrt(lam));
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
    const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx, ccx = c * cxp - s * cyp + (x + x2) / 2, ccy = s * cxp + c * cyp + (y + y2) / 2;
    const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
    const steps = clamp(Math.ceil((Math.abs(dt) * Math.max(rx, ry) * scale) / 3), 4, 360);
    for (let k = 1; k <= steps; k++) { const t = t1 + (dt * k) / steps; add(ccx + c * rx * Math.cos(t) - s * ry * Math.sin(t), ccy + s * rx * Math.cos(t) + c * ry * Math.sin(t)); }
  };
  while (i < toks.length) {
    if (/[a-z]/i.test(toks[i])) cmd = toks[i++];
    else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === "Z") { if (cur.length) (cur.push(cur[0]), subs.push(cur)); cur = []; x = sx; y = sy; prev = C; continue; }
    if (i >= toks.length || isNaN(+toks[i])) { cmd = ""; continue; }
    if (C === "M") { if (cur.length > 1) subs.push(cur); cur = []; x = ox + n(); y = oy + n(); sx = x; sy = y; add(x, y); cmd = rel ? "l" : "L"; prev = "M"; continue; }
    if (!cur.length) add(x, y);
    if (C === "L") { x = ox + n(); y = oy + n(); add(x, y); }
    else if (C === "H") { x = ox + n(); add(x, y); }
    else if (C === "V") { y = oy + n(); add(x, y); }
    else if (C === "C" || C === "S") {
      const [x1, y1] = C === "C" ? [ox + n(), oy + n()] : prev === "C" || prev === "S" ? [2 * x - cx, 2 * y - cy] : [x, y];
      const x2 = ox + n(), y2 = oy + n(), ex = ox + n(), ey = oy + n();
      bez([[x, y], [x1, y1], [x2, y2], [ex, ey]]); cx = x2; cy = y2; x = ex; y = ey;
    } else if (C === "Q" || C === "T") {
      const [x1, y1] = C === "Q" ? [ox + n(), oy + n()] : prev === "Q" || prev === "T" ? [2 * x - cx, 2 * y - cy] : [x, y];
      const ex = ox + n(), ey = oy + n();
      bez([[x, y], [x1, y1], [ex, ey]]); cx = x1; cy = y1; x = ex; y = ey;
    } else if (C === "A") { const rx = n(), ry = n(), rot = n(), la = n(), sw = n(), ex = ox + n(), ey = oy + n(); arc(rx, ry, rot, la, sw, ex, ey); x = ex; y = ey; }
    else { i++; continue; }
    prev = C;
  }
  if (cur.length > 1) subs.push(cur);
  return subs;
}

/** Stroke coverage: distance to each segment, round joins and caps; optional dash pattern (device px). */
function strokeMask(W: number, H: number, subs: number[][][], width: number, dash: number[]): Mask | null {
  const segs: number[] = [];
  subs.forEach((pts) => {
    let on = true, di = 0, left = dash[0] ?? Infinity;
    for (let k = 0; k + 1 < pts.length; k++) {
      let [ax, ay] = pts[k];
      const [bx, by] = pts[k + 1];
      let len = Math.hypot(bx - ax, by - ay);
      if (!dash.length) { segs.push(ax, ay, bx, by); continue; }
      while (len > 0) {
        const step = Math.min(left, len), t = step / len, nx = ax + (bx - ax) * t, ny = ay + (by - ay) * t;
        if (on) segs.push(ax, ay, nx, ny);
        ax = nx; ay = ny; len -= step; left -= step;
        if (left <= 1e-9) { on = !on; di = (di + 1) % dash.length; left = dash[di]; }
      }
    }
  });
  if (!segs.length) return null;
  const hw = Math.max(width, 0.5) / 2, fade = Math.min(1, width), pad = hw + 1;
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let k = 0; k < segs.length; k += 2) { x0 = Math.min(x0, segs[k] - pad); x1 = Math.max(x1, segs[k] + pad); y0 = Math.min(y0, segs[k + 1] - pad); y1 = Math.max(y1, segs[k + 1] + pad); }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
  if (x1 <= x0 || y1 <= y0) return null;
  const w = x1 - x0, m = new Float32Array(w * (y1 - y0));
  for (let k = 0; k < segs.length; k += 4) {
    const [ax, ay, bx, by] = [segs[k], segs[k + 1], segs[k + 2], segs[k + 3]];
    for (let y = Math.max(y0, Math.floor(Math.min(ay, by) - pad)); y < Math.min(y1, Math.ceil(Math.max(ay, by) + pad)); y++)
      for (let x = Math.max(x0, Math.floor(Math.min(ax, bx) - pad)); x < Math.min(x1, Math.ceil(Math.max(ax, bx) + pad)); x++) {
        const c = clamp(hw + 0.5 - segDist(x + 0.5, y + 0.5, ax, ay, bx, by), 0, 1) * fade, i = (y - y0) * w + x - x0;
        if (c > m[i]) m[i] = c;
      }
  }
  return { m, x0, y0, w, h: y1 - y0 };
}

// ---- Rendering

type Style = Record<string, string>;
const INHERIT = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "color", "font-size", "text-anchor", "visibility"];
const PROPS = new Set([...INHERIT, "opacity", "display", "stop-color", "stop-opacity", "offset"]);
const COLORS: Record<string, string> = { darkgray: "a9a9a9", darkgrey: "a9a9a9", lightgray: "d3d3d3", lightgrey: "d3d3d3", darkred: "8b0000", darkgreen: "006400", darkblue: "00008b", indigo: "4b0082", violet: "ee82ee", crimson: "dc143c", coral: "ff7f50", tomato: "ff6347", salmon: "fa8072", khaki: "f0e68c", beige: "f5f5dc", ivory: "fffff0", tan: "d2b48c", chocolate: "d2691e", skyblue: "87ceeb", steelblue: "4682b4", royalblue: "4169e1", dodgerblue: "1e90ff", turquoise: "40e0d0", aqua: "00ffff", fuchsia: "ff00ff", forestgreen: "228b22", seagreen: "2e8b57", limegreen: "32cd32", hotpink: "ff69b4", deeppink: "ff1493", orangered: "ff4500", darkorange: "ff8c00", slategray: "708090", dimgray: "696969", whitesmoke: "f5f5f5", lavender: "e6e6fa", plum: "dda0dd", midnightblue: "191970", darkslategray: "2f4f4f", goldenrod: "daa520", firebrick: "b22222", sienna: "a0522d", wheat: "f5deb3" };
const color = (v: string): RGBA => parseColor(COLORS[v.toLowerCase()] ? "#" + COLORS[v.toLowerCase()] : v);

export function renderSvg(src: string, width?: number, height?: number): Img {
  const doc = parseXml(src), svg = find(doc, (e) => e.tag === "svg");
  if (!svg) throw new Error("No <svg> element found");
  const ids = new Map<string, El>(), rules: [string, Style][] = [];
  const walk = (e: El) => { if (e.a.id) ids.set(e.a.id, e); if (e.tag === "style") parseCss(e.text, rules); e.kids.forEach(walk); };
  walk(svg);
  const vb = svg.a.viewBox ? nums(svg.a.viewBox) : null, len0 = (s: string | undefined, ref: number) => { if (!s) return 0; const v = parseFloat(s); return /%$/.test(s) ? (v * ref) / 100 : v * (({ pt: 4 / 3, pc: 16, mm: 3.7795, cm: 37.795, in: 96, em: 16 } as Record<string, number>)[s.replace(/^[-+\d.e]+/i, "")] ?? 1); };
  let sw = len0(svg.a.width, vb?.[2] ?? 300) || vb?.[2] || 300, sh = len0(svg.a.height, vb?.[3] ?? 150) || vb?.[3] || 150;
  if (!svg.a.width && svg.a.height && vb) sw = (sh * vb[2]) / vb[3]; else if (svg.a.width && !svg.a.height && vb) sh = (sw * vb[3]) / vb[2];
  const W = Math.max(1, Math.round(width || (height ? (sw * height) / sh : sw))), H = Math.max(1, Math.round(height || (sh * W) / sw));
  if (W * H > 64e6) throw new Error("Output too large");
  let m: M = [W / sw, 0, 0, H / sh, 0, 0];
  if (vb && vb[2] > 0 && vb[3] > 0) {
    const par = svg.a.preserveAspectRatio ?? "xMidYMid meet", none = par.startsWith("none"), sx = W / vb[2], sy = H / vb[3], s = /slice/.test(par) ? Math.max(sx, sy) : Math.min(sx, sy);
    const al = (k: "x" | "y") => (par.includes(k + "Min") ? 0 : par.includes(k + "Max") ? 1 : 0.5);
    m = none ? [sx, 0, 0, sy, -vb[0] * sx, -vb[1] * sy] : [s, 0, 0, s, (W - vb[2] * s) * al("x") - vb[0] * s, (H - vb[3] * s) * al("y") - vb[1] * s];
  }
  const im = newImg(W, H), vw = vb?.[2] ?? sw, vh = vb?.[3] ?? sh;
  const len = (s: string | undefined, axis: 0 | 1 | 2, dflt = 0) => (s === undefined ? dflt : len0(s, axis === 0 ? vw : axis === 1 ? vh : Math.hypot(vw, vh) / Math.SQRT2));

  const styleOf = (e: El, parent: Style): Style => {
    const st: Style = {};
    for (const k of INHERIT) if (parent[k] !== undefined) st[k] = parent[k];
    for (const [k, v] of Object.entries(e.a)) if (PROPS.has(k)) st[k] = v.trim();
    for (const [sel, decl] of rules) if (sel.split(",").some((s) => matches(s.trim(), e))) Object.assign(st, decl);
    if (e.a.style) Object.assign(st, decls(e.a.style));
    return st;
  };
  const paintOf = (v: string | undefined, st: Style, ctm: M, bbox: number[]): RGBA | ((x: number, y: number) => RGBA) | null => {
    if (!v || v === "none") return null;
    if (v === "currentColor") return color(st.color ?? "black");
    const url = /url\(\s*['"]?#([^)'"]+)['"]?\s*\)\s*(.*)/.exec(v);
    if (!url) { try { return color(v); } catch { return null; } }
    const g = ids.get(url[1]);
    if (!g || !/Gradient$/.test(g.tag)) { try { return url[2] ? color(url[2]) : null; } catch { return null; } }
    let stopsEl = g;
    for (let k = 0; k < 5 && !stopsEl.kids.some((s) => s.tag === "stop") && stopsEl.a.href; k++) stopsEl = ids.get(stopsEl.a.href.slice(1)) ?? stopsEl;
    const stops = stopsEl.kids.filter((s) => s.tag === "stop").map((s) => { const ss = styleOf(s, {}), o = ss.offset ?? "0", c = color(ss["stop-color"] ?? "black"); c[3] *= clamp(parseFloat(ss["stop-opacity"] ?? "1"), 0, 1); return { o: clamp(/%$/.test(o) ? parseFloat(o) / 100 : parseFloat(o), 0, 1), c }; });
    if (!stops.length) return null;
    if (stops.length === 1) return stops[0].c;
    const user = g.a.gradientUnits === "userSpaceOnUse", gt = parseTransform(g.a.gradientTransform);
    const unit: M = user ? ID : [bbox[2] - bbox[0] || 1, 0, 0, bbox[3] - bbox[1] || 1, bbox[0], bbox[1]], toG = inv(mul(mul(ctm, unit), gt));
    const L = (s: string | undefined, d: number, ax: 0 | 1 | 2) => (s === undefined ? d : user ? len(s, ax) : /%$/.test(s) ? parseFloat(s) / 100 : parseFloat(s));
    const at = (t: number): RGBA => { t = clamp(t, 0, 1); let k = 0; while (k < stops.length - 1 && stops[k + 1].o < t) k++; const a = stops[k], b = stops[Math.min(k + 1, stops.length - 1)]; return stopAt([a.c, b.c], b.o > a.o ? (t - a.o) / (b.o - a.o) : 0); };
    if (g.tag === "linearGradient") {
      const x1 = L(g.a.x1, 0, 0), y1 = L(g.a.y1, 0, 1), x2 = L(g.a.x2, user ? vw : 1, 0), y2 = L(g.a.y2, 0, 1), dx = x2 - x1, dy = y2 - y1, dd = dx * dx + dy * dy || 1;
      return (x, y) => { const [u, w] = ap(toG, x + 0.5, y + 0.5); return at(((u - x1) * dx + (w - y1) * dy) / dd); };
    }
    const cx = L(g.a.cx, user ? vw / 2 : 0.5, 0), cy = L(g.a.cy, user ? vh / 2 : 0.5, 1), r = L(g.a.r, user ? Math.hypot(vw, vh) / 2 / Math.SQRT2 : 0.5, 2) || 1;
    return (x, y) => { const [u, w] = ap(toG, x + 0.5, y + 0.5); return at(Math.hypot(u - cx, w - cy) / r); };
  };

  const draw = (e: El, parent: Style, ctm: M, op: number, depth = 0): void => {
    if (depth > 40 || ["defs", "clipPath", "mask", "pattern", "linearGradient", "radialGradient", "style", "title", "desc", "metadata", "symbol", "marker", "filter"].includes(e.tag)) return;
    const st = styleOf(e, parent);
    if (st.display === "none") return;
    const t = mul(ctm, parseTransform(e.a.transform)), o = op * clamp(parseFloat(st.opacity ?? "1"), 0, 1);
    if (e.tag === "svg" || e.tag === "g" || e.tag === "a" || e.tag === "switch") { const inner = e.tag === "svg" && e !== svg ? mul(t, [1, 0, 0, 1, len(e.a.x, 0), len(e.a.y, 1)]) : t; for (const k of e.kids) draw(k, st, inner, o, depth + 1); return; }
    if (e.tag === "use") {
      const ref = ids.get((e.a.href ?? "").slice(1));
      if (!ref) return;
      const ut = mul(t, [1, 0, 0, 1, len(e.a.x, 0), len(e.a.y, 1)]);
      if (ref.tag === "symbol") for (const k of ref.kids) draw(k, st, ut, o, depth + 1); else draw(ref, st, ut, o, depth + 1);
      return;
    }
    if (st.visibility === "hidden") return;
    if (e.tag === "image") {
      const href = e.a.href ?? "", mm = /^data:image\/[\w+.-]+;base64,(.*)$/s.exec(href);
      if (!mm) return;
      const pic = decodeImage(unb64(mm[1])), x = len(e.a.x, 0), y = len(e.a.y, 1), w = len(e.a.width, 0, pic.w), h = len(e.a.height, 1, pic.h);
      const back = inv(mul(t, [w / pic.w, 0, 0, h / pic.h, x, y])), s = [0, 0, 0, 0];
      for (let py = 0; py < H; py++)
        for (let px = 0; px < W; px++) {
          const [u, v] = ap(back, px + 0.5, py + 0.5);
          if (u < 0 || v < 0 || u > pic.w || v > pic.h) continue;
          sample(pic, u, v, s);
          if (s[3] > 0) blend(im, px, py, [s[0] / s[3], s[1] / s[3], s[2] / s[3], s[3]], o);
        }
      return;
    }
    if (e.tag === "text") {
      const fill = paintOf(st.fill ?? "black", st, t, [0, 0, 1, 1]);
      if (!fill || typeof fill === "function") return;
      const str = (e.text + e.kids.map((k) => k.text).join("")).replace(/\s+/g, " ").trim(), sc = Math.sqrt(Math.abs(t[0] * t[3] - t[1] * t[2]));
      const fs = len(st["font-size"] ?? "16", 2) * sc, cap = fs * 0.7, [px, py] = ap(t, len(e.a.x, 0), len(e.a.y, 1)), [tw] = measureText(str, cap);
      const anchor = st["text-anchor"] === "middle" ? tw / 2 : st["text-anchor"] === "end" ? tw : 0;
      drawText(im, str, px - anchor, py - cap, cap, [fill[0], fill[1], fill[2], fill[3] * o * parseFloat(st["fill-opacity"] ?? "1")]);
      return;
    }
    let subs: number[][][] = [];
    const A = (k: string, ax: 0 | 1 | 2) => len(e.a[k], ax);
    if (e.tag === "path") { subs = pathPoints(e.a.d ?? "", t); }
    else if (e.tag === "rect") {
      const x = A("x", 0), y = A("y", 1), w = A("width", 0), h = A("height", 1);
      let rx = e.a.rx !== undefined ? A("rx", 0) : e.a.ry !== undefined ? A("ry", 1) : 0, ry = e.a.ry !== undefined ? A("ry", 1) : rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (w <= 0 || h <= 0) return;
      subs = pathPoints(rx || ry ? `M${x + rx},${y}H${x + w - rx}A${rx},${ry} 0 0 1 ${x + w},${y + ry}V${y + h - ry}A${rx},${ry} 0 0 1 ${x + w - rx},${y + h}H${x + rx}A${rx},${ry} 0 0 1 ${x},${y + h - ry}V${y + ry}A${rx},${ry} 0 0 1 ${x + rx},${y}Z` : `M${x},${y}H${x + w}V${y + h}H${x}Z`, t);
    } else if (e.tag === "circle" || e.tag === "ellipse") {
      const cx = A("cx", 0), cy = A("cy", 1), rx = e.tag === "circle" ? A("r", 2) : A("rx", 0), ry = e.tag === "circle" ? rx : A("ry", 1);
      if (rx <= 0 || ry <= 0) return;
      subs = pathPoints(`M${cx - rx},${cy}A${rx},${ry} 0 1 0 ${cx + rx},${cy}A${rx},${ry} 0 1 0 ${cx - rx},${cy}Z`, t);
    } else if (e.tag === "line") { subs = [[ap(t, A("x1", 0), A("y1", 1)), ap(t, A("x2", 0), A("y2", 1))]]; }
    else if (e.tag === "polyline" || e.tag === "polygon") {
      const v = nums(e.a.points ?? ""), pts = Array.from({ length: v.length >> 1 }, (_, k) => ap(t, v[k * 2], v[k * 2 + 1]));
      if (e.tag === "polygon" && pts.length) pts.push(pts[0]);
      subs = [pts];
    } else return;
    if (!subs.length) return;
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    const it = inv(t);
    for (const s of subs) for (const [px, py] of s) { const [u, v] = ap(it, px, py); bx0 = Math.min(bx0, u); by0 = Math.min(by0, v); bx1 = Math.max(bx1, u); by1 = Math.max(by1, v); }
    const bbox = [bx0, by0, bx1, by1], fill = e.tag === "line" ? null : paintOf(st.fill ?? "black", st, t, bbox);
    if (fill) { const k = polygonCoverage(W, H, subs, st["fill-rule"] === "evenodd"); if (k) applyMask(im, k, fill, o * clamp(parseFloat(st["fill-opacity"] ?? "1"), 0, 1)); }
    const stroke = paintOf(st.stroke, st, t, bbox);
    if (stroke) {
      const sc = Math.sqrt(Math.abs(t[0] * t[3] - t[1] * t[2])), dash = st["stroke-dasharray"] && st["stroke-dasharray"] !== "none" ? nums(st["stroke-dasharray"]).map((v) => v * sc) : [];
      const k = strokeMask(W, H, subs, len(st["stroke-width"] ?? "1", 2) * sc, dash.length % 2 ? [...dash, ...dash] : dash.some((v) => v > 0) ? dash : []);
      if (k) applyMask(im, k, stroke, o * clamp(parseFloat(st["stroke-opacity"] ?? "1"), 0, 1));
    }
  };
  draw(svg, { fill: "black" }, m, 1);
  return im;
}
const blend = (im: Img, x: number, y: number, c: number[], a: number) => { const i = (y * im.w + x) * 4, d = im.d, sa = (c[3] / 255) * a, da = d[i + 3] / 255, oa = sa + da * (1 - sa); if (oa <= 0) return; for (let k = 0; k < 3; k++) d[i + k] = (c[k] * sa + d[i + k] * da * (1 - sa)) / oa; d[i + 3] = oa * 255; };
const decls = (s: string): Style => Object.fromEntries(s.split(";").map((d) => d.split(":").map((x) => x.trim())).filter((p) => p.length === 2 && p[0] && p[1]).map(([k, v]) => [k.toLowerCase(), v.replace(/\s*!important$/, "")]));
function parseCss(css: string, rules: [string, Style][]) { for (const [, sel, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)) rules.push([sel.trim(), decls(body)]); }
function matches(sel: string, e: El): boolean {
  const m = /^([\w-]*|\*)((?:[.#][\w-]+)*)$/.exec(sel);
  if (!m) return false;
  if (m[1] && m[1] !== "*" && m[1] !== e.tag) return false;
  const cls = (e.a.class ?? "").split(/\s+/);
  return (m[2].match(/[.#][\w-]+/g) ?? []).every((p) => (p[0] === "#" ? e.a.id === p.slice(1) : cls.includes(p.slice(1))));
}

// ---- Bitmap tracing

/** Trace dark pixels into closed outlines (pixel-edge contours, staircases smoothed, long edges kept straight). */
export function traceBitmap(im: Img, opts: { threshold?: number; speckle?: number; invert?: boolean } = {}): { w: number; h: number; paths: number[][][] } {
  const { w, h, d } = im, on = new Uint8Array(w * h), t = (opts.threshold ?? 0.5) * 255;
  for (let i = 0; i < w * h; i++) { const l = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) * (d[i * 4 + 3] / 255) + 255 * (1 - d[i * 4 + 3] / 255); on[i] = (l < t) !== !!opts.invert ? 1 : 0; }
  // Drop specks: connected regions of up to `speckle` pixels.
  const sp = opts.speckle ?? 2;
  if (sp > 0) {
    const lab = new Int32Array(w * h).fill(-1);
    for (let s = 0; s < w * h; s++) {
      if (!on[s] || lab[s] >= 0) continue;
      const comp = [s], st = [s]; lab[s] = s;
      while (st.length) { const p = st.pop()!, x = p % w; for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && on[q] && lab[q] < 0) (lab[q] = s), st.push(q), comp.length <= sp && comp.push(q); }
      if (comp.length <= sp) for (const p of comp) on[p] = 0;
    }
  }
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && on[y * w + x] === 1;
  // Directed boundary edges with the ink on the right; keyed by start vertex.
  const out = new Map<number, number[]>(), W1 = w + 1, key = (x: number, y: number) => y * W1 + x;
  const edge = (ax: number, ay: number, bx: number, by: number) => { const k = key(ax, ay); const l = out.get(k); if (l) l.push(key(bx, by)); else out.set(k, [key(bx, by)]); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on[y * w + x]) {
    if (!at(x, y - 1)) edge(x, y, x + 1, y);
    if (!at(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) edge(x, y + 1, x, y);
  }
  const paths: number[][][] = [];
  for (const [start, list] of out) {
    while (list.length) {
      const loop: number[][] = [[start % W1, Math.floor(start / W1)]];
      let cur = start, dir = -1;
      for (let guard = 0; guard < 4 * w * h + 8; guard++) {
        const cand = out.get(cur)!;
        // at a pinch point prefer turning right, which keeps diagonal pixels apart
        let pick = 0;
        if (cand.length > 1 && dir >= 0) { const cx = cur % W1, cy = Math.floor(cur / W1); pick = Math.max(0, cand.findIndex((n) => { const dx = (n % W1) - cx, dy = Math.floor(n / W1) - cy, nd = dx > 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3; return nd === (dir + 1) % 4; })); }
        const nxt = cand.splice(pick, 1)[0];
        const dx = (nxt % W1) - (cur % W1), dy = Math.floor(nxt / W1) - Math.floor(cur / W1);
        dir = dx > 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3;
        cur = nxt;
        if (cur === start) break;
        loop.push([cur % W1, Math.floor(cur / W1)]);
      }
      // keep only corners
      const pts = loop.filter((p, i) => { const a = loop[(i - 1 + loop.length) % loop.length], b = loop[(i + 1) % loop.length]; return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0; });
      if (pts.length >= 3) paths.push(pts);
    }
  }
  return { w, h, paths };
}
/** Outline → smooth path: short pixel steps become curves through edge midpoints, long straight runs stay straight. SVG path data, or PDF operators. */
export function smoothPath(pts: number[][], pdfOps = false, cornerLen = 3): string {
  const n = pts.length, f = (v: number) => +v.toFixed(2), P = (p: number[]) => `${f(p[0])} ${f(p[1])}`;
  const mid = (i: number) => { const a = pts[i % n], b = pts[(i + 1) % n]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  const seg = (i: number) => Math.hypot(pts[(i + 1) % n][0] - pts[i % n][0], pts[(i + 1) % n][1] - pts[i % n][1]);
  let cur = mid(0), s = pdfOps ? `${P(cur)} m` : `M${P(cur)}`;
  const line = (p: number[]) => { s += pdfOps ? ` ${P(p)} l` : `L${P(p)}`; cur = p; };
  for (let i = 1; i <= n; i++) {
    const p = pts[i % n], m = mid(i);
    if (seg(i - 1) >= cornerLen && seg(i) >= cornerLen) { line(p); line(m); continue; }
    // quadratic (cur, p, m) — as an exact cubic for PDF
    s += pdfOps ? ` ${P([cur[0] + ((p[0] - cur[0]) * 2) / 3, cur[1] + ((p[1] - cur[1]) * 2) / 3])} ${P([m[0] + ((p[0] - m[0]) * 2) / 3, m[1] + ((p[1] - m[1]) * 2) / 3])} ${P(m)} c` : `Q${P(p)} ${P(m)}`;
    cur = m;
  }
  return s + (pdfOps ? " h" : "Z");
}
export const traceToSvg = (t: ReturnType<typeof traceBitmap>, color = "#000") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t.w} ${t.h}" width="${t.w}" height="${t.h}"><path fill="${color}" fill-rule="evenodd" d="${t.paths.map((p) => smoothPath(p)).join("")}"/></svg>`;
