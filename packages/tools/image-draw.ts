// Drawing: a hand-made 5×7 bitmap font (smoothed when scaled), anti-aliased shapes, polygon fill, gradients, compositing.
import { clamp, newImg, type Img, type RGBA } from "./image-core";

// Printable ASCII 32–126, 7 rows each, one base-32 digit per row (5 bits, leftmost pixel = high bit).
const FONT = "00000004444404aaa0000aavavaa4fke5u4op248j3cik8lid44800002488842842224804lel40044v4400000c48000v00000000cc01248g0ehjlphe4c4444eeh1248vv2421he26aiv22vgu11he68guhhev124888ehhehheehhf12c0cc0cc00cc0c48248g84200v0v008421248eh12404eh1dlleehhvhhhuhhuhhuehggghesihhhisvgguggvvggugggehgnhhfhhhvhhhe44444e72222ichikokihggggggvhrllhhhhhpljhhehhhhheuhhugggehhhliduhhukihfgge11uv444444hhhhhhehhhhha4hhhlllahha4ahhhha4444v1248gve88888e0g84210e22222e4ah0000000000v842000000e1fhfggmphhu00egghe11djhhf00ehvge698s8880fhhf1eggmphhh40c444e20622icggikokic44444e00qllhh00mphhh00ehhhe00uhugg00djf1100mpggg00ege1u88s889600hhhjd00hhha400hhlla00ha4ah00hhf1e00v248v344o4434444444o44344o008l200";
const glyphRow = (c: string, r: number) => { let k = c.charCodeAt(0) - 32; if (k < 0 || k > 94) k = 31; return parseInt(FONT[k * 7 + r], 32); };
const ADV = 6, LINE = 10; // font units

/** Width and height in pixels of text at a cap height of `size` px. */
export const measureText = (text: string, size: number) => {
  const s = size / 7, ls = String(text).split("\n");
  return [Math.ceil(Math.max(...ls.map((l) => l.length)) * ADV * s - s), Math.ceil(((ls.length - 1) * LINE + 7) * s)];
};
/** Greedy word wrap so each line fits `maxW` px. */
export function wrapText(text: string, size: number, maxW: number): string {
  const per = Math.max(1, Math.floor((maxW + size / 7) / ((ADV * size) / 7)));
  return String(text).split("\n").map((para) => {
    const out: string[] = [];
    let cur = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      for (let wd = word; wd; ) {
        const piece = wd.slice(0, per); wd = wd.slice(per);
        if (!cur) cur = piece; else if (cur.length + 1 + piece.length <= per) cur += " " + piece; else (out.push(cur), (cur = piece));
      }
    }
    out.push(cur);
    return out.join("\n");
  }).join("\n");
}

/** Draw text with its top-left at (x, y); `size` is the cap height in px. Glyphs are smoothed when enlarged. */
export function drawText(im: Img, text: string, x: number, y: number, size: number, color: RGBA, align: "left" | "center" | "right" = "left") {
  const s = size / 7, ls = String(text).split("\n"), [tw] = measureText(text, size);
  ls.forEach((line, li) => {
    const lw = Math.ceil(line.length * ADV * s - s), lx = x + (align === "center" ? (tw - lw) / 2 : align === "right" ? tw - lw : 0), ly = y + li * LINE * s;
    const mw = line.length * ADV + 2, mh = 9, mask = new Float32Array(mw * mh);
    for (let k = 0; k < line.length; k++) for (let r = 0; r < 7; r++) { const bits = glyphRow(line[k], r); for (let c = 0; c < 5; c++) if (bits & (16 >> c)) mask[(r + 1) * mw + k * ADV + c + 1] = 1; }
    const x0 = Math.max(0, Math.floor(lx - s)), x1 = Math.min(im.w, Math.ceil(lx + (mw - 1) * s)), y0 = Math.max(0, Math.floor(ly - s)), y1 = Math.min(im.h, Math.ceil(ly + (mh - 1) * s));
    for (let py = y0; py < y1; py++)
      for (let px = x0; px < x1; px++) {
        // sample the 1× mask bilinearly at this pixel's centre, then sharpen the edge
        const u = (px + 0.5 - lx) / s + 0.5, v = (py + 0.5 - ly) / s + 0.5, iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv;
        if (iu < 0 || iv < 0 || iu + 1 >= mw || iv + 1 >= mh) continue;
        const m = (mask[iv * mw + iu] * (1 - fu) + mask[iv * mw + iu + 1] * fu) * (1 - fv) + (mask[(iv + 1) * mw + iu] * (1 - fu) + mask[(iv + 1) * mw + iu + 1] * fu) * fv;
        const a = s <= 1.5 ? m : clamp((m - 0.5) * Math.min(s, 8) + 0.5, 0, 1);
        if (a > 0) blendPx(im, px, py, color, a);
      }
  });
}
/** Text with a contrasting outline (memes, captions on photos). */
export function drawTextOutlined(im: Img, text: string, x: number, y: number, size: number, color: RGBA, outline: RGBA, align: "left" | "center" | "right" = "left") {
  const o = Math.max(1, Math.round(size / 12));
  for (let dy = -o; dy <= o; dy++) for (let dx = -o; dx <= o; dx++) if (dx * dx + dy * dy <= o * o + 1 && (dx || dy)) drawText(im, text, x + dx, y + dy, size, outline, align);
  drawText(im, text, x, y, size, color, align);
}

