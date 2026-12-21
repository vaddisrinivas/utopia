// Linearized ("fast web view") output per ISO 32000 Annex F: catalog and first page up front with their own xref,
// a primary hint stream (page offset + shared object tables), then the other pages, shared objects, the rest, main xref.
// pdf-lib parses and serializes the objects; the layout, renumbering and hint tables are ours (no library writes them).
import { UserError } from "@utopia/util/say";
import { randomBytes } from "@noble/ciphers/utils.js";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFStream, type PDFContext, type PDFObject } from "@cantoo/pdf-lib";
import { bin, latin1 } from "./pdf-kit";

class BitWriter {
  out: number[] = [];
  private acc = 0;
  private n = 0;
  put(v: number, bits: number) {
    for (let i = bits - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | (Math.floor(v / 2 ** i) & 1);
      if (++this.n === 8) { this.out.push(this.acc); this.acc = this.n = 0; }
    }
  }
  align() { if (this.n) this.put(0, 8 - this.n); }
}
class BitReader {
  private p = 0;
  constructor(private b: Uint8Array) {}
  get(bits: number) { let v = 0; for (let i = 0; i < bits; i++, this.p++) v = v * 2 + ((this.b[this.p >> 3] >> (7 - (this.p & 7))) & 1); return v; }
  align() { this.p = (this.p + 7) & ~7; }
  seek(byte: number) { this.p = byte * 8; }
}
const bitsFor = (v: number) => (v > 0 ? v.toString(2).length : 0);
const refsIn = (o: PDFObject | undefined, out: number[] = []): number[] => {
  if (o instanceof PDFRef) out.push(o.objectNumber);
  else if (o instanceof PDFArray) o.asArray().forEach((x) => refsIn(x, out));
  else if (o instanceof PDFDict) for (const [, v] of o.entries()) refsIn(v, out);
  else if (o instanceof PDFStream) refsIn(o.dict, out);
  return out;
};
const xrefRow = (off: number) => `${String(off).padStart(10, "0")} 00000 n \n`;
const cat = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const ser = (o: PDFObject) => { const b = new Uint8Array(o.sizeInBytes()); o.copyBytesInto(b, 0); return b; };

