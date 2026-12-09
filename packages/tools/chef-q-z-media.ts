import RandomizeColourPalette from "cyberchef/src/core/operations/RandomizeColourPalette.mjs";
import ScatterChart from "cyberchef/src/core/operations/ScatterChart.mjs";
import SeriesChart from "cyberchef/src/core/operations/SeriesChart.mjs";
import ViewBitPlane from "cyberchef/src/core/operations/ViewBitPlane.mjs";
import { decodePng, PNG_SIG, rawPng } from "./image-png";
import { qr } from "./image-qr";
import { sha256 } from "@noble/hashes/sha2.js";
import { b64, file, hex, isBytes, utf8, type Bytes, type Field, type Inputs, type Tool } from "./kit";
import { bytesOf, delimIn, latin1, opRun, T } from "./chef-q-z";

// Image tools and SVG charts (CyberChef ops over Jimp and d3), placeholders, viewport units and Wi-Fi QR codes.

const imgIn: Field = { name: "image", kind: "file", accept: "image/png,image/bmp" };
const IMAGE_TYPES: [string, string, (b: Uint8Array) => boolean][] = [
  ["png", "image/png", (b) => PNG_SIG.every((x, i) => b[i] === x)], ["jpg", "image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff], ["gif", "image/gif", (b) => String.fromCharCode(...b.subarray(0, 4)) === "GIF8"],
  ["bmp", "image/bmp", (b) => b[0] === 0x42 && b[1] === 0x4d], ["webp", "image/webp", (b) => String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP"],
  ["ico", "image/x-icon", (b) => b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0], ["tif", "image/tiff", (b) => (b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42)],
  ["svg", "image/svg+xml", (b) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 1024)))],
  ["avif", "image/avif", (b) => String.fromCharCode(...b.subarray(4, 12)) === "ftypavif"], ["heic", "image/heic", (b) => /^ftyphei[cx]$/.test(String.fromCharCode(...b.subarray(4, 12)))],
];

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const png = async (Op: unknown, i: Inputs, name: string, a: Record<string, unknown>) => {
  try { return file(name, new Uint8Array((await opRun(Op, i.image.data.slice().buffer, a)) as ArrayBuffer), "image/png"); } catch (e) { return `Error: ${(e as Error).message}`; }
};
const FIELDS = ["Space", "Comma", "Semi-colon", "Colon", "Tab"];
/** A CyberChef d3 chart op: its SVG as a file. */
const svg = async (Op: unknown, i: Inputs, a: Record<string, unknown>) => {
  try { return file("chart.svg", String(await opRun(Op, String(i.data ?? "").replace(/\r?\n$/, ""), { "Field delimiter": FIELDS.includes(i.fieldDelimiter) ? i.fieldDelimiter : "Comma", "X label": i.xLabel, ...a })).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '), "image/svg+xml"); } catch (e) { return `Error: ${(e as Error).message}`; }
};
const chartIn = (extra: Field[]): Field[] => [{ name: "data", kind: "long" }, delimIn("Comma", "fieldDelimiter"), { name: "headings", kind: "bool", label: "First row is headings" }, { name: "xLabel", value: "" }, { name: "yLabel", value: "" }, ...extra];
const svgHas = (...parts: string[]) => (o: unknown) => isBytes(o) && o.mime === "image/svg+xml" && parts.every((p) => new TextDecoder().decode(o.data).includes(p));

// ---- QR codes (byte mode, via image-qr) ----
const ECL = ["L", "M", "Q", "H"] as const;
export const qrMatrix = (text: Uint8Array, e: number) => qr(text, ECL[e]);
export function qrSvg(M: boolean[][], border = 4) {
  const n = M.length + border * 2, d = M.flatMap((row, y) => row.map((on, x) => (on ? `M${x + border},${y + border}h1v1h-1z` : ""))).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
export function qrPng(M: boolean[][], scale = 8, border = 4) {
  const n = (M.length + border * 2) * scale, rgba = new Uint8Array(n * n * 4).fill(255);
  M.forEach((row, y) => row.forEach((on, x) => { if (!on) return; for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) { const o = (((y + border) * scale + dy) * n + (x + border) * scale + dx) * 4; rgba[o] = rgba[o + 1] = rgba[o + 2] = 0; } }));
  return rawPng(n, n, rgba);
}
const wifiEsc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
export const wifiPayload = (i: Inputs) => {
  const t = i.encryption === "None" ? "nopass" : i.encryption === "WEP" ? "WEP" : "WPA";
  return `WIFI:T:${t};S:${wifiEsc(String(i.ssid ?? ""))};${t === "nopass" ? "" : `P:${wifiEsc(String(i.password ?? ""))};`}${i.hidden ? "H:true;" : ""};`;
};

// WIFI:T:WPA;S:Home;P:secret123;; at level M is version 3 (29×29). This SVG was rendered and decoded back with zbar; its SHA-256:
const QR_SHA = "6d3d7008cc261b2584a37dee59f6c47940a6080da77dcee458f5ba498da2d227";
const QR_SVG_OK = (svg: string) => svg.includes('viewBox="0 0 37 37"') && hex(sha256(utf8(svg))) === QR_SHA;
// Test fixtures: tiny PNGs written by Python's zlib (independent of this codec).
const PNG_RGB = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP8zwACTIz/GRgZ/gMAEyADA05WBcoAAAAASUVORK5CYII=";
const PNG_PAL = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAABAgMAAACEUudeAAAADFBMVEUAAAD/AAAA/wAAAP+bwBPcAAAACklEQVR4nGOQBgAAHQAcjvT1IQAAAABJRU5ErkJggg==";
const img = (data: string, name = "t.png"): Bytes => ({ name, mime: "image/png", data: bytesOf(data, "Base64") });
const decoded = (o: unknown) => { if (!isBytes(o)) return null; const d = decodePng(o.data); return { width: d.w, height: d.h, rgba: new Uint8Array(d.d.buffer, d.d.byteOffset, d.d.length) }; };

export const tools: Tool[] = [
  T({
    id: "randomize-colour-palette", name: "Randomize Colour Palette", summary: "Give every distinct colour in an image a random new colour, revealing hidden near-identical shades (PNG/BMP).", group: "image",
    in: [imgIn, { name: "seed", value: "", hint: "same seed, same colours (empty = random)" }],
    run: (i) => png(RandomizeColourPalette, i, "randomised.png", { Seed: String(i.seed ?? "") }),
    tests: [
      [{ image: img(PNG_RGB), seed: "x" }, (o) => { const d = decoded(o)!, px = (k: number) => [...d.rgba.subarray(k * 4, k * 4 + 3)].join(); return d.width === 2 && d.height === 2 && px(0) === px(1) && px(0) !== px(2) && px(2) !== px(3) && px(0) !== "255,0,0"; }],
      [{ image: img(PNG_PAL), seed: "x" }, (o) => { const d = decoded(o)!; return d.width === 4 && new Set([0, 1, 2, 3].map((k) => [...d.rgba.subarray(k * 4, k * 4 + 3)].join())).size === 4; }],
    ],
  }),
  T({
    id: "view-bit-plane", name: "View Bit Plane", summary: "Show one bit of one colour channel as a black-and-white image (finds steganography) (PNG/BMP).", group: "image",
    in: [imgIn, { name: "colour", kind: "choice", options: ["Red", "Green", "Blue", "Alpha"], value: "Red" }, { name: "bit", kind: "number", value: 0, label: "Bit (0 = least significant)" }],
    run: (i) => png(ViewBitPlane, i, `bitplane-${i.colour}-${i.bit}.png`, { Colour: i.colour, Bit: Math.max(0, Math.min(7, Math.floor(+i.bit) || 0)) }),
    tests: [
      // PNG_RGB pixels: red, red / green, blue.
      [{ image: img(PNG_RGB), colour: "Red", bit: 7 }, (o) => [...decoded(o)!.rgba].join() === "0,0,0,255,0,0,0,255,255,255,255,255,255,255,255,255"],
      [{ image: img(PNG_PAL), colour: "Green", bit: 0 }, (o) => [...decoded(o)!.rgba].filter((_, k) => k % 4 === 0).join() === "255,255,0,255"],
    ],
  }),
  T({
    id: "render-image", name: "Render Image", summary: "Turn Base64, hex or raw image data back into a viewable image file.", group: "image",
    in: [{ name: "input", kind: "long" }, { name: "inputFormat", kind: "choice", options: ["Base64", "Hex", "Latin-1"], value: "Base64" }],
    run: (i) => {
      const b = bytesOf(String(i.input ?? "").replace(/^data:[^,]*,/, ""), i.inputFormat), t = IMAGE_TYPES.find(([, , ok]) => b.length > 3 && ok(b));
      return t ? file(`image.${t[0]}`, b, t[1]) : "Error: that data isn't a recognised image (PNG, JPEG, GIF, BMP, WebP, ICO, TIFF, SVG, AVIF, HEIC)";
    },
    tests: [
      [{ input: `data:image/png;base64,${PNG_RGB}` }, (o) => isBytes(o) && o.mime === "image/png" && o.name === "image.png" && o.data.length === 77],
      [{ input: b64(utf8('<svg xmlns="http://www.w3.org/2000/svg"/>')) }, (o) => isBytes(o) && o.mime === "image/svg+xml"],
      [{ input: "47494638396101000100", inputFormat: "Hex" }, (o) => isBytes(o) && o.name === "image.gif"],
      [{ input: "aGVsbG8=" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "render-pdf", name: "Render PDF", summary: "Turn Base64, hex or raw PDF data back into a PDF file you can open.", group: "pdf",
    in: [{ name: "input", kind: "long" }, { name: "inputFormat", kind: "choice", options: ["Base64", "Hex", "Latin-1"], value: "Base64" }],
    run: (i) => {
      const b = bytesOf(String(i.input ?? "").replace(/^data:[^,]*,/, ""), i.inputFormat), at = latin1(b.subarray(0, 1024)).indexOf("%PDF-");
      return at >= 0 ? file("document.pdf", b.subarray(at), "application/pdf") : "Error: that data isn't a PDF (no %PDF- header)";
    },
    tests: [[{ input: b64(utf8("%PDF-1.4\n%%EOF")) }, (o) => isBytes(o) && o.mime === "application/pdf" && o.data.length === 14], [{ input: "aGVsbG8=" }, "Error: that data isn't a PDF (no %PDF- header)"]],
  }),
  T({
    id: "scatter-chart", name: "Scatter Chart", summary: "Plot x,y pairs (one per line) as an SVG scatter chart.", group: "data",
    in: chartIn([{ name: "colour", value: "#4e79a7" }, { name: "radius", kind: "number", value: 4, label: "Point radius" }, { name: "colourInInput", kind: "bool", label: "Third column is a colour" }]),
    run: (i) => svg(ScatterChart, i, { "Use column headers as labels": !!i.headings, "Y label": i.yLabel, Colour: i.colour, "Point radius": Number(i.radius) || 4, "Use colour from third column": !!i.colourInInput }),
    tests: [
      [{ data: "0,0\n10,10\n5,2.5" }, svgHas("<svg", 'cx="39.166666666666664" cy="412.5" r="4" fill="#4e79a7"')],
      [{ data: "x y c\n1 1 red\n2 4 blue", fieldDelimiter: "Space", headings: true, colourInInput: true }, svgHas('fill="red"', 'fill="blue"')],
      [{ data: "a,b" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "series-chart", name: "Series Chart", summary: "Plot one or more named series (rows of series,x,y) as an SVG line chart.", group: "data",
    in: chartIn([{ name: "radius", kind: "number", value: 2, label: "Point radius" }]),
    run: (i) => svg(SeriesChart, i, { "Point radius": Number(i.radius) || 2 }),
    tests: [
      [{ data: "cats,0,0\ncats,10,10\ndogs,0,10\ndogs,10,0" }, svgHas("<svg", ">cats</text>", ">dogs</text>", 'stroke="mediumseagreen"', 'stroke=" dodgerblue"')],
      [{ data: "only,1,2" }, svgHas("<svg", "<circle")],
    ],
  }),
  T({
    id: "svg-placeholder-generator", name: "SVG Placeholder Generator", summary: "Make a placeholder image of any size as SVG, with its dimensions or your text.", group: "design",
    in: [{ name: "width", kind: "number", value: 600 }, { name: "height", kind: "number", value: 350 }, { name: "background", value: "#cccccc" }, { name: "textColour", value: "#333333" }, { name: "fontSize", kind: "number", value: 26 }, { name: "text", value: "", hint: "default: WIDTHxHEIGHT" }, { name: "output", kind: "choice", options: ["SVG code", "Data URI", "File"], value: "SVG code" }],
    run: (i) => {
      const w = Math.max(1, Math.round(+i.width) || 600), h = Math.max(1, Math.round(+i.height) || 350), text = xmlEsc(String(i.text || `${w}x${h}`));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${xmlEsc(String(i.background))}"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" font-size="${+i.fontSize || 26}px" fill="${xmlEsc(String(i.textColour))}">${text}</text></svg>`;
      return i.output === "Data URI" ? `data:image/svg+xml;base64,${b64(utf8(svg))}` : i.output === "File" ? file(`placeholder-${w}x${h}.svg`, svg, "image/svg+xml") : svg;
    },
    tests: [
      [{ width: 300, height: 150 }, '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150" viewBox="0 0 300 150"><rect width="300" height="150" fill="#cccccc"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" font-size="26px" fill="#333333">300x150</text></svg>'],
      [{ width: 10, height: 10, text: "<hi>", output: "Data URI" }, (o) => String(o).startsWith("data:image/svg+xml;base64,") && atob(String(o).split(",")[1]).includes("&lt;hi&gt;")],
    ],
  }),
  T({
    id: "viewport-calculator", name: "Viewport Unit Calculator", summary: "Convert between pixels and vw / vh / vmin / vmax for a given screen size.", group: "design",
    in: [{ name: "value", kind: "number", value: 16 }, { name: "unit", kind: "choice", options: ["px", "vw", "vh", "vmin", "vmax"], value: "px" }, { name: "viewportWidth", kind: "number", value: 1440 }, { name: "viewportHeight", kind: "number", value: 900 }],
    run: (i) => {
      const w = +i.viewportWidth, h = +i.viewportHeight, v = +i.value;
      if (!(w > 0 && h > 0) || !Number.isFinite(v)) return "Error: enter a value and a positive viewport size";
      const per: Record<string, number> = { px: 1, vw: w / 100, vh: h / 100, vmin: Math.min(w, h) / 100, vmax: Math.max(w, h) / 100 }, px = v * per[i.unit];
      return Object.fromEntries(Object.entries(per).map(([k, f]) => [k, +(px / f).toFixed(4)]));
    },
    tests: [[{ value: 36 }, { px: 36, vw: 2.5, vh: 4, vmin: 4, vmax: 2.5 }], [{ value: 10, unit: "vw", viewportWidth: 1440, viewportHeight: 900 }, { px: 144, vw: 10, vh: 16, vmin: 16, vmax: 10 }], [{ value: 1, viewportWidth: 0 }, "Error: enter a value and a positive viewport size"]],
  }),
  T({
    id: "wifi-qr-code-generator", name: "Wi-Fi QR Code Generator", summary: "Make a QR code that joins a Wi-Fi network when scanned.", group: "network",
    in: [{ name: "ssid", label: "Network name (SSID)" }, { name: "password", kind: "secret" }, { name: "encryption", kind: "choice", options: ["WPA/WPA2/WPA3", "WEP", "None"], value: "WPA/WPA2/WPA3" }, { name: "hidden", kind: "bool", label: "Hidden network" }, { name: "errorCorrection", kind: "choice", options: [...ECL], value: "M" }, { name: "output", kind: "choice", options: ["SVG", "PNG", "Wi-Fi text"], value: "SVG" }],
    run: (i) => {
      if (!String(i.ssid ?? "")) return "Error: enter the network name";
      const p = wifiPayload(i);
      if (i.output === "Wi-Fi text") return p;
      const M = qrMatrix(utf8(p), Math.max(0, ECL.indexOf(i.errorCorrection)));
      return i.output === "PNG" ? file("wifi-qr.png", qrPng(M), "image/png") : file("wifi-qr.svg", qrSvg(M), "image/svg+xml");
    },
    tests: [
      [{ ssid: "Home;Net", password: 'p@ss"word', output: "Wi-Fi text" }, 'WIFI:T:WPA;S:Home\\;Net;P:p@ss\\"word;;'],
      [{ ssid: "Cafe", encryption: "None", hidden: true, output: "Wi-Fi text" }, "WIFI:T:nopass;S:Cafe;H:true;;"],
      [{ ssid: "Home", password: "secret123" }, (o) => isBytes(o) && QR_SVG_OK(new TextDecoder().decode(o.data))],
      [{ ssid: "Home", password: "secret123", output: "PNG", errorCorrection: "H" }, (o) => { const d = decoded(o); return !!d && d.width === (33 + 8) * 8 && d.rgba[(4 * 8 * d.width + 4 * 8) * 4] === 0; }],
      [{ ssid: "" }, "Error: enter the network name"],
    ],
  }),
];