/** Source-over blend of one colour into a pixel with extra coverage `a` (0–1). */
export function blendPx(im: Img, x: number, y: number, c: RGBA, a = 1) {
  const i = (y * im.w + x) * 4, d = im.d, sa = (c[3] / 255) * a;
  if (sa <= 0) return;
  const da = d[i + 3] / 255, oa = sa + da * (1 - sa);
  for (let k = 0; k < 3; k++) d[i + k] = (c[k] * sa + d[i + k] * da * (1 - sa)) / oa;
  d[i + 3] = oa * 255;
}
/** Paint a colour through a coverage function over a box; `f(x, y)` returns 0–1 at the pixel centre. */
export function paint(im: Img, x0: number, y0: number, x1: number, y1: number, c: RGBA | ((x: number, y: number) => RGBA), f: (x: number, y: number) => number) {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(im.h, Math.ceil(y1)); y++)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(im.w, Math.ceil(x1)); x++) { const a = f(x + 0.5, y + 0.5); if (a > 0) blendPx(im, x, y, typeof c === "function" ? c(x, y) : c, Math.min(1, a)); }
}
/** Signed distance to a rounded rectangle (negative inside). */
export const roundRectDist = (x: number, y: number, rx: number, ry: number, w: number, h: number, r: number) => {
  r = Math.min(r, w / 2, h / 2);
  const qx = Math.abs(x - rx - w / 2) - w / 2 + r, qy = Math.abs(y - ry - h / 2) - h / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
export const fillRoundRect = (im: Img, x: number, y: number, w: number, h: number, r: number, c: RGBA | ((x: number, y: number) => RGBA)) => paint(im, x - 1, y - 1, x + w + 1, y + h + 1, c, (px, py) => clamp(0.5 - roundRectDist(px, py, x, y, w, h, r), 0, 1));
export const fillRect = (im: Img, x: number, y: number, w: number, h: number, c: RGBA) => fillRoundRect(im, x, y, w, h, 0, c);
export const fillCircle = (im: Img, cx: number, cy: number, r: number, c: RGBA) => paint(im, cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1, c, (x, y) => clamp(r + 0.5 - Math.hypot(x - cx, y - cy), 0, 1));
export const strokeCircle = (im: Img, cx: number, cy: number, r: number, width: number, c: RGBA) => paint(im, cx - r - width, cy - r - width, cx + r + width, cy + r + width, c, (x, y) => clamp(width / 2 + 0.5 - Math.abs(Math.hypot(x - cx, y - cy) - r), 0, 1));
/** Distance from (px, py) to the segment a–b. */
export const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
export const drawLine = (im: Img, ax: number, ay: number, bx: number, by: number, width: number, c: RGBA) => { const r = width / 2 + 1; paint(im, Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.max(ax, bx) + r, Math.max(ay, by) + r, c, (x, y) => clamp(width / 2 + 0.5 - segDist(x, y, ax, ay, bx, by), 0, 1)); };
export const strokeRect = (im: Img, x: number, y: number, w: number, h: number, width: number, c: RGBA) => { for (const [a, b, e, f] of [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]]) drawLine(im, a, b, e, f, width, c); };
export function drawArrow(im: Img, ax: number, ay: number, bx: number, by: number, width: number, c: RGBA) {
  const ang = Math.atan2(by - ay, bx - ax), head = Math.max(8, width * 4);
  drawLine(im, ax, ay, bx - Math.cos(ang) * head * 0.6, by - Math.sin(ang) * head * 0.6, width, c);
  fillPolygon(im, [[[bx, by], [bx - head * Math.cos(ang - 0.45), by - head * Math.sin(ang - 0.45)], [bx - head * Math.cos(ang + 0.45), by - head * Math.sin(ang + 0.45)]]], c);
}

