// PDF writer: copies objects between documents (renumbering references), serializes a fresh file with a correct
// xref table (or object streams + xref stream), optional stream (de)compression, de-duplication and encryption.
import { randomBytes } from "@noble/ciphers/utils.js";
import { bin, concat, D, decodeParts, deflate, IDENT, isName, mul, N, nm, PStr, Ref, ser, Stream, type Box, type Dict, type Mat, type Obj, type Page, type PDF } from "./pdf-core";
import { cryptBytes, type Security } from "./pdf-crypt";

export type StreamMode = "keep" | "compress" | "decompress" | "recompress";
export type SaveOpts = {
  info?: Obj;
  id?: Uint8Array;
  sec?: { dict: Dict; sec: Security; id?: Uint8Array };
  /** pack small objects into compressed object streams (PDF 1.5) */
  objstm?: boolean;
  streams?: StreamMode;
  /** merge identical objects and drop unreachable ones */
  dedupe?: boolean;
  version?: string;
};
export type Copy = (o: Obj | undefined) => Obj;

const fnv = (b: Uint8Array) => { let h = 0x811c9dc5; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619); return (h >>> 0).toString(36); };
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const NO_DEDUPE = new Set(["Page", "Pages", "Catalog", "Annot", "Sig"]);

/** Re-encode one stream per the mode (image codecs are never touched). */
export function transformStream(s: Stream, mode: StreamMode, res?: { r(o: Obj | undefined): Obj }): Stream {
  if (mode === "keep") return s;
  const filters = s.dict.get("Filter");
  if (mode === "compress") {
    if (filters !== undefined || s.raw.length < 64) return s;
    const z = deflate(s.raw);
    return z.length < s.raw.length ? new Stream(new Map([...s.dict, ["Filter", N("FlateDecode")]]), z) : s;
  }
  if (filters === undefined) return mode === "recompress" ? transformStream(s, "compress") : s;
  const { data, rest, parms } = decodeParts(s, res);
  if (mode === "decompress") {
    const d = new Map(s.dict);
    d.delete("DecodeParms"); d.delete("DP"); d.delete("F");
    if (rest.length) { d.set("Filter", rest.map(N)); if (parms.some((p) => p !== null)) d.set("DecodeParms", parms); } else d.delete("Filter");
    return new Stream(d, data);
  }
  if (rest.length) return s;
  const z = deflate(data);
  if (z.length >= s.raw.length) return s;
  const d = new Map(s.dict);
  d.delete("DecodeParms"); d.delete("DP");
  d.set("Filter", N("FlateDecode"));
  return new Stream(d, z);
}

export class Writer {
  objs: Obj[] = [null];
  alloc() { this.objs.push(null); return new Ref(this.objs.length - 1); }
  add(o: Obj) { const r = this.alloc(); this.objs[r.n] = o; return r; }
  set(r: Ref, o: Obj) { this.objs[r.n] = o; }
  ref(o: Obj) { return o instanceof Ref ? o : this.add(o); }
  r(o: Obj | undefined): Obj { for (let i = 0; o instanceof Ref && i < 32; i++) o = this.objs[o.n]; return o ?? null; }

  /** A deep copier from `pdf` into this writer. Pre-set `map` entries redirect references (null drops them). */
  copier(pdf: PDF, map = new Map<number, Ref | null>()): Copy {
    const queue: [number, Ref][] = [];
    const clone = (o: Obj): Obj => {
      if (o instanceof Ref) {
        const m = map.get(o.n);
        if (m !== undefined) return m;
        const r = this.alloc();
        map.set(o.n, r); queue.push([o.n, r]);
        return r;
      }
      if (Array.isArray(o)) return o.map(clone);
      if (o instanceof Map) { const d: Dict = new Map(); for (const [k, v] of o) d.set(k, clone(v)); return d; }
      if (o instanceof Stream) return new Stream(clone(o.dict) as Dict, o.raw);
      return o;
    };
    return (o) => { const out = clone(o ?? null); while (queue.length) { const [n, r] = queue.pop()!; this.objs[r.n] = clone(pdf.get(n)); } return out; };
  }

