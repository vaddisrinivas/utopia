// Types for untyped libraries the image tools use.
declare module "utif" {
  type IFD = { width: number; height: number; [tag: `t${number}`]: number[] };
  const UTIF: { decode(b: Uint8Array): IFD[]; decodeImage(b: Uint8Array, ifd: IFD): void; toRGBA8(ifd: IFD): Uint8Array; encodeImage(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): ArrayBuffer };
  export default UTIF;
}
declare module "gifenc" {
  export function quantize(rgba: Uint8Array | Uint8ClampedArray, maxColors: number, opts?: { format?: "rgb565" | "rgb444" | "rgba4444"; oneBitAlpha?: boolean | number; clearAlpha?: boolean; clearAlphaThreshold?: number }): number[][];
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: number[][], format?: "rgb565" | "rgb444" | "rgba4444"): Uint8Array;
}
