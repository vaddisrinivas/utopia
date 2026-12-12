// A minimal PDF writer, synchronous and uncompressed: pages of vector drawing operators plus embedded JPEG images.
// (pdf-lib only saves asynchronously; these callers draw raw operators and want bytes right away.)
export type PdfImage = { name: string; jpeg: Uint8Array; w: number; h: number; gray?: boolean };
export type PdfPage = { w: number; h: number; ops: string; images?: PdfImage[] }; // sizes in points (1/72 in)
/** A dictionary body (without << >>), or a stream: [dictionary body, data]. Object 1 is the catalog. */
export type RawObj = string | [string, Uint8Array];

const bin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
export const num = (n: number) => String(Math.round(n * 100) / 100);
/** Serialize objects 1..n as a PDF 1.4 file with a cross-reference table; `trailer` adds entries (e.g. "/Info 5 0 R"). */
export function rawPdf(objs: RawObj[], trailer = ""): Uint8Array {
  const parts: Uint8Array[] = [], offs: number[] = [];
  let at = 0;
  const put = (b: Uint8Array | string) => { const u = typeof b === "string" ? bin(b) : b; parts.push(u); at += u.length; };
  put("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  objs.forEach((o, k) => {
    offs.push(at);
    if (typeof o === "string") put(`${k + 1} 0 obj\n<< ${o} >>\nendobj\n`);
    else { put(`${k + 1} 0 obj\n<< ${o[0]} /Length ${o[1].length} >>\nstream\n`); put(o[1]); put("\nendstream\nendobj\n"); }
  });
  const x = at;
  put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R ${trailer}>>\nstartxref\n${x}\n%%EOF\n`);
  const out = new Uint8Array(at);
  parts.reduce((p, u) => (out.set(u, p), p + u.length), 0);
  return out;
}
/** Pages tree for page objects made by `page(add)`; returns the finished file. */
export function pagesPdf(objs: RawObj[], kids: number[], trailer = ""): Uint8Array {
  objs[0] = "/Type /Catalog /Pages 2 0 R";
  objs[1] = `/Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length}`;
  return rawPdf(objs, trailer);
}

export function pdf(pages: PdfPage[]): Uint8Array {
  const objs: RawObj[] = ["", ""], add = (o: RawObj) => objs.push(o);
  const kids = pages.map((p) => {
    const xo = (p.images ?? []).map((im) => `/${im.name} ${add([`/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.gray ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode`, im.jpeg])} 0 R`).join(" ");
    const c = add(["", bin(p.ops)]);
    return add(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.w)} ${num(p.h)}] /Contents ${c} 0 R /Resources << ${xo ? `/XObject << ${xo} >> ` : ""}>>`);
  });
  return pagesPdf(objs, kids);
}