  /** Merge byte-identical objects, then keep only what `roots` reach (renumbered). */
  private compact(roots: Obj[]): Obj[] {
    const objs = this.objs;
    for (let pass = 0; pass < 6; pass++) {
      const seen = new Map<string, number>(), remap = new Map<number, number>();
      for (let i = 1; i < objs.length; i++) {
        const o = objs[i], dict = o instanceof Stream ? o.dict : o instanceof Map ? o : undefined;
        if (dict && NO_DEDUPE.has(nm(dict.get("Type")) ?? "")) continue;
        const k = o instanceof Stream ? `${ser(o.dict)}|${o.raw.length}|${fnv(o.raw)}` : ser(o);
        const j = seen.get(k);
        if (j === undefined) seen.set(k, i);
        else if (!(o instanceof Stream) || sameBytes(o.raw, (objs[j] as Stream).raw)) remap.set(i, j);
      }
      if (!remap.size) break;
      const fix = (o: Obj): Obj => o instanceof Ref ? (remap.has(o.n) ? new Ref(remap.get(o.n)!) : o) : Array.isArray(o) ? o.map(fix) : o instanceof Map ? new Map([...o].map(([k, v]) => [k, fix(v)])) : o instanceof Stream ? new Stream(fix(o.dict) as Dict, o.raw) : o;
      for (let i = 1; i < objs.length; i++) objs[i] = remap.has(i) ? null : fix(objs[i]);
      roots.forEach((r, i) => (roots[i] = fix(r)));
    }
    const order = new Map<number, number>(), list: number[] = [], todo = [...roots];
    const scan = (o: Obj) => { if (o instanceof Ref) { if (!order.has(o.n) && o.n < objs.length) { order.set(o.n, list.length + 1); list.push(o.n); todo.push(objs[o.n]); } } else if (Array.isArray(o)) o.forEach(scan); else if (o instanceof Map) o.forEach(scan); else if (o instanceof Stream) scan(o.dict); };
    while (todo.length) scan(todo.pop()!);
    const ren = (o: Obj): Obj => o instanceof Ref ? (order.has(o.n) ? new Ref(order.get(o.n)!) : null) : Array.isArray(o) ? o.map(ren) : o instanceof Map ? new Map([...o].map(([k, v]) => [k, ren(v)])) : o instanceof Stream ? new Stream(ren(o.dict) as Dict, o.raw) : o;
    this.objs = [null, ...list.map((n) => ren(objs[n]))];
    return roots.map(ren);
  }

