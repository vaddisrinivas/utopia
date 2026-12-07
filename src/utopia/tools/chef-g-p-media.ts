import { b64, file, isBytes, str, utf8, type Bytes, type Tool } from "./kit";
import { decode, mk } from "./chef-g-p-lib";
import { decodeImage, encodeImage } from "./image-formats";
import { encodePng } from "./image-png";
import { renderSvg } from "./image-svg";
import { sniff } from "./files-media-sniff";

// Charts and media: heatmap and hexbin density charts as SVG, greyscale/sepia image filter, Open Graph card, media preview.

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hexRgb = (h: string): [number, number, number] => { const m = String(h).trim().replace(/^#/, "").match(/^([0-9a-f]{6}|[0-9a-f]{3})$/i); if (!m) throw new Error(`Colour must be #rrggbb, got ${h}`); const x = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1]; return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)) as [number, number, number]; };
const mix = (a: string, b: string, t: number) => { const p = hexRgb(a), q = hexRgb(b); return "#" + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, "0")).join(""); };
const fmt = (n: number) => String(+n.toPrecision(4));

function points(text: string, rowSep: string, colSep: string, cols: string) {
  const rs = rowSep === "\\n" ? /\r?\n/ : rowSep, cs = colSep === "\\t" ? "\t" : colSep || ",";
  const rows = String(text ?? "").split(rs).map((r) => r.split(cs).map((c) => c.trim())).filter((r) => r.length >= 2 && r.some(Boolean));
  if (!rows.length) throw new Error("Give data as one x,y pair per line");
  const header = rows[0].some((c) => c !== "" && isNaN(Number(c))) ? rows.shift()! : null;
  const [xi, yi] = cols.split(",").map((c) => { const n = c.trim(); const k = header ? header.indexOf(n) : -1; return k >= 0 ? k : Number(n) || 0; });
  const pts = rows.map((r) => [Number(r[xi]), Number(r[yi])]).filter(([x, y]) => isFinite(x) && isFinite(y));
  if (!pts.length) throw new Error("No numeric x,y values found");
  return { pts, xName: header?.[xi] ?? "x", yName: header?.[yi] ?? "y" };
}
const range = (v: number[]) => { const lo = Math.min(...v), hi = Math.max(...v); return [lo, hi === lo ? lo + 1 : hi]; };
const W = 640, H = 480, M = { l: 60, r: 90, t: 20, b: 50 }, PW = W - M.l - M.r, PH = H - M.t - M.b;
function frame(xName: string, yName: string, [x0, x1]: number[], [y0, y1]: number[], minC: string, maxC: string, maxN: number, body: string) {
  const ticks = (a: number, b: number) => Array.from({ length: 5 }, (_, i) => a + ((b - a) * i) / 4);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="sans-serif" font-size="11">
<rect width="${W}" height="${H}" fill="#ffffff"/>
<defs><linearGradient id="legend" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${minC}"/><stop offset="1" stop-color="${maxC}"/></linearGradient></defs>
${body}
<g stroke="#333" fill="none"><line x1="${M.l}" y1="${M.t + PH}" x2="${M.l + PW}" y2="${M.t + PH}"/><line x1="${M.l}" y1="${M.t}" x2="${M.l}" y2="${M.t + PH}"/></g>
${ticks(x0, x1).map((v, i) => `<text x="${M.l + (PW * i) / 4}" y="${M.t + PH + 16}" text-anchor="middle">${fmt(v)}</text>`).join("")}
${ticks(y0, y1).map((v, i) => `<text x="${M.l - 6}" y="${M.t + PH - (PH * i) / 4 + 4}" text-anchor="end">${fmt(v)}</text>`).join("")}
<text x="${M.l + PW / 2}" y="${H - 10}" text-anchor="middle">${esc(xName)}</text>
<text x="14" y="${M.t + PH / 2}" text-anchor="middle" transform="rotate(-90 14 ${M.t + PH / 2})">${esc(yName)}</text>
<rect x="${W - 60}" y="${M.t}" width="16" height="${PH}" fill="url(#legend)" stroke="#333"/>
<text x="${W - 38}" y="${M.t + 10}">${maxN}</text><text x="${W - 38}" y="${M.t + PH}">0</text>
</svg>`;
}
const chartIns = [
  { name: "data", label: "Data (x,y per line)", kind: "long" as const },
  { name: "columns", label: "X and Y columns (names or indexes)", value: "0,1" },
  { name: "rowDelimiter", label: "Row delimiter", value: "\\n" },
  { name: "colDelimiter", label: "Column delimiter", value: "," },
  { name: "minColour", label: "Colour for few points", value: "#ffffff" },
  { name: "maxColour", label: "Colour for many points", value: "#0b4f9c" },
];
const SAMPLE = "x,y\n1,1\n1,1.2\n2,2\n2.1,2.2\n2.2,2.1\n5,5";

// Greyscale and sepia weights (ITU-R BT.709 luma; classic sepia matrix).
function filter(d: Uint8ClampedArray, kind: string) {
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    if (kind === "Greyscale") d[i] = d[i + 1] = d[i + 2] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    else { d[i] = Math.min(255, Math.round(0.393 * r + 0.769 * g + 0.189 * b)); d[i + 1] = Math.min(255, Math.round(0.349 * r + 0.686 * g + 0.168 * b)); d[i + 2] = Math.min(255, Math.round(0.272 * r + 0.534 * g + 0.131 * b)); }
  }
}
const pixel = (o: unknown, x: number, y: number) => { const im = decodeImage((o as Bytes).data), i = (y * im.w + x) * 4; return Array.from(im.d.slice(i, i + 4)); };
const png = (w: number, h: number, px: number[][]) => file("test.png", encodePng({ w, h, d: Uint8ClampedArray.from(px.flat()) }), "image/png");

function ogSvg(i: Record<string, unknown>) {
  const wrap = (s: string, max: number) => { const out: string[] = []; let line = ""; for (const w of s.split(/\s+/).filter(Boolean)) { if ((line + " " + w).trim().length > max && line) { out.push(line); line = w; } else line = (line + " " + w).trim(); } if (line) out.push(line); return out; };
  const title = wrap(String(i.title ?? ""), 28).slice(0, 3), sub = wrap(String(i.subtitle ?? ""), 56).slice(0, 2), y0 = 315 - (title.length * 84 + sub.length * 44) / 2 + 60;
  const fg = String(i.textColour || "#ffffff");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="Helvetica, Arial, sans-serif">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${esc(i.from)}"/><stop offset="1" stop-color="${esc(i.to)}"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#bg)"/>
${i.badge ? `<text x="80" y="${y0 - 70}" font-size="56">${esc(i.badge)}</text>` : ""}
${title.map((l, k) => `<text x="80" y="${y0 + k * 84}" font-size="72" font-weight="700" fill="${esc(fg)}">${esc(l)}</text>`).join("\n")}
${sub.map((l, k) => `<text x="80" y="${y0 + title.length * 84 + 10 + k * 44}" font-size="34" fill="${esc(fg)}" fill-opacity="0.85">${esc(l)}</text>`).join("\n")}
${i.site ? `<text x="80" y="580" font-size="28" fill="${esc(fg)}" fill-opacity="0.7">${esc(i.site)}</text>` : ""}
</svg>`;
}

