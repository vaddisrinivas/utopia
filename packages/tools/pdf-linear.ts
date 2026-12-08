// Linearized ("fast web view") output per ISO 32000 Annex F: catalog and first page up front with their own xref,
// a primary hint stream (page offset + shared object tables), then the other pages, shared objects, the rest, main xref.
import { randomBytes } from "@noble/ciphers/utils.js";
import { bin, concat, D, isName, latin1, N, PStr, Ref, ser, Stream, type Dict, type Obj, type PDF } from "./pdf-core";
import { Writer } from "./pdf-write";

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
const refsIn = (o: Obj, out: number[] = []): number[] => {
  if (o instanceof Ref) out.push(o.n);
  else if (Array.isArray(o)) o.forEach((x) => refsIn(x, out));
  else if (o instanceof Map) for (const v of o.values()) refsIn(v, out);
  else if (o instanceof Stream) refsIn(o.dict, out);
  return out;
};
const xrefRow = (off: number) => `${String(off).padStart(10, "0")} 00000 n \n`;

export function linearize(pdf: PDF): Uint8Array {
  if (pdf.encDict) throw new Error("Unlock the PDF first (linearized output is not encrypted)");
  const pages = pdf.pages();
  if (!pages.length) throw new Error("The PDF has no pages");

  // Copy into a flat page tree with inherited attributes already on each page.
  const w = new Writer(), map = new Map<number, Ref | null>();
  const dropTree = (o: Obj | undefined, depth = 0) => {
    if (o instanceof Ref) { if (map.has(o.n)) return; map.set(o.n, null); }
    const d = pdf.d(o);
    if (d && depth < 64 && !isName(d.get("Type"), "Page")) pdf.a(d.get("Kids")).forEach((k) => dropTree(k, depth + 1));
  };
  dropTree(pdf.root.get("Pages"));
  const pagesRef = w.alloc(), pageRefs = pages.map((p) => { const r = w.alloc(); if (p.ref) map.set(p.ref.n, r); return r; });
  const cp = w.copier(pdf, map);
  pages.forEach((p, i) => { const d = new Map(p.dict); d.delete("Parent"); const nd = cp(d) as Dict; nd.set("Parent", pagesRef); w.set(pageRefs[i], nd); });
  w.set(pagesRef, D({ Type: N("Pages"), Kids: pageRefs, Count: pages.length }));
  const cat = new Map(pdf.root);
  cat.delete("Pages");
  const catRef = w.add(cp(cat)), info = pdf.trailer.get("Info") ? w.ref(cp(pdf.trailer.get("Info"))) : undefined;
  (w.objs[catRef.n] as Dict).set("Pages", pagesRef);

  // Which objects each page needs; those needed by 2+ pages are shared.
  const objs = w.objs, isPage = new Set(pageRefs.map((r) => r.n)), stop = new Set([pagesRef.n, catRef.n]);
  const own = pageRefs.map((r) => {
    const out = [r.n], got = new Set(out);
    for (let k = 0; k < out.length; k++) for (const c of refsIn(objs[out[k]])) if (!got.has(c) && !isPage.has(c) && !stop.has(c) && c < objs.length) { got.add(c); out.push(c); }
    return out;
  });
  const users = new Map<number, number>();
  own.forEach((l) => l.slice(1).forEach((n) => users.set(n, (users.get(n) ?? 0) + 1)));
  const shared = (n: number) => (users.get(n) ?? 0) > 1;
  const part6 = own[0], in6 = new Set(part6);
  const part7 = own.slice(1).map((l) => [l[0], ...l.slice(1).filter((n) => !shared(n))]);
  const part8 = [...new Set(own.slice(1).flatMap((l) => l.slice(1).filter((n) => shared(n) && !in6.has(n))))];
  const placed = new Set([catRef.n, ...part6, ...part7.flat(), ...part8]), part9: number[] = [];
  const rest = [pagesRef.n, ...refsIn(objs[catRef.n]), ...(info ? [info.n] : [])];
  for (let k = 0; k < rest.length; k++) {
    const n = rest[k];
    if (placed.has(n) || n >= objs.length) continue;
    placed.add(n); part9.push(n);
    rest.push(...refsIn(objs[n]));
  }

  // Numbers: the main section is 1..m-1; the first-page section (linearization dict, catalog, page 1, hint stream) follows.
  const main = [...part7.flat(), ...part8, ...part9], m = main.length + 1, num = new Map<number, number>();
  main.forEach((n, k) => num.set(n, k + 1));
  num.set(catRef.n, m + 1);
  part6.forEach((n, k) => num.set(n, m + 2 + k));
  const hintNum = m + 2 + part6.length, size = hintNum + 1;
  const re = (o: Obj): Obj => {
    if (o instanceof Ref) { const n = num.get(o.n); return n ? new Ref(n) : null; }
    if (Array.isArray(o)) return o.map(re);
    if (o instanceof Map) { const d: Dict = new Map(); for (const [k, v] of o) d.set(k, re(v)); return d; }
    if (o instanceof Stream) { const d = re(o.dict) as Dict; d.set("Length", o.raw.length); return new Stream(d, o.raw); }
    return o;
  };
  const bytesOf = (old: number) => {
    const n = num.get(old)!, o = re(objs[old]);
    return o instanceof Stream ? concat([bin(`${n} 0 obj\n${ser(o.dict)}\nstream\n`), o.raw, bin("\nendstream\nendobj\n")]) : bin(`${n} 0 obj\n${ser(o)}\nendobj\n`);
  };
  const body = new Map<number, Uint8Array>();
  for (const n of [catRef.n, ...part6, ...main]) body.set(n, bytesOf(n));

  // Fixed-width linearization dict and first-page trailer, so offsets can be filled in afterwards.
  const head = bin(`%PDF-${pdf.version < "1.2" ? "1.2" : pdf.version}\n%\xe2\xe3\xcf\xd3\n`);
  const LIN = 200, TRAIL = 320, nFirst = size - m;
  const linOff = head.length, x1Off = linOff + `${m} 0 obj\n`.length + LIN + "\nendobj\n".length;
  const x1Len = `xref\n${m} ${nFirst}\n`.length + 20 * nFirst + "trailer\n".length + TRAIL + "\nstartxref\n0\n%%EOF\n".length;
  const catOff = x1Off + x1Len, hintOff = catOff + body.get(catRef.n)!.length;
  // Offsets as if the hint stream were absent (what the hint tables record).
  const off = new Map<number, number>();
  let at = hintOff;
  for (const n of [...part6, ...main]) { off.set(n, at); at += body.get(n)!.length; }
  const end6 = part6.reduce((a, n) => a + body.get(n)!.length, hintOff);

  // Page offset hint table.
  const nobj = [part6.length, ...part7.map((s) => s.length)];
  const start = pageRefs.map((r) => off.get(r.n)!), last = (l: number[]) => l[l.length - 1];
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
  const hint = concat([bin(`${hintNum} 0 obj\n<</Length ${hintData.length}/S ${sOff}>>\nstream\n`), hintData, bin("\nendstream\nendobj\n")]);

  // Real offsets, then the main xref, then the up-front pieces.
  const real = (n: number) => off.get(n)! + hint.length;
  const mainOff = at + hint.length, x0 = new Map([[catRef.n, catOff], ...[...part6, ...main].map((n) => [n, real(n)] as [number, number])]);
  const mainX = `xref\n0 ${m}\n0000000000 65535 f \n` + main.map((n) => xrefRow(x0.get(n)!)).join("") + `trailer\n<</Size ${m}>>\nstartxref\n${x1Off}\n%%EOF\n`;
  const L = mainOff + mainX.length;
  const lin = `<</Linearized 1/L ${L}/H [${hintOff} ${hint.length}]/O ${num.get(pageRefs[0].n)}/E ${end6 + hint.length}/N ${pages.length}/T ${mainOff + `xref\n0 ${m}`.length}>>`.padEnd(LIN);
  const ids = pdf.a(pdf.trailer.get("ID")).filter((x): x is PStr => x instanceof PStr), id = ids.length === 2 ? ids : [new PStr(randomBytes(16), true), new PStr(randomBytes(16), true)];
  const trailer = ser(D({ Size: size, Root: new Ref(m + 1), Info: info && new Ref(num.get(info.n)!), ID: id, Prev: mainOff })).padEnd(TRAIL);
  const firstX = `xref\n${m} ${nFirst}\n${xrefRow(linOff)}${xrefRow(catOff)}${part6.map((n) => xrefRow(real(n))).join("")}${xrefRow(hintOff)}trailer\n${trailer}\nstartxref\n0\n%%EOF\n`;
  if (lin.length > LIN || trailer.length > TRAIL) throw new Error("Linearization header overflow");
  return concat([head, bin(`${m} 0 obj\n${lin}\nendobj\n`), bin(firstX), body.get(catRef.n)!, hint, ...part6.map((n) => body.get(n)!), ...main.map((n) => body.get(n)!), bin(mainX)]);
}

/** Read a linearized file's parameters and the page offset hint table (page starts as real file offsets). */
export function readLinearization(pdf: PDF): { L: number; O: number; E: number; N: number; T: number; H: number[]; pageStarts: number[]; pageObjs: number[] } | null {
  const head = latin1(pdf.bytes.subarray(0, 1024)), m = /^%PDF-[\d.]+\s+%[^\n]*\n(\d+) 0 obj\s*<<\/Linearized 1\/L (\d+)\/H \[(\d+) (\d+)\]\/O (\d+)\/E (\d+)\/N (\d+)\/T (\d+)/.exec(head);
  if (!m) return null;
  const [L, H0, H1, O, E, Np, T] = m.slice(2).map(Number), hs = /^(\d+) 0 obj/.exec(latin1(pdf.bytes.subarray(H0, H0 + 20)));
  const s = hs && pdf.s(new Ref(+hs[1]));
  if (!s) return null;
  const r = new BitReader(s.raw), h = [32, 32, 16, 32, 16, 32, 16, 32, 16, 16, 16, 16, 16].map((b) => r.get(b));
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