  /** Serialize. `root` is the catalog. */
  save(root: Ref, o: SaveOpts = {}): Uint8Array {
    let info = o.info ?? null;
    if (o.dedupe) [root, info] = this.compact([root, info]) as [Ref, Obj];
    const sec = o.sec?.sec, id = o.id ?? o.sec?.id ?? randomBytes(16);
    let version = o.version ?? "1.4";
    const need = (v: string) => { if (v > version) version = v; };
    if (o.objstm) need("1.5");
    if (sec) need(sec.r >= 5 ? "1.7" : sec.r === 4 ? "1.6" : "1.4");
    if (sec && sec.r >= 5) { const cat = this.r(root); if (cat instanceof Map) cat.set("Extensions", D({ ADBE: D({ BaseVersion: N("1.7"), ExtensionLevel: 8 }) })); }
    const mode = o.streams ?? "keep";
    for (let i = 1; i < this.objs.length; i++) { const s = this.objs[i]; if (s instanceof Stream && !isName(s.dict.get("Type"), "XRef")) this.objs[i] = transformStream(s, mode, this); }
    const encRef = o.sec ? this.add(o.sec.dict) : undefined;
    const infoRef = info === null ? undefined : this.ref(info);

    const chunks: Uint8Array[] = [];
    let pos = 0;
    const put = (x: string | Uint8Array) => { const b = typeof x === "string" ? bin(x) : x; chunks.push(b); pos += b.length; };
    put(`%PDF-${version}\n%\xe2\xe3\xcf\xd3\n`);
    const off: number[] = new Array(this.objs.length).fill(-1), inStm = new Map<number, [number, number]>();
    const writeObj = (n: number, ob: Obj) => {
      off[n] = pos;
      const enc = sec && n !== encRef?.n ? sec : undefined;
      if (ob instanceof Stream) {
        const data = enc ? cryptBytes(enc, n, 0, ob.raw, true, "stm") : ob.raw, d = new Map(ob.dict);
        d.set("Length", data.length);
        put(`${n} 0 obj\n${ser(d, enc && ((b) => cryptBytes(enc, n, 0, b, true, "str")))}\nstream\n`);
        put(data);
        put("\nendstream\nendobj\n");
      } else put(`${n} 0 obj\n${ser(ob, enc && ((b) => cryptBytes(enc, n, 0, b, true, "str")))}\nendobj\n`);
    };
    const count = this.objs.length;
    if (o.objstm) {
      const small = [];
      for (let n = 1; n < count; n++) if (!(this.objs[n] instanceof Stream) && n !== encRef?.n) small.push(n);
      for (let i = 0; i < small.length; i += 100) {
        const group = small.slice(i, i + 100), body: string[] = [], head: string[] = [];
        let at = 0;
        const sn = this.alloc().n;
        group.forEach((n, k) => { const s = ser(this.objs[n]) + "\n"; head.push(`${n} ${at}`); body.push(s); at += s.length; inStm.set(n, [sn, k]); });
        const h = head.join(" ") + "\n";
        this.objs[sn] = new Stream(D({ Type: N("ObjStm"), N: group.length, First: h.length, Filter: N("FlateDecode") }), deflate(bin(h + body.join(""))));
      }
    }
    for (let n = 1; n < this.objs.length; n++) if (!inStm.has(n)) writeObj(n, this.objs[n]);
    const idStr = new PStr(id, true), size = this.objs.length + (o.objstm ? 1 : 0);
    const trailer = D({ Size: size, Root: root, Info: infoRef, ID: [idStr, idStr], Encrypt: encRef });
    if (o.objstm) {
      const xn = this.objs.length, rows = new Uint8Array(size * 7);
      off[xn] = pos;
      for (let n = 0; n < size; n++) {
        const s = inStm.get(n), [t, a, b] = n === 0 ? [0, 0, 65535] : s ? [2, s[0], s[1]] : [1, off[n], 0];
        rows.set([t, (a >>> 24) & 255, (a >>> 16) & 255, (a >>> 8) & 255, a & 255, (b >> 8) & 255, b & 255], n * 7);
      }
      const z = deflate(rows);
      trailer.set("Type", N("XRef")); trailer.set("W", [1, 4, 2]); trailer.set("Filter", N("FlateDecode")); trailer.set("Length", z.length);
      put(`${xn} 0 obj\n${ser(trailer)}\nstream\n`); put(z); put("\nendstream\nendobj\n");
      put(`startxref\n${off[xn]}\n%%EOF\n`);
    } else {
      const x = pos;
      let t = `xref\n0 ${size}\n0000000000 65535 f \n`;
      for (let n = 1; n < size; n++) t += off[n] < 0 ? "0000000000 65535 f \n" : `${String(off[n]).padStart(10, "0")} 00000 n \n`;
      put(t + `trailer\n${ser(trailer)}\nstartxref\n${x}\n%%EOF\n`);
    }
    return concat(chunks);
  }
}

/** Rewrite a whole document (with any in-memory edits) as a fresh file. */
export function rewrite(pdf: PDF, o: SaveOpts & { noInfo?: boolean } = {}): Uint8Array {
  const w = new Writer(), cp = w.copier(pdf);
  const root = w.ref(cp(pdf.trailer.get("Root")));
  const info = o.noInfo || !pdf.trailer.get("Info") ? undefined : cp(pdf.trailer.get("Info"));
  return w.save(root, { version: pdf.version, ...o, info });
}

/** Refs of page-tree nodes and pages, so copies never drag the old tree along. */
function treeRefs(pdf: PDF) {
  const m = new Map<number, Ref | null>(), seen = new Set<number>();
  const walk = (o: Obj | undefined) => { if (o instanceof Ref) { if (seen.has(o.n)) return; seen.add(o.n); m.set(o.n, null); } const d = pdf.d(o); if (d && !isName(d.get("Type"), "Page")) pdf.a(d.get("Kids")).forEach(walk); };
  walk(pdf.root.get("Pages"));
  for (const p of pdf.pages()) if (p.ref) m.set(p.ref.n, null);
  return m;
}

