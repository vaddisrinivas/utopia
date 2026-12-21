import { UserError } from "@utopia/util/say";
import HeatmapChart from "cyberchef/src/core/operations/HeatmapChart.mjs";
import HexDensityChart from "cyberchef/src/core/operations/HexDensityChart.mjs";
import { args } from "./cc";
import { b64, file, isBytes, str, utf8, type Bytes, type Tool } from "./kit";
import { decode, mk } from "./chef-g-p-lib";
import { decodeImage, encodeImage } from "./image-formats";
import { encodePng } from "./image-png";
import { renderSvg } from "./image-svg";
import { sniff } from "./files-media-sniff";

// Charts and media: heatmap and hexbin density charts as SVG, greyscale/sepia image filter, Open Graph card, media preview.

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Charts: CyberChef's d3 heatmap / hexbin. It reads the first two columns of comma/line-feed text, so the chosen columns
// (names or indexes, any row/column delimiter) are picked here first; a header row is one with a non-number cell.
function points(text: string, rowSep: string, colSep: string, cols: string) {
  const rs = rowSep === "\\n" || !rowSep ? /\r?\n/ : rowSep === "\\r\\n" ? "\r\n" : rowSep, cs = colSep === "\\t" ? "\t" : colSep || ",";
  const rows = text.split(rs).map((r) => r.split(cs).map((c) => c.trim())).filter((r) => r.length >= 2 && r.some(Boolean));
  if (!rows.length) throw new UserError("Give data as one x,y pair per line");
  const header = rows[0].some((c) => c !== "" && isNaN(Number(c))) ? rows.shift()! : null;
  const [xi, yi] = (cols || "0,1").split(",").map((c) => { const n = c.trim(), k = header ? header.indexOf(n) : -1; return k >= 0 ? k : Number(n) || 0; });
  const pts = rows.map((r) => [r[xi], r[yi]]).filter(([x, y]) => x !== "" && y !== "" && isFinite(Number(x)) && isFinite(Number(y)));
  if (!pts.length) throw new UserError("No numeric x,y values found");
  return { csv: [...(header ? [[header[xi] ?? "x", header[yi] ?? "y"]] : []), ...pts].map((r) => r.join(",")).join("\n"), header: !!header };
}
function chart(Op: typeof HeatmapChart, i: Record<string, unknown>, more: Record<string, unknown>, name: string) {
  const { csv, header } = points(String(i.data ?? "").trim(), String(i.rowDelimiter ?? ""), String(i.colDelimiter ?? ""), String(i.columns ?? "")), op = new Op();
  let svg: string = op.run(csv, args(op, { "Record delimiter": "Line feed", "Field delimiter": "Comma", "Use column headers as labels": header, "X label": "x", "Y label": "y", "Min colour value": i.minColour, "Max colour value": i.maxColour, ...more }));
  // Counts written in the cells (CyberChef only puts them in tooltips).
  if (i.showCounts) svg = svg.replace(/<rect [^>]*? x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"[^>]*><title[^>]*>Count: (\d+)[^<]*<\/title><\/rect>/g, (m, x, y, w, h, n) => (+n ? `${m}<text x="${+x + +w / 2}" y="${+y + +h / 2 + 4}" text-anchor="middle" font-size="10">${n}</text>` : m));
  return file(name, svg.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '), "image/svg+xml");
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
const counts = (o: unknown) => [...str((o as Bytes).data).matchAll(/fill="(rgb\([^"]+\))"[^>]*><title[^>]*>Count: (\d+)/g)].map((m) => `${m[1]}:${m[2]}`);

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
    run: (i) => chart(HeatmapChart, i, { "Number of vertical bins": Number(i.yBins) || 25, "Number of horizontal bins": Number(i.xBins) || 25 }, "heatmap.svg"),
    tests: [
      [{ data: "0,0\n0,0\n1,1", xBins: 2, yBins: 2, minColour: "#000000", maxColour: "#ffffff" }, (o) => counts(o).join(" ") === "rgb(255, 255, 255):2 rgb(0, 0, 0):0 rgb(0, 0, 0):0 rgb(119, 119, 119):1"],
      [{ data: SAMPLE, xBins: 4, yBins: 4, showCounts: true }, (o) => { const s = str((o as Bytes).data); return counts(o).length === 16 && s.includes(">x</text>") && s.includes(">y</text>") && (o as Bytes).mime === "image/svg+xml"; }],
      [{ data: "name;t;v|a;0;9|b;0;9|c;1;7", rowDelimiter: "|", colDelimiter: ";", columns: "v,t", xBins: 2, yBins: 2, minColour: "#000000", maxColour: "#ffffff" }, (o) => { const s = str((o as Bytes).data); return counts(o).join(" ") === "rgb(0, 0, 0):0 rgb(255, 255, 255):2 rgb(119, 119, 119):1 rgb(0, 0, 0):0" && s.includes(">v</text>") && s.includes(">t</text>") && !s.includes("text-anchor=\"middle\" font-size=\"10\">"); }],
      [{ data: "0,0\n0,0\n1,1", xBins: 2, yBins: 2, showCounts: true }, (o) => [...str((o as Bytes).data).matchAll(/<text x="([^"]+)" y="([^"]+)" text-anchor="middle" font-size="10">(\d+)<\/text>/g)].map((m) => m.slice(1).join(",")).join(" ") === "117.5,341.5,2 352.5,116.5,1"],
    ],
  }),
  mk({
    id: "hex-density-chart", name: "Hex Density Chart", summary: "Draw x,y points as a hexagonal-bin density chart (SVG): darker hexagons hold more points.", group: "data",
    in: [...chartIns, { name: "radius", label: "Hexagon radius (px)", kind: "number", value: 20 }, { name: "drawEdges", label: "Draw empty hexagon edges", kind: "bool", value: false }],
    run: (i) => chart(HexDensityChart, i, { "Pack radius": Number(i.radius) || 20, "Draw radius": Number(i.radius) || 20, "Draw hexagon edges": !!i.drawEdges, "Draw empty hexagons within data boundaries": !!i.drawEdges }, "hex-density.svg"),
    tests: [
      [{ data: "0,0\n0,0\n0,0\n10,10", radius: 10, minColour: "#000000", maxColour: "#ffffff" }, (o) => counts(o).sort().join(" ") === "rgb(255, 255, 255):3 rgb(78, 78, 78):1"],
      [{ data: SAMPLE, drawEdges: true }, (o) => str((o as Bytes).data).startsWith("<svg") && counts(o).length === 2],
    ],
  }),
  mk({
    id: "image-filter", name: "Image Filter", summary: "Turn a photo greyscale or sepia (PNG, JPEG, GIF, BMP, WebP, TIFF in; PNG out).", group: "image",
    in: [{ name: "image", kind: "file" }, { name: "filter", kind: "choice", options: ["Greyscale", "Sepia"], value: "Greyscale" }],
    run: (i) => {
      if (!isBytes(i.image)) throw new UserError("Pick an image");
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
      if (!data.length) throw new UserError("Pick a file or paste Base64/hex data");
      const k = sniff(data, isBytes(i.media) ? i.media.name : "");
      if (!/^(audio|video|image)\//.test(k.mime)) throw new UserError("This looks like {a0}, not audio, video or an image", { a0: k.what });
      return file(`${isBytes(i.media) ? i.media.name.replace(/\.[^.]+$/, "") : "media"}.${k.ext}`, data, k.mime);
    },
    tests: [
      [{ text: b64(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 36, 0, 0, 0, ...utf8("WAVEfmt "), 16, 0, 0, 0, 1, 0, 1, 0, 0x40, 0x1f, 0, 0, 0x80, 0x3e, 0, 0, 2, 0, 16, 0, ...utf8("data"), 0, 0, 0, 0])) }, (o) => (o as Bytes).mime === "audio/wav" && (o as Bytes).name === "media.wav" && (o as Bytes).data.length === 44],
      [{ media: png(1, 1, [[1, 2, 3, 255]]) }, (o) => (o as Bytes).mime === "image/png" && (o as Bytes).name === "test.png"],
      [{ text: "4944330300000000000a", textFormat: "Hex" }, (o) => (o as Bytes).mime === "audio/mpeg"],
    ],
  }),
];
