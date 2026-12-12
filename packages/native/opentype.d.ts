// opentype.js 2.0 ships no types: the parts Scene3D uses (3D text from the bundled typeface, and an SVG path as drawing commands).
declare module "opentype.js" {
  export type PathCommand = { type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number };
  export class Path { commands: PathCommand[]; static fromSVG(d: string): Path }
  export function parse(buffer: ArrayBuffer): { getPath(text: string, x: number, y: number, size: number): Path };
}