/** A new document from pages (they may repeat and come from several PDFs). `edit` can change each copied page. */
export function assemble(items: { pdf: PDF; page: Page }[], o: SaveOpts = {}, edit?: (d: Dict, i: number) => void): Uint8Array {
  const w = new Writer(), pagesRef = w.alloc(), maps = new Map<PDF, Map<number, Ref | null>>(), cps = new Map<PDF, Copy>(), claimed = new Set<string>();
  const refs = items.map((it) => {
    const r = w.alloc();
    let m = maps.get(it.pdf);
    if (!m) { maps.set(it.pdf, (m = treeRefs(it.pdf))); cps.set(it.pdf, w.copier(it.pdf, m)); }
    const key = `${[...maps.keys()].indexOf(it.pdf)}:${it.page.ref?.n}`;
    if (it.page.ref && !claimed.has(key)) { claimed.add(key); m.set(it.page.ref.n, r); }
    return r;
  });
  items.forEach((it, i) => {
    const d = new Map(it.page.dict);
    d.delete("Parent");
    const nd = cps.get(it.pdf)!(d) as Dict;
    nd.set("Parent", pagesRef);
    edit?.(nd, i);
    w.set(refs[i], nd);
  });
  w.set(pagesRef, D({ Type: N("Pages"), Kids: refs, Count: refs.length }));
  const first = items[0]?.pdf, info = first?.trailer.get("Info") ? cps.get(first)!(first.trailer.get("Info")) : undefined;
  const v = items.reduce((a, it) => (it.pdf.version > a ? it.pdf.version : a), "1.4");
  return w.save(w.add(D({ Type: N("Catalog"), Pages: pagesRef })), { version: v, info, ...o });
}

export type Placed = { ref: Ref; box: Box; rot: number };
/** Displayed size of a box after page rotation. */
export const shown = (box: Box, rot: number): [number, number] => (rot % 180 ? [box[3] - box[1], box[2] - box[0]] : [box[2] - box[0], box[3] - box[1]]);
/** Matrix drawing a placed page (visible box, rotation applied) into rect x,y,w,h: scaled to fit and centered (or stretched to fill). */
export function fit(p: { box: Box; rot: number }, x: number, y: number, w: number, h: number, stretch = false): Mat {
  const [x0, y0, x1, y1] = p.box, bw = x1 - x0, bh = y1 - y0, [dw, dh] = shown(p.box, p.rot);
  const r: Mat = p.rot === 90 ? [0, -1, 1, 0, 0, bw] : p.rot === 180 ? [-1, 0, 0, -1, bw, bh] : p.rot === 270 ? [0, 1, -1, 0, bh, 0] : IDENT;
  const sx = w / dw, sy = h / dh, s = Math.min(sx, sy);
  return mul(mul([1, 0, 0, 1, -x0, -y0], r), stretch ? [sx, 0, 0, sy, x, y] : [s, 0, 0, s, x + (w - dw * s) / 2, y + (h - dh * s) / 2]);
}
export const cm = (m: Mat) => m.map((v) => +v.toFixed(5)).join(" ") + " cm";

/** Builds new sheets that draw pages of other PDFs as form XObjects (n-up, booklets, posters…). */
export class Composer {
  w = new Writer();
  pagesRef = this.w.alloc();
  kids: Ref[] = [];
  private cps = new Map<PDF, Copy>();
  private forms = new Map<Dict, Placed>();
  copy(pdf: PDF): Copy { let c = this.cps.get(pdf); if (!c) this.cps.set(pdf, (c = this.w.copier(pdf, treeRefs(pdf)))); return c; }
  form(pdf: PDF, page: Page): Placed {
    let f = this.forms.get(page.dict);
    if (!f) this.forms.set(page.dict, (f = pageForm(this.w, this.copy(pdf), pdf, page)));
    return f;
  }
  page(width: number, height: number, content: string, res: Dict, extra?: Dict): Ref {
    const r = this.w.add(D({ Type: N("Page"), Parent: this.pagesRef, MediaBox: [0, 0, +width.toFixed(3), +height.toFixed(3)], Resources: res, Contents: this.w.add(new Stream(D({ Filter: N("FlateDecode") }), deflate(bin(content)))) }));
    if (extra) for (const [k, v] of extra) (this.w.objs[r.n] as Dict).set(k, v);
    this.kids.push(r);
    return r;
  }
  save(o: SaveOpts = {}): Uint8Array {
    this.w.set(this.pagesRef, D({ Type: N("Pages"), Kids: this.kids, Count: this.kids.length }));
    return this.w.save(this.w.add(D({ Type: N("Catalog"), Pages: this.pagesRef })), o);
  }
}

/** A page as a form XObject (its visible box as BBox). */
export function pageForm(w: Writer, cp: Copy, pdf: PDF, page: Page): Placed {
  const box = pdf.box(page);
  const s = new Stream(D({ Type: N("XObject"), Subtype: N("Form"), BBox: [...box], Resources: cp(page.dict.get("Resources") ?? new Map()), Filter: N("FlateDecode") }), deflate(pdf.contents(page)));
  return { ref: w.add(s), box, rot: pdf.rotation(page) };
}
