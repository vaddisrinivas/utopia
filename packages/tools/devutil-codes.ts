import { UserError } from "@utopia/util/say";
import bwip from "bwip-js/generic";
import { rawPng } from "./image-png";
import { qr as qrGrid } from "./image-qr";
import { file, type Bytes, type Tool } from "./kit";
import { bool, ch, N, nf, S, T, txt } from "./devutil-lib";
import { CODES } from "./devutil-fixtures";

/** px: w*h gray bytes (channels 1) or RGBA bytes (channels 4). */
export const png = (w: number, h: number, px: Uint8Array, channels: 1 | 4 = 1) => rawPng(w, h, px, channels, 9);

// ================= QR Code via image-qr (qrcode) =================
export type Grid = boolean[][];
type Ecl = "L" | "M" | "Q" | "H";
export const qr = (text: string, ecl: Ecl = "M"): Grid => qrGrid(text, ecl);

// ================= 1-D codes and Data Matrix via bwip-js (BWIPP) =================
// [BWIPP id, options, wide bar width]: we draw Code 39/Codabar at 1:2 and ITF-14 at 1:3 (BWIPP: 1:3 and 1:2); 0 keeps BWIPP's widths.
const BWIP: Record<string, [string, string, number]> = { CODE128: ["code128", "", 0], EANX: ["ean13", "", 0], UPCA: ["upca", "", 0], CODE39: ["code39", "", 2], CODE93: ["code93", "includecheck", 0], ITF14: ["itf14", "", 3], CODABAR: ["rationalizedCodabar", "", 2], DATAMATRIX: ["datamatrix", "", 0] };
const bwipRaw = (type: string, data: string) => {
  let [id, opts, wide] = BWIP[type], t = /CODE39|CODE93|CODABAR/.test(type) ? data.toUpperCase() : data;
  if (type === "EANX" && t.length <= 8) id = "ean8";
  if (type === "CODABAR" && !/^[ABCD]/.test(t)) t = `A${t}B`;
  let r;
  try { r = bwip.raw(id, t, opts)[0]; } catch (e) { throw new Error(String((e as Error).message ?? e).replace(/^bwipp\.\w+#?\d*:\s*/, "")); }
  if ("pixs" in r) return Array.from({ length: r.pixy }, (_, y) => r.pixs.slice(y * r.pixx, (y + 1) * r.pixx).map(Boolean));
  return r.sbs.map((w, i) => (i % 2 ? "0" : "1").repeat(w > 1 && wide ? wide : w)).join("").replace(/0+$/, "");
};

// ================= Rendering =================
const svgGrid = (g: Grid, scale: number, quiet: number, fg = "#000", bg = "#fff") => {
  const n = g.length, w = g[0].length, W = (w + 2 * quiet) * scale, H = (n + 2 * quiet) * scale; let path = "";
  g.forEach((row, y) => { for (let x = 0; x < w; x++) if (row[x]) { let e = x; while (e + 1 < w && row[e + 1]) e++; path += `M${x + quiet} ${y + quiet}h${e - x + 1}v1h-${e - x + 1}z`; x = e; } });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${w + 2 * quiet} ${n + 2 * quiet}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${bg}"/><path fill="${fg}" d="${path}"/></svg>`;
};
export const pngGrid = (g: Grid, scale: number, quiet: number) => {
  const h = g.length, w = g[0].length, W = (w + 2 * quiet) * scale, H = (h + 2 * quiet) * scale, px = new Uint8Array(W * H).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x]) for (let dy = 0; dy < scale; dy++) px.fill(0, ((y + quiet) * scale + dy) * W + (x + quiet) * scale, ((y + quiet) * scale + dy) * W + (x + quiet + 1) * scale);
  return png(W, H, px);
};
const bars = (mods: string, height: number): Grid => { const row = [...mods].map((b) => b === "1"); return Array.from({ length: height }, () => row); };
export const symbol = (type: string, data: string): { grid: Grid; quiet: number } => {
  if (type === "QRCODE") return { grid: qr(data, "M"), quiet: 4 };
  if (!BWIP[type]) throw new UserError("Unsupported barcode type {a0}", { a0: type });
  const mods = bwipRaw(type, data.trim());
  if (typeof mods !== "string") return { grid: mods, quiet: 1 };
  return { grid: bars(mods, Math.max(20, Math.round(mods.length * 0.3))), quiet: 10 };
};
/** PNG, SVG, or TEXT (the modules as 0/1 rows; one row for 1-D codes). */
const out = (name: string, g: Grid, quiet: number, fmt: string, scale: number): Bytes | string =>
  fmt === "TEXT" ? gridText(g.every((r) => r === g[0]) ? [g[0]] : g) : fmt === "SVG" ? file(`${name}.svg`, svgGrid(g, scale, quiet), "image/svg+xml") : file(`${name}.png`, pngGrid(g, scale, quiet), "image/png");
const vEsc = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
const wEsc = (s: string) => s.replace(/[\\;,:"]/g, "\\$&");
const fit = (g: Grid, quiet: number, size: number) => Math.max(1, Math.floor(size / (g.length + 2 * quiet)));
const gridText = (g: Grid) => g.map((r) => r.map((b) => (b ? "1" : "0")).join("")).join("\n");
const isPng = (o: unknown) => { const d = (o as Bytes).data; return d[0] === 137 && d[1] === 80 && (o as Bytes).mime === "image/png"; };

export const tools: Tool[] = [
  T("util.qr", "QR Code", "image", "Render text or a URL as a QR code (PNG or SVG).", [txt("text", "https://example.com"), nf("size", 512, { label: "Size (px)" }), ch("ecc", ["M", "L", "Q", "H"], "M", { label: "Error correction" }), ch("format", ["PNG", "SVG", "TEXT"])],
    (i) => { const g = qr(S(i.text), S(i.ecc, "M") as Ecl); return out("qr", g, 4, S(i.format, "PNG"), fit(g, 4, N(i.size, 512))); },
    [[{ text: "HELLO WORLD", ecc: "M", format: "TEXT" }, CODES["QRCODE|HELLO WORLD"]], [{ text: "HELLO WORLD", ecc: "Q", format: "SVG", size: 29 }, (o) => str_((o as Bytes).data).includes('viewBox="0 0 29 29"')],
      [{ text: "https://example.com", size: 300 }, (o) => isPng(o) && new DataView((o as Bytes).data.buffer).getUint32(16) === 297]]),
  T("util.barcode", "Barcode Generator", "image", "Code 128, EAN-13/8, UPC-A, Code 39/93, ITF-14, Codabar, Data Matrix or QR as PNG or SVG.", [txt("data", "Hello-123"), ch("type", ["CODE128", "EANX", "UPCA", "CODE39", "CODE93", "ITF14", "CODABAR", "DATAMATRIX", "QRCODE"]), nf("scale", 4), ch("format", ["PNG", "SVG", "TEXT"])],
    (i) => { const t = S(i.type, "CODE128"), { grid, quiet } = symbol(t, S(i.data)); return out(t.toLowerCase(), grid, quiet, S(i.format, "PNG"), Math.min(40, Math.max(1, N(i.scale, 4)))); },
    [...Object.entries(CODES).map(([k, v]): [object, string] => [{ type: k.split("|")[0], data: k.split("|")[1], format: "TEXT" }, v]), [{ data: "Hello-123", type: "CODE128", format: "PNG", scale: 2 }, isPng], [{ data: "590123412345", type: "EANX", format: "SVG", scale: 1 }, (o) => str_((o as Bytes).data).startsWith("<svg") && str_((o as Bytes).data).includes('viewBox="0 0 115 ')]]),
  T("wifi-qr", "Wi-Fi QR Code", "image", "A QR code that joins a Wi-Fi network when scanned.", [txt("ssid", "", { label: "Network name" }), txt("password", ""), ch("security", ["WPA", "WEP", "none"]), bool("hidden"), ch("format", ["PNG", "SVG"])],
    (i) => {
      const sec = S(i.security, "WPA"), payload = `WIFI:T:${sec === "none" ? "nopass" : sec};S:${wEsc(S(i.ssid))};${sec === "none" ? "" : `P:${wEsc(S(i.password))};`}${i.hidden ? "H:true;" : ""};`;
      if (!S(i.ssid)) throw new UserError("Enter the network name");
      const g = qr(payload, "M"); return [out("wifi", g, 4, S(i.format, "PNG"), fit(g, 4, 512)), file("wifi.txt", payload, "text/plain")];
    },
    [[{ ssid: "Cafe;Guest", password: 'p"w:1', security: "WPA", hidden: true }, (o) => str_((o as Bytes[])[1].data) === 'WIFI:T:WPA;S:Cafe\\;Guest;P:p\\"w\\:1;H:true;;' && isPng((o as Bytes[])[0])],
      [{ ssid: "Open", security: "none", format: "SVG" }, (o) => str_((o as Bytes[])[1].data) === "WIFI:T:nopass;S:Open;;"]]),
  T("util.vcard-qr", "Contact QR Code (vCard)", "image", "A QR code that adds a contact when scanned.", [txt("name", "Ada Lovelace"), txt("phone", ""), txt("email", ""), txt("org", "", { label: "Organization" }), ch("format", ["PNG", "SVG"])],
    (i) => {
      const nm = S(i.name).trim(); if (!nm) throw new UserError("Enter a name");
      const parts = nm.split(/\s+/), last = parts.length > 1 ? parts.pop()! : "", first = parts.join(" ");
      const v = ["BEGIN:VCARD", "VERSION:3.0", `N:${vEsc(last)};${vEsc(first)};;;`, `FN:${vEsc(nm)}`, S(i.org) && `ORG:${vEsc(S(i.org))}`, S(i.phone) && `TEL;TYPE=CELL:${S(i.phone).trim()}`, S(i.email) && `EMAIL:${S(i.email).trim()}`, "END:VCARD"].filter(Boolean).join("\r\n");
      const g = qr(v, "M"); return [out("contact", g, 4, S(i.format, "PNG"), fit(g, 4, 512)), file("contact.vcf", v, "text/vcard")];
    },
    [[{ name: "Ada Lovelace", phone: "+44 20 7946 0000", email: "ada@example.com", format: "PNG" }, (o) => str_((o as Bytes[])[1].data) === "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Lovelace;Ada;;;\r\nFN:Ada Lovelace\r\nTEL;TYPE=CELL:+44 20 7946 0000\r\nEMAIL:ada@example.com\r\nEND:VCARD" && isPng((o as Bytes[])[0])]]),
];
const str_ = (b: Uint8Array) => new TextDecoder().decode(b);