export async function linearize(input: PDFDocument): Promise<Uint8Array> {
  if (input.isEncrypted) throw new UserError("Unlock the PDF first (linearized output is not encrypted)");
  // A clean reload: every stream raw with a correct /Length, every page with its inherited attributes on itself.
  const doc = await PDFDocument.load(await input.save({ useObjectStreams: false, updateFieldAppearances: false }), { updateMetadata: false }), ctx = doc.context, pages = doc.getPages();
  if (!pages.length) throw new UserError("The PDF has no pages");
  const objs = new Map(ctx.enumerateIndirectObjects().map(([r, o]) => [r.objectNumber, o])), next = () => ctx.largestObjectNumber + 1;
  const pagesN = next(), pagesRef = PDFRef.of(pagesN);
  ctx.largestObjectNumber = pagesN;
  const pageRefs = pages.map((p) => p.ref);
  for (const p of pages) {
    const n = p.node, keep = { Resources: n.Resources(), MediaBox: n.MediaBox(), CropBox: n.CropBox(), Rotate: n.Rotate() };
    for (const [k, v] of Object.entries(keep)) if (v) n.set(PDFName.of(k), v);
    n.set(PDFName.of("Parent"), pagesRef);
  }
  objs.set(pagesN, ctx.obj({ Type: "Pages", Kids: pageRefs, Count: pages.length }));
  const catRef = ctx.trailerInfo.Root as PDFRef, info = ctx.trailerInfo.Info instanceof PDFRef ? ctx.trailerInfo.Info : undefined;
  (objs.get(catRef.objectNumber) as PDFDict).set(PDFName.of("Pages"), pagesRef);

  // Which objects each page needs; those needed by 2+ pages are shared.
  const isPage = new Set(pageRefs.map((r) => r.objectNumber)), stop = new Set([pagesN, catRef.objectNumber]);
  const own = pageRefs.map((r) => {
    const out = [r.objectNumber], got = new Set(out);
    for (let k = 0; k < out.length; k++) for (const c of refsIn(objs.get(out[k]))) if (!got.has(c) && !isPage.has(c) && !stop.has(c) && objs.has(c)) { got.add(c); out.push(c); }
    return out;
  });
  const users = new Map<number, number>();
  own.forEach((l) => l.slice(1).forEach((n) => users.set(n, (users.get(n) ?? 0) + 1)));
  const shared = (n: number) => (users.get(n) ?? 0) > 1;
  const part6 = own[0], in6 = new Set(part6);
  const part7 = own.slice(1).map((l) => [l[0], ...l.slice(1).filter((n) => !shared(n))]);
  const part8 = [...new Set(own.slice(1).flatMap((l) => l.slice(1).filter((n) => shared(n) && !in6.has(n))))];
  const placed = new Set([catRef.objectNumber, ...part6, ...part7.flat(), ...part8]), part9: number[] = [];
  const rest = [pagesN, ...refsIn(objs.get(catRef.objectNumber)), ...(info ? [info.objectNumber] : [])];
  for (let k = 0; k < rest.length; k++) {
    const n = rest[k];
    if (placed.has(n) || !objs.has(n)) continue;
    placed.add(n); part9.push(n);
    rest.push(...refsIn(objs.get(n)));
  }

  // Numbers: the main section is 1..m-1; the first-page section (linearization dict, catalog, page 1, hint stream) follows.
  const main = [...part7.flat(), ...part8, ...part9], m = main.length + 1, num = new Map<number, number>();
  main.forEach((n, k) => num.set(n, k + 1));
  num.set(catRef.objectNumber, m + 1);
  part6.forEach((n, k) => num.set(n, m + 2 + k));
  const hintNum = m + 2 + part6.length, size = hintNum + 1;
  const re = (o: PDFObject, c: PDFContext): PDFObject => {
    if (o instanceof PDFRef) { const n = num.get(o.objectNumber); return n ? PDFRef.of(n) : c.obj(null); }
    if (o instanceof PDFArray) { const a = PDFArray.withContext(c); o.asArray().forEach((x) => a.push(re(x, c))); return a; }
    if (o instanceof PDFDict) { const d = PDFDict.withContext(c); for (const [k, v] of o.entries()) d.set(k, re(v, c)); return d; }
    if (o instanceof PDFStream) return PDFRawStream.of(re(o.dict, c) as PDFDict, o.getContents());
    return o;
  };
  const bytesOf = (old: number) => cat([bin(`${num.get(old)} 0 obj\n`), ser(re(objs.get(old)!, ctx)), bin("\nendobj\n")]);
  const body = new Map<number, Uint8Array>();
  for (const n of [catRef.objectNumber, ...part6, ...main]) body.set(n, bytesOf(n));

  // Fixed-width linearization dict and first-page trailer, so offsets can be filled in afterwards.
  const { major, minor } = input.context.header as unknown as { major: number; minor: number }, ver = `${major}.${minor}`; // keep the source's version (1.2 at least)
  const head = bin(`%PDF-${ver < "1.2" ? "1.2" : ver}\n%\xe2\xe3\xcf\xd3\n`);
  const LIN = 200, TRAIL = 320, nFirst = size - m;
  const linOff = head.length, x1Off = linOff + `${m} 0 obj\n`.length + LIN + "\nendobj\n".length;
  const x1Len = `xref\n${m} ${nFirst}\n`.length + 20 * nFirst + "trailer\n".length + TRAIL + "\nstartxref\n0\n%%EOF\n".length;
  const catOff = x1Off + x1Len, hintOff = catOff + body.get(catRef.objectNumber)!.length;
  // Offsets as if the hint stream were absent (what the hint tables record).
  const off = new Map<number, number>();
  let at = hintOff;
  for (const n of [...part6, ...main]) { off.set(n, at); at += body.get(n)!.length; }
  const end6 = part6.reduce((a, n) => a + body.get(n)!.length, hintOff);

  // Page offset hint table.
  const nobj = [part6.length, ...part7.map((s) => s.length)];
  const start = pageRefs.map((r) => off.get(r.objectNumber)!), last = (l: number[]) => l[l.length - 1];
  const len = start.map((s, i) => (i ? off.get(last(part7[i - 1]))! + body.get(last(part7[i - 1]))!.length : end6) - s);
  const table = [...part6, ...part8], index = new Map(table.map((n, k) => [n, k]));
  const sharedIds = own.map((l, i) => (i ? l.slice(1).filter(shared).map((n) => index.get(n)!) : []));
  const minObj = Math.min(...nobj), minLen = Math.min(...len), maxShared = Math.max(...sharedIds.map((s) => s.length)), maxId = Math.max(0, ...sharedIds.flat());
  const bObj = bitsFor(Math.max(...nobj) - minObj), bLen = bitsFor(Math.max(...len) - minLen), bNs = bitsFor(maxShared), bId = bitsFor(maxId);
  const bw = new BitWriter();
  for (const [v, b] of [[minObj, 32], [start[0], 32], [bObj, 16], [minLen, 32], [bLen, 16], [0, 32], [0, 16], [0, 32], [0, 16], [bNs, 16], [bId, 16], [0, 16], [1, 16]]) bw.put(v, b);
  const column = (vals: number[], bits: number) => { vals.forEach((v) => bw.put(v, bits)); bw.align(); };
  column(nobj.map((v) => v - minObj), bObj);
  column(len.map((v) => v - minLen), bLen);
  column(sharedIds.map((s) => s.length), bNs);
  column(sharedIds.flat(), bId);
  // numerators, content offsets and content lengths are all 0 bits wide
  const sOff = bw.out.length;
  // Shared object hint table: one group per object; the first entries are every object of the first page section.
  const glen = table.map((n) => body.get(n)!.length), minG = Math.min(...glen), bG = bitsFor(Math.max(...glen) - minG);
  for (const [v, b] of [[part8.length ? num.get(part8[0])! : 0, 32], [part8.length ? off.get(part8[0])! : 0, 32], [part6.length, 32], [table.length, 32], [0, 16], [minG, 32], [bG, 16]]) bw.put(v, b);
  column(glen.map((v) => v - minG), bG);
  column(glen.map(() => 0), 1);
  const hintData = Uint8Array.from(bw.out);
  const hint = cat([bin(`${hintNum} 0 obj\n<</Length ${hintData.length}/S ${sOff}>>\nstream\n`), hintData, bin("\nendstream\nendobj\n")]);

  // Real offsets, then the main xref, then the up-front pieces.
  const real = (n: number) => off.get(n)! + hint.length;
  const mainOff = at + hint.length, x0 = new Map([[catRef.objectNumber, catOff], ...[...part6, ...main].map((n) => [n, real(n)] as [number, number])]);
  const mainX = `xref\n0 ${m}\n0000000000 65535 f \n` + main.map((n) => xrefRow(x0.get(n)!)).join("") + `trailer\n<</Size ${m}>>\nstartxref\n${x1Off}\n%%EOF\n`;
  const L = mainOff + mainX.length;
  const lin = `<</Linearized 1/L ${L}/H [${hintOff} ${hint.length}]/O ${num.get(pageRefs[0].objectNumber)}/E ${end6 + hint.length}/N ${pages.length}/T ${mainOff + `xref\n0 ${m}`.length}>>`.padEnd(LIN);
  const ids = ctx.trailerInfo.ID instanceof PDFArray ? ctx.trailerInfo.ID.asArray() : [], hex = () => PDFHexString.of(Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, "0")).join(""));
  const trailer = latin1(ser(ctx.obj({ Size: size, Root: PDFRef.of(m + 1), ...(info && { Info: PDFRef.of(num.get(info.objectNumber)!) }), ID: ids.length === 2 ? ids : [hex(), hex()], Prev: mainOff }))).padEnd(TRAIL);
  const firstX = `xref\n${m} ${nFirst}\n${xrefRow(linOff)}${xrefRow(catOff)}${part6.map((n) => xrefRow(real(n))).join("")}${xrefRow(hintOff)}trailer\n${trailer}\nstartxref\n0\n%%EOF\n`;
  if (lin.length > LIN || trailer.length > TRAIL) throw new UserError("Linearization header overflow");
  return cat([head, bin(`${m} 0 obj\n${lin}\nendobj\n`), bin(firstX), body.get(catRef.objectNumber)!, hint, ...part6.map((n) => body.get(n)!), ...main.map((n) => body.get(n)!), bin(mainX)]);
}

