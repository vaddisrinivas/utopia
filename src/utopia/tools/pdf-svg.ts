// A page as vector SVG: paths (fills, strokes, dashes, clipping), images (JPEG kept, others as PNG) and text as
// real <text> in a matching generic font family. Limits: shadings and patterns become flat gray, text uses system fonts.
import { b64 } from "./kit";
import { decodeParts, invert, mul, type Mat, type Page, type PDF } from "./pdf-core";
import { display, interpret, needsSpace, parseContent, type Glyph, type RGB, type Seg } from "./pdf-content";
import { encodePNG, imageRaster, jpegInfo, type Raster } from "./pdf-image";

const n = (v: number) => +v.toFixed(2);
const hex = (c: RGB) => "#" + c.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "");
const mat = (m: Mat) => `matrix(${m.map(n).join(" ")})`;
const pathD = (p: Seg[]) => p.map((s) => s.t + (s.p.length ? s.p.map(n).join(" ") : "")).join("");

export function pageSVG(pdf: PDF, page: Page): string {
  const d = display(pdf, page), base = mul(d.m, [1, 0, 0, -1, 0, d.h]), body: string[] = [], defs: string[] = [], stack: (string | undefined)[] = [];
  let clip: string | undefined, ids = 0;
  const wrap = (s: string) => (clip ? `<g clip-path="url(#${clip})">${s}</g>` : s);
  const scale = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  const png = (r: Raster) => `data:image/png;base64,${b64(encodePNG(r))}`;
  interpret(pdf, parseContent(pdf.contents(page)), pdf.resources(page), base, {
    save: () => stack.push(clip),
    restore: () => { clip = stack.pop(); },
    clip: (path, eo) => { const id = `c${++ids}`; defs.push(`<clipPath id="${id}"${clip ? ` clip-path="url(#${clip})"` : ""}><path d="${pathD(path)}" clip-rule="${eo ? "evenodd" : "nonzero"}"/></clipPath>`); clip = id; },
    paint: (path, fill, stroke, eo, st) => {
      if (!path.length) return;
      const k = scale(st.ctm), a = [`d="${pathD(path)}"`, `fill="${fill ? hex(st.fill) : "none"}"`];
      if (fill && eo) a.push(`fill-rule="evenodd"`);
      if (fill && st.fillAlpha < 1) a.push(`fill-opacity="${n(st.fillAlpha)}"`);
      if (stroke) {
        a.push(`stroke="${hex(st.stroke)}"`, `stroke-width="${n(Math.max(st.lw * k, 0.3))}"`);
        if (st.cap) a.push(`stroke-linecap="${st.cap === 1 ? "round" : "square"}"`);
        if (st.join) a.push(`stroke-linejoin="${st.join === 1 ? "round" : "bevel"}"`);
        if (st.dash.length) a.push(`stroke-dasharray="${st.dash.map((v) => n(v * k)).join(" ")}"`);
        if (st.strokeAlpha < 1) a.push(`stroke-opacity="${n(st.strokeAlpha)}"`);
      }
      body.push(wrap(`<path ${a.join(" ")}/>`));
    },
    show: (gs: Glyph[], st) => {
      const vis = gs.filter((g) => g.vis && g.s);
      if (!vis.some((g) => g.s.trim())) return;
      const g0 = vis[0], m0 = mul([1, 0, 0, -1, 0, 0], g0.m), inv = invert(m0), f = g0.font;
      const unit = Math.hypot(m0[0], m0[1]) || 1, xs: number[] = [], chars: string[] = [];
      const at = (g: Glyph) => (g.m[4] - m0[4]) * inv[0] + (g.m[5] - m0[5]) * inv[2];
      vis.forEach((g, j) => {
        const x = at(g), cs = [...g.s];
        if (j && needsSpace(vis[j - 1], g)) { chars.push(" "); xs.push(n(at(vis[j - 1]) + vis[j - 1].w / unit)); } // a gap made by positioning, so copy/search see a space
        cs.forEach((c, k) => { chars.push(c); xs.push(n(x + (k * g.w) / unit / cs.length)); });
      });
      const style = `font-family="${f.mono ? "Courier New, monospace" : f.serif ? "Times New Roman, serif" : "Helvetica, Arial, sans-serif"}"${f.bold ? ' font-weight="bold"' : ""}${f.italic ? ' font-style="italic"' : ""}`;
      body.push(wrap(`<text transform="${mat(m0)}" font-size="1" ${style} fill="${hex(st.fill)}"${st.fillAlpha < 1 ? ` fill-opacity="${n(st.fillAlpha)}"` : ""} xml:space="preserve" x="${xs.join(" ")}" y="0">${esc(chars.join(""))}</text>`));
    },
    image: (img, st, _o, _i, res) => {
      let href = "";
      try {
        if (img.stream) {
          const { data, rest } = decodeParts(img.stream, pdf);
          if (rest[0] === "DCTDecode" && jpegInfo(data).comps !== 4) href = `data:image/jpeg;base64,${b64(data)}`;
          else {
            const r = imageRaster(pdf, img.stream, res);
            if (r && img.dict.get("ImageMask") === true) { const c = st.fill.map((v) => Math.round(v * 255)), rgba = new Uint8Array(r.w * r.h * 4); for (let k = 0; k < r.w * r.h; k++) rgba.set([c[0], c[1], c[2], r.data[k] ? 0 : 255], k * 4); href = png({ w: r.w, h: r.h, c: 4, data: rgba }); }
            else if (r) {
              const sm = pdf.s(img.stream.dict.get("SMask")), a = sm ? imageRaster(pdf, sm) : null;
              if (a && a.w === r.w && a.h === r.h) { const c = r.c + 1, out = new Uint8Array(r.w * r.h * c); for (let k = 0; k < r.w * r.h; k++) { for (let j = 0; j < r.c; j++) out[k * c + j] = r.data[k * r.c + j]; out[k * c + r.c] = a.data[k]; } href = png({ ...r, c, data: out }); } else href = png(r);
            }
          }
        }
      } catch { href = ""; }
      if (href) body.push(wrap(`<image width="1" height="1" preserveAspectRatio="none" transform="${mat(mul([1, 0, 0, -1, 0, 1], st.ctm))}" href="${href}"/>`));
    },
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(d.w)} ${n(d.h)}" width="${n(d.w)}pt" height="${n(d.h)}pt"><rect width="100%" height="100%" fill="#fff"/>${defs.length ? `<defs>${defs.join("")}</defs>` : ""}${body.join("\n")}</svg>`;
}