/** Fill polygons (lists of points) with anti-aliasing; `c` may be a colour or a per-pixel paint function. */
export function fillPolygon(im: Img, polys: number[][][], c: RGBA | ((x: number, y: number) => RGBA), evenOdd = false, opacity = 1) {
  const cov = polygonCoverage(im.w, im.h, polys, evenOdd);
  if (cov) applyMask(im, cov, c, opacity);
}
export type Mask = { m: Float32Array; x0: number; y0: number; w: number; h: number };
export function applyMask(im: Img, k: Mask, c: RGBA | ((x: number, y: number) => RGBA), opacity = 1) {
  for (let y = 0; y < k.h; y++) for (let x = 0; x < k.w; x++) { const a = k.m[y * k.w + x]; if (a > 0.002) blendPx(im, x + k.x0, y + k.y0, typeof c === "function" ? c(x + k.x0, y + k.y0) : c, Math.min(1, a) * opacity); }
}
/** Coverage of polygons over their clipped bounding box: 4 sub-scanlines per row, exact horizontal coverage. */
export function polygonCoverage(W: number, H: number, polys: number[][][], evenOdd = false): Mask | null {
  const edges: number[] = []; // x0, y0, x1, y1, dir
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (const p of polys) for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    if (ay === by || !isFinite(ax + ay + bx + by)) continue;
    if (ay < by) edges.push(ax, ay, bx, by, 1); else edges.push(bx, by, ax, ay, -1);
    minY = Math.min(minY, ay, by); maxY = Math.max(maxY, ay, by); minX = Math.min(minX, ax, bx); maxX = Math.max(maxX, ax, bx);
  }
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H, Math.ceil(maxY)), x0 = Math.max(0, Math.floor(minX)), x1 = Math.min(W, Math.ceil(maxX));
  if (!edges.length || y1 <= y0 || x1 <= x0) return null;
  const w = x1 - x0, m = new Float32Array(w * (y1 - y0)), S = 4, xs: number[] = [];
  for (let y = y0; y < y1; y++)
    for (let s = 0; s < S; s++) {
      const sy = y + (s + 0.5) / S;
      xs.length = 0;
      for (let e = 0; e < edges.length; e += 5) if (sy >= edges[e + 1] && sy < edges[e + 3]) xs.push(edges[e] + ((sy - edges[e + 1]) * (edges[e + 2] - edges[e])) / (edges[e + 3] - edges[e + 1]), edges[e + 4]);
      const order = Array.from({ length: xs.length / 2 }, (_, i) => i).sort((a, b) => xs[a * 2] - xs[b * 2]);
      let wind = 0;
      for (let k = 0; k < order.length - 1; k++) {
        wind += xs[order[k] * 2 + 1];
        if (evenOdd ? k % 2 === 1 : wind === 0) continue;
        const xa = clamp(xs[order[k] * 2], x0, x1) - x0, xb = clamp(xs[order[k + 1] * 2], x0, x1) - x0;
        if (xb <= xa) continue;
        const row = (y - y0) * w, ia = Math.floor(xa), ib = Math.floor(xb);
        if (ia === ib) { m[row + Math.min(ia, w - 1)] += (xb - xa) / S; continue; }
        m[row + ia] += (ia + 1 - xa) / S;
        for (let x = ia + 1; x < ib; x++) m[row + x] += 1 / S;
        if (ib < w) m[row + ib] += (xb - ib) / S;
      }
    }
  return { m, x0, y0, w, h: y1 - y0 };
}

/** Linear gradient between colour stops along an angle (degrees, 0 = left→right, 90 = top→bottom). */
export function linearGradient(w: number, h: number, stops: RGBA[], angle = 90): Img {
  const im = newImg(w, h), a = (angle * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a), half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2 || 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) im.d.set(stopAt(stops, ((x + 0.5 - w / 2) * dx + (y + 0.5 - h / 2) * dy) / (2 * half) + 0.5), (y * w + x) * 4);
  return im;
}
export function stopAt(stops: RGBA[], t: number): RGBA {
  t = clamp(t, 0, 1) * (stops.length - 1);
  const i = Math.min(Math.floor(t), stops.length - 2), f = t - i, a = stops[i], b = stops[Math.max(0, i + 1)] ?? a;
  return [0, 1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * f) as RGBA;
}
/** A soft drop shadow: a blurred rounded rectangle. */
export function shadow(im: Img, x: number, y: number, w: number, h: number, r: number, blur: number, c: RGBA) {
  paint(im, x - blur * 2, y - blur * 2, x + w + blur * 2, y + h + blur * 2, c, (px, py) => { const d = roundRectDist(px, py, x, y, w, h, r); return d <= 0 ? 1 : Math.exp(-(d * d) / (2 * Math.max(1, blur / 2) ** 2)); });
}