export type Linearization = { L: number; O: number; E: number; N: number; T: number; H: number[]; pageStarts: number[]; pageObjs: number[] };
/** Read a linearized file's parameters and the page offset hint table (page starts as real file offsets). */
export async function readLinearization(bytes: Uint8Array): Promise<Linearization | null> {
  const head = latin1(bytes.subarray(0, 1024)), m = /^%PDF-[\d.]+\s+%[^\n]*\n(\d+) 0 obj\s*<<\/Linearized 1\/L (\d+)\/H \[(\d+) (\d+)\]\/O (\d+)\/E (\d+)\/N (\d+)\/T (\d+)/.exec(head);
  if (!m) return null;
  const [L, H0, H1, O, E, Np, T] = m.slice(2).map(Number), hs = /^(\d+) 0 obj/.exec(latin1(bytes.subarray(H0, H0 + 20)));
  const s = hs && (await PDFDocument.load(bytes, { updateMetadata: false })).context.lookup(PDFRef.of(+hs[1]));
  if (!(s instanceof PDFStream)) return null;
  const r = new BitReader(s.getContents()), h = [32, 32, 16, 32, 16, 32, 16, 32, 16, 16, 16, 16, 16].map((b) => r.get(b));
  const col = (bits: number) => { const v = Array.from({ length: Np }, () => r.get(bits)); r.align(); return v; };
  const nobj = col(h[2]).map((v) => v + h[0]), lens = col(h[4]).map((v) => v + h[3]);
  const pageStarts: number[] = [], pageObjs: number[] = [];
  let pos = h[1], obj = 1;
  for (let i = 0; i < Np; i++) {
    pageStarts.push(pos >= H0 ? pos + H1 : pos);
    pageObjs.push(i ? obj : O);
    if (i) obj += nobj[i];
    pos += lens[i];
  }
  return { L, O, E, N: Np, T, H: [H0, H1], pageStarts, pageObjs };
}
