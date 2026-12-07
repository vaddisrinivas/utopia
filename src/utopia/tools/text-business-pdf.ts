import { cp1252 } from "./text-business-charset";

// A small hand-written PDF writer: standard Helvetica fonts (no embedding), text, rectangles, lines, page breaks.
// Widths are Adobe's Helvetica / Helvetica-Bold metrics for ASCII 32–126 (1/1000 em).
const HELV = "278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584".split(",").map(Number);
const HELVB = "278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584".split(",").map(Number);
export const textWidth = (s: string, size: number, bold = false) => [...s].reduce((w, c) => { const n = c.charCodeAt(0); return w + ((n >= 32 && n <= 126 ? (bold ? HELVB : HELV)[n - 32] : 556) * size) / 1000; }, 0);

export type RGB = [number, number, number];
export const hexColor = (h: string): RGB => { const m = String(h).trim().replace(/^#/, "").match(/^([0-9a-f]{6}|[0-9a-f]{3})$/i); const x = m ? (m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1]) : "2f9e72"; return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) / 255) as RGB; };
const num = (n: number) => String(Math.round(n * 100) / 100);
const pdfStr = (s: string) => `(${Array.from(cp1252.encode(s), (b) => (b === 40 || b === 41 || b === 92 ? `\\${String.fromCharCode(b)}` : b < 32 ? " " : String.fromCharCode(b))).join("")})`;

/** A page-flowing document: y runs from the top margin down; `need` starts a new page when space runs out. */
export class Pdf {
  W: number; H: number; M = 50; y = 50; pages: string[][] = [[]];
  constructor(paper: "a4" | "letter" = "a4", public title = "") { [this.W, this.H] = paper === "letter" ? [612, 792] : [595.28, 841.89]; }
  get ops() { return this.pages[this.pages.length - 1]; }
  need(h: number) { if (this.y + h > this.H - this.M) (this.pages.push([]), (this.y = this.M)); }
  text(x: number, y: number, s: string, size = 10, bold = false, rgb: RGB = [0.13, 0.13, 0.13], align: "left" | "right" | "center" = "left") {
    const w = textWidth(s, size, bold), dx = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    this.ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb.map(num).join(" ")} rg ${num(dx)} ${num(this.H - y - size * 0.8)} Td ${pdfStr(s)} Tj ET`);
  }
  rect(x: number, y: number, w: number, h: number, rgb: RGB, stroke = false) { this.ops.push(`${rgb.map(num).join(" ")} ${stroke ? "RG 0.8 w" : "rg"} ${num(x)} ${num(this.H - y - h)} ${num(w)} ${num(h)} re ${stroke ? "S" : "f"}`); }
  line(x1: number, y1: number, x2: number, y2: number, gray = 0.8) { this.ops.push(`${num(gray)} G 0.6 w ${num(x1)} ${num(this.H - y1)} m ${num(x2)} ${num(this.H - y2)} l S`); }
  /** Splits text into lines that fit a width. */
  wrap(s: string, w: number, size = 10, bold = false) {
    return String(s).split("\n").flatMap((para) => {
      const out: string[] = [];
      let cur = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const t = cur ? `${cur} ${word}` : word;
        if (cur && textWidth(t, size, bold) > w) (out.push(cur), (cur = word));
        else cur = t;
      }
      return [...out, cur];
    });
  }
  para(s: string, size = 10, bold = false, rgb?: RGB) { for (const l of this.wrap(s, this.W - 2 * this.M, size, bold)) (this.need(size * 1.4), this.text(this.M, this.y, l, size, bold, rgb), (this.y += size * 1.4)); }
  /** A table with a shaded header; columns are fractions of the page width; long cells wrap. */
  table(cols: { label: string; w: number; align?: "left" | "right" | "center" }[], rows: string[][], head: RGB = [0.93, 0.94, 0.95], headText: RGB = [0.13, 0.13, 0.13], size = 9.5, onRow?: (k: number, y: number, xs: number[], ws: number[]) => void) {
    const full = this.W - 2 * this.M, ws = cols.map((c) => c.w * full), xs = ws.map((_, i) => this.M + ws.slice(0, i).reduce((a, b) => a + b, 0)), lh = size * 1.35;
    const header = () => { this.rect(this.M, this.y, full, lh + 8, head); cols.forEach((c, i) => this.text(c.align === "right" ? xs[i] + ws[i] - 4 : c.align === "center" ? xs[i] + ws[i] / 2 : xs[i] + 4, this.y + 4, c.label, size, true, headText, c.align)); this.y += lh + 8; };
    this.need(2 * lh + 16);
    header();
    for (const [k, r] of rows.entries()) {
      const cells = r.map((c, i) => this.wrap(c ?? "", ws[i] - 8, size)), h = Math.max(1, ...cells.map((c) => c.length)) * lh + 6;
      if (this.y + h > this.H - this.M) (this.pages.push([]), (this.y = this.M), header());
      onRow?.(k, this.y, xs, ws);
      cells.forEach((ls, i) => ls.forEach((l, k) => { const c = cols[i]; this.text(c.align === "right" ? xs[i] + ws[i] - 4 : c.align === "center" ? xs[i] + ws[i] / 2 : xs[i] + 4, this.y + 3 + k * lh, l, size, false, undefined, c.align); }));
      this.y += h;
      this.line(this.M, this.y, this.M + full, this.y, 0.85);
    }
  }
  bytes(): Uint8Array {
    const objs: string[] = [];
    const add = (s: string) => (objs.push(s), objs.length);
    add("<< /Type /Catalog /Pages 2 0 R >>");
    add("");
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids = this.pages.map((ops, i) => {
      const body = [...ops, `BT /F1 8 Tf 0.6 0.6 0.6 rg ${num(this.W / 2 - 15)} 25 Td ${pdfStr(`${i + 1} / ${this.pages.length}`)} Tj ET`].join("\n");
      const c = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.W)} ${num(this.H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${c} 0 R >>`);
    });
    objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    const info = add(`<< /Producer (Utopia) /Title ${pdfStr(this.title)} >>`);
    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offs = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Uint8Array.from(out, (c) => c.charCodeAt(0));
  }
}

/** For tests: the PDF as text, with `(...)` string escapes undone. */
export const pdfText = (b: Uint8Array) => cp1252.decode(b).replace(/\\([()\\])/g, "$1");
export const isPdf = (b: Uint8Array) => { const s = cp1252.decode(b); return s.startsWith("%PDF-1.4") && s.trimEnd().endsWith("%%EOF") && Number(s.match(/startxref\n(\d+)/)?.[1]) === s.lastIndexOf("xref\n0 "); };
