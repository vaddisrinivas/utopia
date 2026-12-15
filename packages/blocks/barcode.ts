import { lazyLib } from "../runtime/lazyLib";
import type { A2uiFunction } from "../../src/a2ui";
const bwip = lazyLib(() => import("bwip-js")); // 2 MB of encoders, loaded after Home or on first use (ADR 0063). Metro takes the browser build (metro.config.js): the react-native one needs a zlib package Hermes lacks
/** Resolves when the barcode library is loaded (a screen that draws one waits for it, then draws). */
export const barcodeReady = () => bwip.start().then(() => undefined);
export const barcodeLoaded = () => bwip.loaded;

// Barcodes as SVG (bwip-js, MIT): QR and the 1D and 2D codes shops and shelves use, drawn by the Svg component.
const str = (v: unknown) => (v == null ? "" : String(v));

const KINDS: Record<string, string> = { qr: "qrcode", code128: "code128", ean13: "ean13", ean8: "ean8", upca: "upca", upce: "upce", code39: "code39", itf: "interleaved2of5", datamatrix: "datamatrix", pdf417: "pdf417", aztec: "azteccode" };
/** A barcode as SVG markup for the Svg component (`svg`): kind is qr, code128, ean13, ean8, upca, upce, code39, itf, datamatrix, pdf417 or aztec; `text: true` prints the value under 1D codes. A value the kind cannot hold gives "". */
export function barcode(kind: unknown, value: unknown, label?: unknown, scale = 3): string {
  const bcid = KINDS[str(kind).toLowerCase()];
  if (!bcid || !str(value)) return "";
  try { return bwip.use().toSVG({ bcid, text: str(value), scale, includetext: label === true && !/qr|matrix|pdf|aztec/.test(bcid), textxalign: "center", paddingwidth: 4, paddingheight: 4 }); } catch { return ""; } // (also: the library is still loading)
}

export const barcodeFunctions: Record<string, A2uiFunction> = {
  /** A barcode as SVG: Svg(svg: barcode(kind: "code128", value: "ABC-123")). Kinds: qr, code128, ean13, ean8, upca, upce, code39, itf, datamatrix, pdf417, aztec. */
  barcode: { returnType: "string", run: ({ kind, value, text }) => barcode(kind, value, text) },
};
