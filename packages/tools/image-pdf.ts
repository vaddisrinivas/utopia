// A minimal PDF writer: pages of vector drawing operators plus embedded JPEG images.
import { Buf } from "./image-core";

export type PdfImage = { name: string; jpeg: Uint8Array; w: number; h: number; gray?: boolean };
export type PdfPage = { w: number; h: number; ops: string; images?: PdfImage[] }; // sizes in points (1/72 in)

export function pdf(pages: PdfPage[]): Uint8Array {
  const out = new Buf().str("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"), offs: number[] = [];
  const obj = (id: number, body: string, stream?: Uint8Array) => {
    offs[id] = out.n;
    out.str(`${id} 0 obj\n${body}`);
    if (stream) out.str(`\nstream\n`).bytes(stream).str(`\nendstream`);
    out.str(`\nendobj\n`);
  };
  let next = 3;
  const pageIds: number[] = [];
  const plan = pages.map((p) => { const id = next, content = next + 1, imgs = (p.images ?? []).map(() => 0).map((_, k) => next + 2 + k); next += 2 + imgs.length; pageIds.push(id); return { p, id, content, imgs }; });
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  for (const { p, id, content, imgs } of plan) {
    const xo = (p.images ?? []).map((im, k) => `/${im.name} ${imgs[k]} 0 R`).join(" ");
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${+p.w.toFixed(2)} ${+p.h.toFixed(2)}] /Contents ${content} 0 R /Resources << ${xo ? `/XObject << ${xo} >>` : ""} >> >>`);
    const ops = new Buf().str(p.ops).done();
    obj(content, `<< /Length ${ops.length} >>`, ops);
    (p.images ?? []).forEach((im, k) => obj(imgs[k], `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.gray ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>`, im.jpeg));
  }
  const xref = out.n;
  out.str(`xref\n0 ${next}\n0000000000 65535 f \n`);
  for (let i = 1; i < next; i++) out.str(`${String(offs[i]).padStart(10, "0")} 00000 n \n`);
  out.str(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return out.done();
}
