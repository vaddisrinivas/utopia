// QR code matrices from the qrcode package (ISO/IEC 18004: numeric/alphanumeric/byte modes, versions 1–40, levels L/M/Q/H).
import { UserError } from "@utopia/util/say";
import { create } from "qrcode/lib/core/qrcode";

export const LEVELS = ["L", "M", "Q", "H"] as const;

/** Encode text (or raw bytes, in byte mode) as a QR matrix (true = dark), smallest version that fits at the given level. */
export function qr(data: string | Uint8Array, level: (typeof LEVELS)[number] = "M", mask?: number): boolean[][] {
  if (!LEVELS.includes(level)) throw new UserError("Error correction must be L, M, Q or H");
  let m: { size: number; data: Uint8Array };
  try { m = create(typeof data === "string" && data ? data : [{ data: typeof data === "string" ? new Uint8Array() : data, mode: "byte" }], { errorCorrectionLevel: level, maskPattern: mask }).modules; }
  catch (e) { throw /too big/i.test((e as Error).message) ? new Error("Too much data for a QR code") : e; }
  return Array.from({ length: m.size }, (_, y) => Array.from({ length: m.size }, (_, x) => !!m.data[y * m.size + x]));
}

/** SVG of a QR matrix with a quiet zone, as one path. */
export function qrSvg(m: boolean[][], px = 8, dark = "#000", light = "#fff", quiet = 4): string {
  const n = m.length + quiet * 2, d: string[] = [];
  m.forEach((row, y) => { for (let x = 0; x < row.length; ) { if (!row[x]) { x++; continue; } let e = x; while (e < row.length && row[e]) e++; d.push(`M${x + quiet} ${y + quiet}h${e - x}v1h${x - e}z`); x = e; } });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * px}" height="${n * px}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/><path fill="${dark}" d="${d.join("")}"/></svg>`;
}
