// A page as vector SVG from pdf.js: paths and colours from its operator list, images as PNG, text as real <text> from
// its text layer (system fonts, stretched to the PDF's widths), clipping paths as <clipPath> (text too: each text item takes the clips
// active where its run starts). Limits: no shadings or patterns.
import { encode as pngEncode } from "fast-png";
import { OPS, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { b64 } from "./kit";

const n = (v: number) => +v.toFixed(3);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "");
const mat = (m: number[]) => `matrix(${m.map(n).join(" ")})`;
type Img = { width: number; height: number; kind: number; data?: Uint8Array };
const png = (im: Img) => { const c = im.kind === 3 ? 4 : im.kind === 2 ? 3 : 1, data = im.kind === 1 ? Uint8Array.from({ length: im.width * im.height }, (_, j) => ((im.data![(j % im.width >> 3) + Math.floor(j / im.width) * ((im.width + 7) >> 3)] >> (7 - ((j % im.width) & 7))) & 1) * 255) : im.data!; return `data:image/png;base64,${b64(pngEncode({ width: im.width, height: im.height, data, channels: c }))}`; };
/** DrawOPS (moveTo 0, lineTo 1, curveTo 2, quadraticCurveTo 3, closePath 4) → SVG path data. */
function pathD(d: ArrayLike<number>): string {
  let s = "";
  for (let i = 0; i < d.length; ) {
    const k = d[i++], take = [2, 2, 6, 4, 0][k] ?? 0;
    s += "MLCQZ"[k] + Array.from({ length: take }, (_, j) => n(d[i + j])).join(" ");
    i += take;
  }
  return s;
}
const FILL = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]), STROKE = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

type M = number[];
const mul = (m: M, k: M): M => [m[0] * k[0] + m[1] * k[2], m[0] * k[1] + m[1] * k[3], m[2] * k[0] + m[3] * k[2], m[2] * k[1] + m[3] * k[3], m[4] * k[0] + m[5] * k[2] + k[4], m[4] * k[1] + m[5] * k[3] + k[5]];
const ID: M = [1, 0, 0, 1, 0, 0];
const TEXT = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);

export async function pageSVG(page: PDFPageProxy): Promise<string> {
  type St = { fill: string; stroke: string; lw: number; dash: number[]; open: number; ctm: M; clips: string[] };
  const vp = page.getViewport({ scale: 1 }), ol = await page.getOperatorList(), body: string[] = [], defs: string[] = [], stack: St[] = [], runs: { x: number; y: number; clips: string[] }[] = [];
  let st: St = { fill: "#000000", stroke: "#000000", lw: 1, dash: [], open: 0, ctm: ID, clips: [] }, clip: "nonzero" | "evenodd" | undefined, ids = 0, tlm: M = ID, lead = 0;
  const move = (x: number, y: number) => { tlm = mul([1, 0, 0, 1, x, y], tlm); };
  for (const [i, f] of ol.fnArray.entries()) {
    const a = ol.argsArray[i];
    if (f === OPS.save) { stack.push(st); st = { ...st, open: 0 }; }
    else if (f === OPS.restore) { body.push("</g>".repeat(st.open)); st = stack.pop() ?? st; }
    else if (f === OPS.transform) { body.push(`<g transform="${mat(a)}">`); st.open++; st.ctm = mul(Array.from(a as M), st.ctm); }
    else if (f === OPS.setFillRGBColor) st.fill = a[0];
    else if (f === OPS.setStrokeRGBColor) st.stroke = a[0];
    else if (f === OPS.setLineWidth) st.lw = a[0];
    else if (f === OPS.setDash) st.dash = a[0];
    else if (f === OPS.clip || f === OPS.eoClip) clip = f === OPS.eoClip ? "evenodd" : "nonzero";
    else if (f === OPS.beginText) tlm = ID;
    else if (f === OPS.setTextMatrix) tlm = Array.from(a[0] ?? a) as M;
    else if (f === OPS.setLeading) lead = a[0];
    else if (f === OPS.moveText) move(a[0], a[1]);
    else if (f === OPS.setLeadingMoveText) { lead = -a[1]; move(a[0], a[1]); }
    else if (f === OPS.nextLine) move(0, -lead);
    else if (TEXT.has(f)) { if (f !== OPS.showText && f !== OPS.showSpacedText) move(0, -lead); const m = mul(tlm, st.ctm); runs.push({ x: m[4], y: m[5], clips: st.clips }); }
    if (f === OPS.constructPath && clip) { // W/W* apply after the path is painted; everything until the matching Q is clipped
      const id = `c${++ids}`, d = pathD(a[1][0]);
      body.push(`<clipPath id="${id}"><path d="${d}" clip-rule="${clip}"/></clipPath><g clip-path="url(#${id})">`); st.open++;
      defs.push(`<clipPath id="${id}p"><path transform="${mat(st.ctm)}" d="${d}" clip-rule="${clip}"/></clipPath>`); // the same clip in page space, for text
      st.clips = [...st.clips, `${id}p`]; clip = undefined;
      if (!(FILL.has(a[0]) || STROKE.has(a[0]))) continue;
    }
    if (f === OPS.constructPath && (FILL.has(a[0]) || STROKE.has(a[0]))) {
      const fill = FILL.has(a[0]), stroke = STROKE.has(a[0]);
      body.push(`<path d="${pathD(a[1][0])}" fill="${fill ? st.fill : "none"}"${a[0] === OPS.eoFill || a[0] === OPS.eoFillStroke ? ' fill-rule="evenodd"' : ""}${stroke ? ` stroke="${st.stroke}" stroke-width="${n(st.lw || 0.3)}"${st.dash.length ? ` stroke-dasharray="${st.dash.map(n).join(" ")}"` : ""}` : ""}/>`);
    } else if (f === OPS.paintImageXObject) {
      const im = await new Promise<Img>((ok) => (String(a[0]).startsWith("g_") ? page.commonObjs : page.objs).get(a[0], ok as never));
      if (im?.data) body.push(`<image width="1" height="1" preserveAspectRatio="none" transform="matrix(1 0 0 -1 0 1)" href="${png(im)}"/>`);
    }
  }
  body.push("</g>".repeat(st.open));
  const tc = await page.getTextContent();
  for (const t of tc.items) {
    if (!("str" in t) || !t.str.trim()) continue;
    const [a, b, c, d, e, f] = t.transform, size = Math.hypot(c, d) || 1, fam = tc.styles[t.fontName]?.fontFamily ?? "sans-serif";
    const run = runs.reduce<(typeof runs)[number] | undefined>((best, r) => (Math.hypot(r.x - e, r.y - f) < 0.5 && (!best || r.clips.length > best.clips.length) ? r : best), undefined), clips = run?.clips ?? [];
    body.push(clips.map((id) => `<g clip-path="url(#${id})">`).join("") + `<text transform="${mat([a / size, b / size, -c / size, -d / size, e, f])}" font-size="${n(size)}" font-family="${esc(fam)}" textLength="${n(t.width)}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${esc(t.str)}</text>` + "</g>".repeat(clips.length));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(vp.width)} ${n(vp.height)}" width="${n(vp.width)}pt" height="${n(vp.height)}pt"><rect width="100%" height="100%" fill="#fff"/><g transform="${mat(vp.transform)}">${defs.join("")}${body.join("\n")}</g></svg>`;
}