export const tools: Tool[] = [
  mk({
    id: "heatmap-chart", name: "Heatmap Chart", summary: "Bin x,y points into a grid and draw a heatmap (SVG) where colour shows how many points fall in each cell.", group: "data",
    in: [...chartIns, { name: "xBins", label: "Columns of cells", kind: "number", value: 25 }, { name: "yBins", label: "Rows of cells", kind: "number", value: 25 }, { name: "showCounts", label: "Write counts in cells", kind: "bool", value: false }],
    run: (i) => {
      const { pts, xName, yName } = points(String(i.data ?? ""), String(i.rowDelimiter), String(i.colDelimiter), String(i.columns));
      const nx = Math.max(1, Math.min(200, Number(i.xBins) | 0)), ny = Math.max(1, Math.min(200, Number(i.yBins) | 0));
      const xr = range(pts.map((p) => p[0])), yr = range(pts.map((p) => p[1])), grid = Array.from({ length: ny }, () => new Array<number>(nx).fill(0));
      for (const [x, y] of pts) grid[Math.min(ny - 1, Math.floor(((y - yr[0]) / (yr[1] - yr[0])) * ny))][Math.min(nx - 1, Math.floor(((x - xr[0]) / (xr[1] - xr[0])) * nx))]++;
      const maxN = Math.max(...grid.flat()), cw = PW / nx, ch = PH / ny;
      const cells = grid.flatMap((row, r) => row.map((n, c) => {
        const x = M.l + c * cw, y = M.t + PH - (r + 1) * ch, fill = mix(String(i.minColour), String(i.maxColour), maxN ? n / maxN : 0);
        return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(cw)}" height="${fmt(ch)}" fill="${fill}" data-count="${n}"><title>${n}</title></rect>${i.showCounts && n ? `<text x="${fmt(x + cw / 2)}" y="${fmt(y + ch / 2 + 4)}" text-anchor="middle">${n}</text>` : ""}`;
      })).join("\n");
      return file("heatmap.svg", frame(xName, yName, xr, yr, String(i.minColour), String(i.maxColour), maxN, cells), "image/svg+xml");
    },
    tests: [
      [{ data: "0,0\n0,0\n1,1", xBins: 2, yBins: 2, minColour: "#000000", maxColour: "#ffffff" }, (o) => { const s = str((o as Bytes).data), cells = [...s.matchAll(/<rect x="[^"]+" y="([^"]+)" width="[^"]+" height="[^"]+" fill="(#[0-9a-f]{6})" data-count="(\d+)"/g)].map((m) => `${m[2]}:${m[3]}`); return cells.join(" ") === "#ffffff:2 #000000:0 #000000:0 #808080:1"; }],
      [{ data: SAMPLE, xBins: 4, yBins: 4, showCounts: true }, (o) => { const s = str((o as Bytes).data); return (s.match(/data-count=/g) ?? []).length === 16 && s.includes(">x</text>") && s.includes(">y</text>") && (o as Bytes).mime === "image/svg+xml"; }],
    ],
  }),
  mk({
    id: "hex-density-chart", name: "Hex Density Chart", summary: "Draw x,y points as a hexagonal-bin density chart (SVG): darker hexagons hold more points.", group: "data",
    in: [...chartIns, { name: "radius", label: "Hexagon radius (px)", kind: "number", value: 20 }, { name: "drawEdges", label: "Draw empty hexagon edges", kind: "bool", value: false }],
    run: (i) => {
      const { pts, xName, yName } = points(String(i.data ?? ""), String(i.rowDelimiter), String(i.colDelimiter), String(i.columns));
      const r = Math.max(3, Number(i.radius) || 20), w = Math.sqrt(3) * r, xr = range(pts.map((p) => p[0])), yr = range(pts.map((p) => p[1]));
      const bins = new Map<string, number>();
      for (const [x, y] of pts) {
        const px = ((x - xr[0]) / (xr[1] - xr[0])) * PW, py = PH - ((y - yr[0]) / (yr[1] - yr[0])) * PH;
        const q = ((Math.sqrt(3) / 3) * px - py / 3) / r, rr = ((2 / 3) * py) / r;
        let [cx, cz] = [Math.round(q), Math.round(rr)];
        const cy = Math.round(-q - rr), dx = Math.abs(cx - q), dy = Math.abs(cy - (-q - rr)), dz = Math.abs(cz - rr);
        if (dx > dy && dx > dz) cx = -cy - cz; else if (!(dy > dz)) cz = -cx - cy;
        bins.set(`${cx},${cz}`, (bins.get(`${cx},${cz}`) ?? 0) + 1);
      }
      const maxN = Math.max(...bins.values());
      const hex = (q: number, s: number) => { const cx = M.l + w * (q + s / 2), cy = M.t + 1.5 * r * s; return Array.from({ length: 6 }, (_, k) => { const a = (Math.PI / 180) * (60 * k - 30); return `${fmt(cx + r * Math.cos(a))},${fmt(cy + r * Math.sin(a))}`; }).join(" "); };
      const edges = i.drawEdges ? Array.from({ length: Math.ceil(PH / (1.5 * r)) + 1 }, (_, s) => Array.from({ length: Math.ceil(PW / w) + 2 }, (_, k) => { const q = k - Math.floor(s / 2); return bins.has(`${q},${s}`) ? "" : `<polygon points="${hex(q, s)}" fill="none" stroke="#ddd"/>`; }).join("")).join("\n") : "";
      const cells = [...bins].map(([k, n]) => { const [q, s] = k.split(",").map(Number); return `<polygon points="${hex(q, s)}" fill="${mix(String(i.minColour), String(i.maxColour), n / maxN)}" stroke="#fff" data-count="${n}"><title>${n}</title></polygon>`; }).join("\n");
      return file("hex-density.svg", frame(xName, yName, xr, yr, String(i.minColour), String(i.maxColour), maxN, `<g clip-path="none">${edges}\n${cells}</g>`), "image/svg+xml");
    },
    tests: [
      [{ data: "0,0\n0,0\n0,0\n10,10", radius: 10, minColour: "#000000", maxColour: "#ffffff" }, (o) => { const s = str((o as Bytes).data), counts = [...s.matchAll(/fill="(#[0-9a-f]{6})" stroke="#fff" data-count="(\d+)"/g)].map((m) => `${m[1]}:${m[2]}`).sort(); return counts.join(" ") === "#555555:1 #ffffff:3"; }],
      [{ data: SAMPLE, drawEdges: true }, (o) => { const s = str((o as Bytes).data); return s.startsWith("<svg") && (s.match(/<polygon/g) ?? []).length > 10 && (s.match(/data-count=/g) ?? []).length === 4; }],
    ],
  }),
  mk({
    id: "image-filter", name: "Image Filter", summary: "Turn a photo greyscale or sepia (PNG, JPEG, GIF, BMP, WebP, TIFF in; PNG out).", group: "image",
    in: [{ name: "image", kind: "file" }, { name: "filter", kind: "choice", options: ["Greyscale", "Sepia"], value: "Greyscale" }],
    run: (i) => {
      if (!isBytes(i.image)) throw new Error("Pick an image");
      const im = decodeImage(i.image.data);
      filter(im.d, String(i.filter));
      return file(i.image.name.replace(/\.[^.]+$/, "") + `-${String(i.filter).toLowerCase()}.png`, encodeImage(im, "png"), "image/png");
    },
    tests: [
      [{ image: png(2, 1, [[255, 0, 0, 255], [10, 200, 30, 128]]) }, (o) => JSON.stringify([pixel(o, 0, 0), pixel(o, 1, 0)]) === JSON.stringify([[54, 54, 54, 255], [147, 147, 147, 128]])],
      [{ image: png(1, 1, [[255, 0, 0, 255]]), filter: "Sepia" }, (o) => JSON.stringify(pixel(o, 0, 0)) === "[100,89,69,255]"],
      [{ image: png(1, 1, [[255, 255, 255, 255]]), filter: "Sepia" }, (o) => JSON.stringify(pixel(o, 0, 0)) === "[255,255,239,255]"],
    ],
  }),
  mk({
    id: "og-image-maker", name: "Open Graph Image (1200×630)", summary: "Make a 1200×630 social share card with a title, subtitle and gradient, as SVG or PNG.", group: "design",
    in: [{ name: "title", value: "My Great Article" }, { name: "subtitle" }, { name: "site", label: "Site name" }, { name: "badge", label: "Emoji or short tag" }, { name: "from", label: "Gradient start", value: "#4f46e5" }, { name: "to", label: "Gradient end", value: "#db2777" }, { name: "textColour", label: "Text colour", value: "#ffffff" }, { name: "format", kind: "choice", options: ["SVG", "PNG"], value: "SVG" }],
    run: (i) => {
      const svg = ogSvg(i);
      return i.format === "PNG" ? file("og-image.png", encodePng(renderSvg(svg, 1200, 630)), "image/png") : file("og-image.svg", svg, "image/svg+xml");
    },
    tests: [
      [{ title: "Hello & welcome to the show tonight", subtitle: "A <short> intro", site: "example.com" }, (o) => { const s = str((o as Bytes).data); return s.includes('width="1200" height="630"') && s.includes(">Hello &amp; welcome to the show<") && s.includes(">tonight<") && s.includes(">A &lt;short&gt; intro<") && s.includes(">example.com<"); }],
      [{ title: "PNG", format: "PNG", from: "#000000", to: "#000000" }, (o) => { const im = decodeImage((o as Bytes).data); return im.w === 1200 && im.h === 630 && JSON.stringify(Array.from(im.d.slice(0, 4))) === "[0,0,0,255]"; }],
    ],
  }),
  mk({
    id: "play-media", name: "Play Media", summary: "Recognise audio, video or image data from a file, Base64 or hex and open it for playback with the right type.", group: "files",
    in: [{ name: "media", kind: "file", optional: true }, { name: "text", label: "…or paste Base64 / hex", kind: "long" }, { name: "textFormat", label: "Pasted format", kind: "choice", options: ["Base64", "Hex"], value: "Base64" }],
    run: (i) => {
      const data = isBytes(i.media) ? i.media.data : decode(String(i.text ?? "").trim(), String(i.textFormat));
      if (!data.length) throw new Error("Pick a file or paste Base64/hex data");
      const k = sniff(data, isBytes(i.media) ? i.media.name : "");
      if (!/^(audio|video|image)\//.test(k.mime)) throw new Error(`This looks like ${k.what}, not audio, video or an image`);
      return file(`${isBytes(i.media) ? i.media.name.replace(/\.[^.]+$/, "") : "media"}.${k.ext}`, data, k.mime);
    },
    tests: [
      [{ text: b64(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 36, 0, 0, 0, ...utf8("WAVEfmt "), 16, 0, 0, 0, 1, 0, 1, 0, 0x40, 0x1f, 0, 0, 0x80, 0x3e, 0, 0, 2, 0, 16, 0, ...utf8("data"), 0, 0, 0, 0])) }, (o) => (o as Bytes).mime === "audio/wav" && (o as Bytes).name === "media.wav" && (o as Bytes).data.length === 44],
      [{ media: png(1, 1, [[1, 2, 3, 255]]) }, (o) => (o as Bytes).mime === "image/png" && (o as Bytes).name === "test.png"],
      [{ text: "4944330300000000000a", textFormat: "Hex" }, (o) => (o as Bytes).mime === "audio/mpeg"],
    ],
  }),
];
