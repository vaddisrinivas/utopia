// MP4/MOV (ISO BMFF) parsing and remuxing, plus Matroska/WebM (EBML) parsing. No codecs: samples are copied as-is.
import { UserError } from "@utopia/util/say";
import { Buf } from "./files-media-codec";

export type Box = { type: string; start: number; body: number; end: number };
const be16 = (d: Uint8Array, i: number) => (d[i] << 8) | d[i + 1];
const be32 = (d: Uint8Array, i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
const be64 = (d: Uint8Array, i: number) => be32(d, i) * 2 ** 32 + be32(d, i + 4);
const fourcc = (d: Uint8Array, i: number) => String.fromCharCode(d[i], d[i + 1], d[i + 2], d[i + 3]);

export function boxes(d: Uint8Array, a: number, b: number): Box[] {
  const out: Box[] = [];
  for (let p = a; p + 8 <= b; ) {
    let size = be32(d, p), body = p + 8;
    if (size === 1) { size = be64(d, p + 8); body = p + 16; }
    else if (size === 0) size = b - p;
    if (size < 8 || p + size > b) break;
    out.push({ type: fourcc(d, p + 4), start: p, body, end: p + size });
    p += size;
  }
  return out;
}
export const child = (_d: Uint8Array, list: Box[], type: string) => list.find((b) => b.type === type);
const kids = (d: Uint8Array, b: Box | undefined) => (b ? boxes(d, b.body, b.end) : []);
const path = (d: Uint8Array, b: Box | undefined, ...types: string[]) => { let cur = b; for (const t of types) cur = cur && child(d, kids(d, cur), t); return cur; };

export const isMp4 = (d: Uint8Array) => ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(fourcc(d, 4));
export const isMkv = (d: Uint8Array) => be32(d, 0) === 0x1a45dfa3;

export type Sample = { off: number; size: number; dts: number; dur: number; cts: number; sync: boolean; desc: number };
export type Track = {
  id: number; handler: string; codec: string; timescale: number; duration: number; language: string; name: string; box: Box; samples: Sample[];
  width?: number; height?: number; channels?: number; rate?: number; bits?: number; profile?: string; matrix?: number[]; hdr?: string;
};
export type Movie = { brand: string; compatible: string[]; timescale: number; duration: number; created?: string; tracks: Track[]; moov: Box; top: Box[]; fragmented: boolean };

const lang = (v: number) => (v === 0x7fff || v === 0 ? "und" : String.fromCharCode(((v >> 10) & 31) + 0x60, ((v >> 5) & 31) + 0x60, (v & 31) + 0x60));
const macDate = (s: number) => (s > 0 ? new Date((s - 2082844800) * 1000).toISOString() : undefined);

function sampleTable(d: Uint8Array, stbl: Box): Sample[] {
  const get = (t: string) => child(d, kids(d, stbl), t);
  const stts = get("stts"), ctts = get("ctts"), stsc = get("stsc"), stsz = get("stsz") ?? get("stz2"), stco = get("stco") ?? get("co64"), stss = get("stss");
  if (!stts || !stsc || !stsz || !stco) return [];
  const n = be32(d, stsz.body + 8), sizes = new Array<number>(n);
  if (stsz.type === "stsz") { const fixed = be32(d, stsz.body + 4); for (let i = 0; i < n; i++) sizes[i] = fixed || be32(d, stsz.body + 12 + 4 * i); }
  else { const f = d[stsz.body + 7]; for (let i = 0; i < n; i++) sizes[i] = f === 16 ? be16(d, stsz.body + 12 + 2 * i) : f === 8 ? d[stsz.body + 12 + i] : (d[stsz.body + 12 + (i >> 1)] >> (i & 1 ? 0 : 4)) & 15; }
  const out: Sample[] = [];
  const nc = be32(d, stco.body + 4), chunk = (i: number) => (stco.type === "co64" ? be64(d, stco.body + 8 + 8 * i) : be32(d, stco.body + 8 + 4 * i));
  const ns = be32(d, stsc.body + 4);
  let s = 0;
  for (let e = 0; e < ns; e++) {
    const q = stsc.body + 8 + 12 * e, first = be32(d, q) - 1, per = be32(d, q + 4), desc = be32(d, q + 8), last = e + 1 < ns ? be32(d, q + 12) - 1 : nc;
    for (let c = first; c < last && s < n; c++) {
      let off = chunk(c);
      for (let k = 0; k < per && s < n; k++, s++) { out.push({ off, size: sizes[s], dts: 0, dur: 0, cts: 0, sync: !stss, desc }); off += sizes[s]; }
    }
  }
  let t = 0, i = 0;
  for (let e = 0, ne = be32(d, stts.body + 4); e < ne; e++) {
    const cnt = be32(d, stts.body + 8 + 8 * e), delta = be32(d, stts.body + 12 + 8 * e);
    for (let k = 0; k < cnt && i < out.length; k++, i++) { out[i].dts = t; out[i].dur = delta; t += delta; }
  }
  if (ctts) for (let e = 0, i2 = 0, ne = be32(d, ctts.body + 4); e < ne; e++) {
    const cnt = be32(d, ctts.body + 8 + 8 * e), off = be32(d, ctts.body + 12 + 8 * e) | 0;
    for (let k = 0; k < cnt && i2 < out.length; k++) out[i2++].cts = off;
  }
  if (stss) for (let e = 0, ne = be32(d, stss.body + 4); e < ne; e++) { const k = be32(d, stss.body + 8 + 4 * e) - 1; if (out[k]) out[k].sync = true; }
  return out;
}

function esdsProfile(d: Uint8Array, a: number, b: number) {
  for (let p = a + 4; p < b; ) { // descriptors: tag, size (7-bit chunks), body
    const tag = d[p++];
    let size = 0;
    for (let k = 0; k < 4; k++) { const x = d[p++]; size = (size << 7) | (x & 127); if (!(x & 0x80)) break; }
    if (tag === 3) { const flags = d[p + 2]; p += 3 + (flags & 0x80 ? 2 : 0) + (flags & 0x40 ? 1 + d[p + 3] : 0) + (flags & 0x20 ? 2 : 0); continue; }
    if (tag === 4) { const ot = d[p]; if (ot !== 0x40) return ot === 0x6b || ot === 0x69 ? "MP3" : `objectType 0x${ot.toString(16)}`; p += 13; continue; }
    if (tag === 5) { const aot = d[p] >> 3; return ({ 1: "AAC Main", 2: "AAC LC", 3: "AAC SSR", 4: "AAC LTP", 5: "HE-AAC", 29: "HE-AACv2", 23: "AAC LD", 39: "AAC ELD" } as Record<number, string>)[aot] ?? `AAC (object type ${aot})`; }
    p += size;
  }
  return undefined;
}

export function readMovie(d: Uint8Array): Movie {
  const top = boxes(d, 0, d.length), moov = child(d, top, "moov");
  if (!moov) throw new UserError("Not an MP4/MOV file (no moov box)");
  const ftyp = child(d, top, "ftyp"), mvhd = child(d, kids(d, moov), "mvhd")!, v1 = d[mvhd.body] === 1;
  const timescale = be32(d, mvhd.body + (v1 ? 20 : 12)), duration = v1 ? be64(d, mvhd.body + 24) : be32(d, mvhd.body + 16);
  const tracks: Track[] = [];
  for (const trak of kids(d, moov).filter((b) => b.type === "trak")) {
    const tkhd = path(d, trak, "tkhd")!, mdhd = path(d, trak, "mdia", "mdhd")!, hdlr = path(d, trak, "mdia", "hdlr")!, stbl = path(d, trak, "mdia", "minf", "stbl")!;
    const tv1 = d[tkhd.body] === 1, mv1 = d[mdhd.body] === 1, mo = tv1 ? 52 : 40;
    const t: Track = {
      id: be32(d, tkhd.body + (tv1 ? 20 : 12)), handler: fourcc(d, hdlr.body + 8), codec: "", box: trak,
      timescale: be32(d, mdhd.body + (mv1 ? 20 : 12)), duration: mv1 ? be64(d, mdhd.body + 24) : be32(d, mdhd.body + 16), language: lang(be16(d, mdhd.body + (mv1 ? 32 : 20))),
      name: new TextDecoder().decode(d.subarray(hdlr.body + 24, hdlr.end)).replace(/\0[\s\S]*$/, "").replace(/^[\x00-\x1f]/, ""),
      samples: stbl ? sampleTable(d, stbl) : [], matrix: Array.from({ length: 9 }, (_, k) => be32(d, tkhd.body + mo + 4 * k) | 0),
    };
    const stsd = stbl && child(d, kids(d, stbl), "stsd");
    if (stsd) {
      const e = boxes(d, stsd.body + 8, stsd.end)[0];
      if (e) {
        t.codec = e.type;
        if (t.handler === "vide") {
          t.width = be16(d, e.body + 24); t.height = be16(d, e.body + 26);
          const ext = boxes(d, e.body + 78, e.end), avcC = child(d, ext, "avcC"), hvcC = child(d, ext, "hvcC"), colr = child(d, ext, "colr");
          if (avcC) t.profile = `${({ 66: "Baseline", 77: "Main", 88: "Extended", 100: "High", 110: "High 10", 122: "High 4:2:2", 244: "High 4:4:4" } as Record<number, string>)[d[avcC.body + 1]] ?? d[avcC.body + 1]}@L${d[avcC.body + 3] / 10}`;
          if (hvcC) t.profile = `${["", "Main", "Main 10", "Main Still"][d[hvcC.body + 1] & 31] || d[hvcC.body + 1] & 31}@L${d[hvcC.body + 12] / 30}`;
          if (colr && fourcc(d, colr.body) === "nclx") { const tr = be16(d, colr.body + 6); t.hdr = tr === 16 ? "HDR10 (PQ)" : tr === 18 ? "HLG" : undefined; }
          if (e.type === "dvh1" || e.type === "dvhe" || ext.some((b) => b.type === "dvcC" || b.type === "dvvC")) t.hdr = "Dolby Vision";
        } else if (t.handler === "soun") {
          t.channels = be16(d, e.body + 16); t.bits = be16(d, e.body + 18); t.rate = be32(d, e.body + 24) >>> 16;
          const ver = be16(d, e.body + 8), ext = boxes(d, e.body + 28 + (ver === 1 ? 16 : ver === 2 ? 36 : 0), e.end), esds = child(d, ext, "esds");
          if (ver === 2) { t.rate = Math.round(new DataView(d.buffer, d.byteOffset + e.body + 32, 8).getFloat64(0)); t.channels = be32(d, e.body + 40); }
          if (esds) t.profile = esdsProfile(d, esds.body, esds.end);
        }
      }
    }
    tracks.push(t);
  }
  const brand = ftyp ? fourcc(d, ftyp.body) : "qt  ";
  return {
    brand, compatible: ftyp ? Array.from({ length: (ftyp.end - ftyp.body - 8) / 4 }, (_, k) => fourcc(d, ftyp.body + 8 + 4 * k)) : [], timescale, duration,
    created: macDate(v1 ? be64(d, mvhd.body + 4) : be32(d, mvhd.body + 4)), tracks, moov, top, fragmented: !!child(d, kids(d, moov), "mvex"),
  };
}

export const KIND: Record<string, string> = { vide: "video", soun: "audio", text: "text", sbtl: "subtitle", subt: "subtitle", clcp: "captions", tmcd: "timecode", meta: "metadata", hint: "hint" };

/** Chapters: Nero `chpl` in moov/udta, or a QuickTime chapter (text) track. */
export function mp4Chapters(d: Uint8Array, m: Movie) {
  const chpl = path(d, m.moov, "udta", "chpl");
  const total = m.duration / m.timescale;
  let list: { start: number; title: string }[] = [];
  if (chpl) {
    let p = chpl.body + 4 + (d[chpl.body] ? 4 : 0);
    const n = d[p++];
    for (let k = 0; k < n; k++) { const t = be64(d, p) / 1e7, len = d[p + 8]; list.push({ start: t, title: new TextDecoder().decode(d.subarray(p + 9, p + 9 + len)) }); p += 9 + len; }
  } else {
    const refs = chapterTracks(d, m), ct = m.tracks.find((t) => refs.has(t.id) && t.handler === "text");
    if (ct) list = ct.samples.map((s) => ({ start: s.dts / ct.timescale, title: new TextDecoder().decode(d.subarray(s.off + 2, s.off + 2 + be16(d, s.off))) }));
  }
  return list.map((c, k) => ({ start: +c.start.toFixed(3), end: +(list[k + 1]?.start ?? total).toFixed(3), title: c.title }));
}

/** Timed text of an MP4 subtitle track (tx3g/mov_text or wvtt). */
export function mp4Cues(d: Uint8Array, t: Track) {
  const cues: { start: number; end: number; text: string }[] = [];
  for (const s of t.samples) {
    let text = "";
    if (t.codec === "wvtt") { for (const b of boxes(d, s.off, s.off + s.size)) if (b.type === "vttc") { const payl = child(d, kids(d, b), "payl"); if (payl) text += new TextDecoder().decode(d.subarray(payl.body, payl.end)); } }
    else if (s.size >= 2) text = new TextDecoder().decode(d.subarray(s.off + 2, s.off + 2 + be16(d, s.off)));
    if (text.trim()) cues.push({ start: s.dts / t.timescale, end: (s.dts + s.dur) / t.timescale, text });
  }
  return cues;
}

// ---------- remuxing ----------

/** A track to write: its samples (timestamps from 0), an optional new matrix, media time to skip at the start, and a length cap (seconds). */
export type Out = { track: Track; samples: Sample[]; matrix?: number[]; skip?: number; len?: number };
const u32b = (v: number) => Uint8Array.of(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function box(type: string, ...parts: Uint8Array[]) {
  const n = 8 + parts.reduce((s, p) => s + p.length, 0), b = new Uint8Array(n);
  b.set(u32b(n)); b.set(ascii(type), 4);
  parts.reduce((o, p) => (b.set(p, o), o + p.length), 8);
  return b;
}
/** A full box of 32-bit words (version/flags first), written without spreading large arrays. */
function words(type: string, head: number[], list: ArrayLike<number> = []) {
  const b = new Uint8Array(8 + 4 * (head.length + list.length)), v = new DataView(b.buffer);
  v.setUint32(0, b.length); b.set(ascii(type), 4);
  head.forEach((x, k) => v.setUint32(8 + 4 * k, x >>> 0));
  for (let k = 0, o = 8 + 4 * head.length; k < list.length; k++, o += 4) v.setUint32(o, list[k] >>> 0);
  return b;
}
const runs = (xs: number[]) => { const out: number[] = []; for (const x of xs) { if (out.length && out[out.length - 1] === x) out[out.length - 2]++; else out.push(1, x); } return out; };

/** Copies a box, replacing descendants per `edit` (null drops, bytes replace, undefined keeps and recurses into containers). */
function rebuild(d: Uint8Array, b: Box, edit: (b: Box) => Uint8Array | null | undefined): Uint8Array | null {
  const r = edit(b);
  if (r !== undefined) return r;
  if (!CONTAINERS.has(b.type)) return d.slice(b.start, b.end);
  return box(b.type, ...boxes(d, b.body, b.end).map((c) => rebuild(d, c, edit)).filter((x): x is Uint8Array => !!x));
}
const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl", "udta", "edts", "dinf", "tref"]);
const SAMPLE_BOXES = new Set(["stts", "ctts", "stsc", "stsz", "stz2", "stco", "co64", "stss", "sdtp", "stps", "sgpd", "sbgp", "cslg", "saiz", "saio", "subs"]);

/** The source edit list's first real entry: media time where presentation starts, and its length in seconds. */
function sourceEdit(d: Uint8Array, t: Track, movieScale: number) {
  const elst = path(d, t.box, "edts", "elst");
  if (!elst) return null;
  const v1 = d[elst.body] === 1, n = be32(d, elst.body + 4), w = v1 ? 20 : 12;
  for (let k = 0; k < n; k++) {
    const p = elst.body + 8 + k * w, seg = v1 ? be64(d, p) : be32(d, p), mt = v1 ? be64(d, p + 8) : be32(d, p + 4) | 0;
    if (mt !== -1 && mt < 2 ** 63) return { start: mt, seconds: seg / movieScale };
  }
  return null;
}

/**
 * A new MP4/MOV holding the chosen samples of the chosen tracks (from one or more source files), `moov` first,
 * samples interleaved in ~0.5 s chunks. Track sample tables, durations and edit lists are rebuilt; codec data is copied.
 */
export function writeMovie(src: { d: Uint8Array; movie: Movie }[], outs: Out[], opts: { brand?: string; cut?: boolean } = {}): Uint8Array {
  const { d: d0, movie: m0 } = src[0], ts = m0.timescale || 1000, from = (t: Track) => src.find((s) => s.movie.tracks.includes(t))!, owner = (t: Track) => from(t).d;
  if (outs.some((o) => !o.samples.length)) throw new UserError("A track has no samples here (fragmented MP4s and empty cuts can't be remuxed)");
  const ids = new Map(outs.flatMap((o, k) => (owner(o.track) === d0 ? [[o.track.id, k + 1] as [number, number]] : [])));
  const durOf = (o: Out) => o.samples.reduce((s, x) => s + x.dur, 0);
  const chunks: { o: number; first: number; count: number; desc: number; bytes: number }[] = [], idx = outs.map(() => 0);
  for (;;) { // walk tracks in time order, grouping consecutive samples of one track into chunks
    let best = -1, bt = Infinity;
    outs.forEach((o, k) => { const s = o.samples[idx[k]]; if (s && s.dts / o.track.timescale < bt) { bt = s.dts / o.track.timescale; best = k; } });
    if (best < 0) break;
    const o = outs[best], first = idx[best], limit = o.samples[first].dts + o.track.timescale / 2;
    let count = 0, bytes = 0;
    while (idx[best] < o.samples.length && o.samples[idx[best]].dts < limit && o.samples[idx[best]].desc === o.samples[first].desc) { bytes += o.samples[idx[best]].size; idx[best]++; count++; }
    chunks.push({ o: best, first, count, desc: o.samples[first].desc, bytes });
  }
  const brand = opts.brand ?? m0.brand, ftyp = box("ftyp", ascii(brand), u32b(0x200), ...[...new Set([brand, "isom", "iso2", "mp41"])].map(ascii));
  const mdatSize = chunks.reduce((s, c) => s + c.bytes, 0), big = mdatSize + 2e6 > 2 ** 32;
  const moov = (base: number) => {
    const offsets = outs.map(() => [] as number[]);
    chunks.reduce((off, c) => (offsets[c.o].push(off), off + c.bytes), base);
    const traks = outs.map((o, k) => {
      const d = owner(o.track), s = o.samples, dur = durOf(o), my = chunks.filter((c) => c.o === k);
      const tts = o.track.timescale, srcEdit = o.samples === o.track.samples ? sourceEdit(d, o.track, from(o.track).movie.timescale || 1000) : null;
      const start = (srcEdit ? srcEdit.start : Math.max(0, Math.min(...s.slice(0, 16).map((x) => x.dts + x.cts)))) + (o.skip ?? 0), end = Math.max(...s.slice(-16).map((x) => x.dts + x.cts + x.dur));
      const shown = Math.max(0, Math.min(end - start, srcEdit && srcEdit.seconds > 0 ? Math.round(srcEdit.seconds * tts) : Infinity, o.len !== undefined && Number.isFinite(o.len) ? Math.round(o.len * tts) : Infinity)), movieDur = Math.round((shown / o.track.timescale) * ts), stsc: number[] = [];
      my.forEach((c, i) => { const n = stsc.length; if (!n || stsc[n - 2] !== c.count || stsc[n - 1] !== c.desc) stsc.push(i + 1, c.count, c.desc); });
      const syncs = s.every((x) => x.sync) ? null : s.flatMap((x, i) => (x.sync ? [i + 1] : [])), size0 = s[0].size, sameSize = s.every((x) => x.size === size0);
      const setDur = (b: Box, at: number, v1: boolean, v: number) => { const t = d.slice(b.start, b.end), w = new DataView(t.buffer); if (v1) { w.setUint32(at, Math.floor(v / 2 ** 32)); w.setUint32(at + 4, v >>> 0); } else w.setUint32(at, v); return t; };
      const edit = (b: Box): Uint8Array | null | undefined => {
        if (b.type === "trak") return box("trak", ...kids(d, b).flatMap((c) => (c.type === "edts" ? [] : c.type === "tkhd" ? [edit(c)!, box("edts", words("elst", [0, 1, movieDur, start, 0x10000]))] : [rebuild(d, c, edit)])).filter((x): x is Uint8Array => !!x));
        if (b.type === "tkhd") {
          const v1 = d[b.body] === 1, t = setDur(b, 8 + (v1 ? 28 : 20), v1, movieDur), w = new DataView(t.buffer);
          w.setUint32(8 + (v1 ? 20 : 12), k + 1);
          if (o.matrix) o.matrix.forEach((x, j) => w.setInt32(8 + (v1 ? 52 : 40) + 4 * j, x));
          return t;
        }
        if (b.type === "mdhd") return setDur(b, 8 + (d[b.body] === 1 ? 24 : 16), d[b.body] === 1, dur);
        if (b.type === "tref") {
          const kids2: Uint8Array[] = [];
          for (const c of boxes(d, b.body, b.end)) { const list: number[] = []; for (let p = c.body; p + 4 <= c.end; p += 4) { const id = ids.get(be32(d, p)); if (id && d === d0) list.push(id); } if (list.length) kids2.push(words(c.type, [], list)); }
          return kids2.length ? box("tref", ...kids2) : null;
        }
        if (b.type === "stbl") {
          const ctts = s.some((x) => x.cts) ? words("ctts", [s.some((x) => x.cts < 0) ? 0x1000000 : 0, 0], runs(s.map((x) => x.cts))) : null;
          if (ctts) new DataView(ctts.buffer).setUint32(12, (ctts.length - 16) / 8);
          const stts = runs(s.map((x) => x.dur)), stco = big ? words("co64", [0, offsets[k].length], offsets[k].flatMap((x) => [Math.floor(x / 2 ** 32), x >>> 0])) : words("stco", [0, offsets[k].length], offsets[k]);
          return box("stbl", ...boxes(d, b.body, b.end).filter((c) => !SAMPLE_BOXES.has(c.type)).map((c) => d.slice(c.start, c.end)),
            words("stts", [0, stts.length / 2], stts), ...(ctts ? [ctts] : []), words("stsc", [0, stsc.length / 3], stsc),
            sameSize ? words("stsz", [0, size0, s.length]) : words("stsz", [0, 0, s.length], s.map((x) => x.size)), stco, ...(syncs ? [words("stss", [0, syncs.length], syncs)] : []));
        }
        return undefined;
      };
      return edit(o.track.box)!;
    });
    const mvhd = child(d0, kids(d0, m0.moov), "mvhd")!, v1 = d0[mvhd.body] === 1, mv = d0.slice(mvhd.start, mvhd.end), w = new DataView(mv.buffer);
    const total = Math.max(0, ...traks.map((t) => { const tk = boxes(t, 8, t.length)[0], tv1 = t[tk.body] === 1; return tv1 ? be64(t, tk.body + 28) : be32(t, tk.body + 20); }));
    if (v1) { w.setUint32(8 + 24, Math.floor(total / 2 ** 32)); w.setUint32(8 + 28, total >>> 0); } else w.setUint32(8 + 16, total);
    w.setUint32(mv.length - 4, outs.length + 1);
    const udta = child(d0, kids(d0, m0.moov), "udta"), keepUdta = udta && rebuild(d0, udta, (b) => (opts.cut && b.type === "chpl" ? null : undefined));
    return box("moov", mv, ...traks, ...(keepUdta ? [keepUdta] : []));
  };
  const base = ftyp.length + moov(0).length + (big ? 16 : 8), mv = moov(base), out = new Buf(base + mdatSize);
  out.bytes(ftyp); out.bytes(mv);
  if (big) { out.u32be(1); out.bytes(ascii("mdat")); out.u32be(Math.floor((mdatSize + 16) / 2 ** 32)); out.u32be((mdatSize + 16) >>> 0); }
  else { out.u32be(mdatSize + 8); out.bytes(ascii("mdat")); }
  for (const c of chunks) { const o = outs[c.o], d = owner(o.track); for (let i = c.first; i < c.first + c.count; i++) out.bytes(d.subarray(o.samples[i].off, o.samples[i].off + o.samples[i].size)); }
  return out.done();
}

/**
 * Samples of a track between two times (seconds), rebased to 0. `snap` starts at the sync sample at or before `from`;
 * otherwise `skip` is the media time before `from` inside the first sample (for the edit list).
 */
export function cut(t: Track, from: number, to: number, snap: boolean) {
  const ts = t.timescale, s = t.samples;
  let a = s.findIndex((x) => (x.dts + x.dur) / ts > from);
  if (a < 0) return { samples: [] as Sample[], start: from, skip: 0 };
  if (snap) while (a > 0 && !s[a].sync) a--;
  const start = snap ? s[a].dts / ts : from, out: Sample[] = [];
  for (let i = a; i < s.length && s[i].dts / ts < to; i++) out.push({ ...s[i], dts: s[i].dts - s[a].dts });
  return { samples: out, start, skip: snap ? 0 : Math.max(0, Math.round(from * ts) - s[a].dts) };
}

/** Seconds of media skipped before presentation starts (B-frame delay, AAC priming), from the source edit list. */
export const editOffset = (d: Uint8Array, m: Movie, t: Track) => (sourceEdit(d, t, m.timescale || 1000)?.start ?? 0) / t.timescale;

/** IDs of tracks used as QuickTime chapter lists. */
export function chapterTracks(d: Uint8Array, m: Movie) {
  const refs = new Set<number>();
  for (const t of m.tracks) { const chap = path(d, t.box, "tref", "chap"); if (chap) for (let p = chap.body; p + 4 <= chap.end; p += 4) refs.add(be32(d, p)); }
  return refs;
}

// ---------- Matroska / WebM ----------

type MkvTrack = { number: number; type: string; codec: string; language: string; name?: string; width?: number; height?: number; rate?: number; channels?: number; bits?: number; priv?: Uint8Array; defaultDuration?: number };
export type Frame = { time: number; dur: number; key: boolean; data: Uint8Array };
export type Mkv = { docType: string; duration: number; title?: string; app?: string; date?: string; tracks: MkvTrack[]; chapters: { start: number; end: number; title: string }[]; tags: Record<string, string>; frames: (track: number) => Frame[] };
const ID = { EBML: 0x1a45dfa3, DocType: 0x4282, Segment: 0x18538067, SeekHead: 0x114d9b74, Info: 0x1549a966, Tracks: 0x1654ae6b, TrackEntry: 0xae, Cluster: 0x1f43b675, Cues: 0x1c53bb6b, Chapters: 0x1043a770, Tags: 0x1254c367, BlockGroup: 0xa0, Block: 0xa1, SimpleBlock: 0xa3, Timecode: 0xe7, Void: 0xec };
const MASTER = new Set([ID.EBML, ID.Segment, ID.SeekHead, ID.Info, ID.Tracks, ID.TrackEntry, 0xe0, 0xe1, ID.Chapters, 0x45b9, 0xb6, 0x80, ID.Cluster, ID.BlockGroup, ID.Tags, 0x7373, 0x67c8, 0x63c0, 0x6d80, 0x6240]);
const TOP = new Set([ID.SeekHead, ID.Info, ID.Tracks, ID.Cluster, ID.Cues, ID.Chapters, ID.Tags, 0x1941a469]);
type El = { id: number; start: number; at: number; end: number; kids?: El[] };

function vint(d: Uint8Array, p: number, keep: boolean): [number, number] {
  const b = d[p], len = Math.clz32(b) - 23;
  if (len < 1 || len > 8) throw new UserError("Corrupt Matroska data");
  let v = keep ? b : b & (0xff >> len), all = (b & (0xff >> len)) === 0xff >> len;
  for (let k = 1; k < len; k++) { v = v * 256 + d[p + k]; if (d[p + k] !== 255) all = false; }
  return [all && !keep ? -1 : v, len];
}
/** Elements between a and b. An unknown-size element runs until a sibling-level ID (a top-level one) appears. */
function ebml(d: Uint8Array, a: number, b: number, stopAtTop = false): El[] {
  const out: El[] = [];
  for (let p = a; p < b; ) {
    const [id, il] = vint(d, p, true);
    if (stopAtTop && (TOP.has(id) || id === ID.Segment)) break;
    const [size, sl] = vint(d, p + il, false), at = p + il + sl, el: El = { id, start: p, at, end: size < 0 ? b : Math.min(b, at + size) };
    if (MASTER.has(id)) {
      el.kids = ebml(d, at, el.end, size < 0);
      if (size < 0) el.end = el.kids.length ? el.kids[el.kids.length - 1].end : at;
    }
    out.push(el);
    p = el.end;
  }
  return out;
}

export function readMkv(d: Uint8Array): Mkv {
  const root = ebml(d, 0, d.length), uint = (e?: El) => { let v = 0; if (e) for (let i = e.at; i < e.end; i++) v = v * 256 + d[i]; return v; };
  const flt = (e?: El) => (!e ? 0 : e.end - e.at === 4 ? new DataView(d.buffer, d.byteOffset + e.at, 4).getFloat32(0) : new DataView(d.buffer, d.byteOffset + e.at, 8).getFloat64(0));
  const text = (e?: El) => (e ? new TextDecoder().decode(d.subarray(e.at, e.end)).replace(/\0+$/, "") : undefined);
  const one = (list: El[] | undefined, id: number) => list?.find((x) => x.id === id), all = (list: El[] | undefined, id: number) => list?.filter((x) => x.id === id) ?? [];
  const docType = text(one(one(root, ID.EBML)?.kids, ID.DocType)) ?? "matroska", seg = one(root, ID.Segment);
  if (!seg) throw new UserError("Not a Matroska/WebM file");
  const info = one(seg.kids, ID.Info)?.kids, scale = uint(one(info, 0x2ad7b1)) || 1e6, dateNs = one(info, 0x4461);
  const tracks = all(one(seg.kids, ID.Tracks)?.kids, ID.TrackEntry).map((t): MkvTrack => {
    const k = t.kids, v = one(k, 0xe0)?.kids, a = one(k, 0xe1)?.kids, type = uint(one(k, 0x83)), priv = one(k, 0x63a2);
    return {
      number: uint(one(k, 0xd7)), type: ({ 1: "video", 2: "audio", 17: "subtitle", 16: "logo", 18: "buttons", 32: "control" } as Record<number, string>)[type] ?? `type ${type}`, codec: text(one(k, 0x86)) ?? "",
      language: text(one(k, 0x22b59c)) ?? "eng", name: text(one(k, 0x536e)), width: v ? uint(one(v, 0xb0)) : undefined, height: v ? uint(one(v, 0xba)) : undefined,
      rate: a ? flt(one(a, 0xb5)) || 8000 : undefined, channels: a ? uint(one(a, 0x9f)) || 1 : undefined, bits: a ? uint(one(a, 0x6264)) || undefined : undefined,
      priv: priv && d.subarray(priv.at, priv.end), defaultDuration: uint(one(k, 0x23e383)) || undefined,
    };
  });
  const clusters = all(seg.kids, ID.Cluster);
  const frames = (track: number) => {
    const out: Frame[] = [];
    for (const c of clusters) {
      const base = uint(one(c.kids, ID.Timecode));
      for (const e of c.kids ?? []) {
        const blk = e.id === ID.SimpleBlock ? e : e.id === ID.BlockGroup ? one(e.kids, ID.Block) : undefined;
        if (!blk) continue;
        const [tn, l] = vint(d, blk.at, false);
        if (tn !== track) continue;
        const rel = ((d[blk.at + l] << 24) >> 16) | d[blk.at + l + 1], flags = d[blk.at + l + 2], time = ((base + rel) * scale) / 1e9;
        const dur = (uint(e.id === ID.BlockGroup ? one(e.kids, 0x9b) : undefined) * scale) / 1e9, key = e.id === ID.SimpleBlock ? !!(flags & 0x80) : !one(e.kids, 0xfb);
        for (const data of unlace(d, blk.at + l + 3, blk.end, (flags >> 1) & 3)) out.push({ time, dur, key, data });
      }
    }
    return out;
  };
  let duration = (flt(one(info, 0x4489)) * scale) / 1e9;
  if (!duration && clusters.length) duration = (uint(one(clusters[clusters.length - 1].kids, ID.Timecode)) * scale) / 1e9;
  const chapters: Mkv["chapters"] = [];
  for (const ed of all(one(seg.kids, ID.Chapters)?.kids, 0x45b9)) for (const at of all(ed.kids, 0xb6)) chapters.push({ start: uint(one(at.kids, 0x91)) / 1e9, end: uint(one(at.kids, 0x92)) / 1e9, title: text(one(one(at.kids, 0x80)?.kids, 0x85)) ?? "" });
  chapters.forEach((c, k) => { if (!c.end) c.end = chapters[k + 1]?.start ?? duration; });
  const tags: Record<string, string> = {};
  for (const tg of all(one(seg.kids, ID.Tags)?.kids, 0x7373).filter((x) => !one(one(x.kids, 0x63c0)?.kids, 0x63c5))) for (const st of all(tg.kids, 0x67c8)) { const n = text(one(st.kids, 0x45a3)), v = text(one(st.kids, 0x4487)); if (n && v) tags[n.toLowerCase()] = v; }
  return {
    docType, duration: +duration.toFixed(3), title: text(one(info, 0x7ba9)), app: text(one(info, 0x4d80)),
    date: dateNs ? new Date(Date.UTC(2001, 0, 1) + ((be32(d, dateNs.at) | 0) * 2 ** 32 + be32(d, dateNs.at + 4)) / 1e6).toISOString() : undefined,
    tracks, chapters: chapters.map((c) => ({ start: +c.start.toFixed(3), end: +c.end.toFixed(3), title: c.title })), tags, frames,
  };
}

/** Frames of a block: no lacing, Xiph (1), fixed-size (2) or EBML (3) lacing. */
function unlace(d: Uint8Array, p: number, end: number, lacing: number): Uint8Array[] {
  if (!lacing) return [d.subarray(p, end)];
  const n = d[p++] + 1, sizes: number[] = [];
  if (lacing === 1) for (let k = 0; k < n - 1; k++) { let s = 0, x; do { x = d[p++]; s += x; } while (x === 255); sizes.push(s); }
  else if (lacing === 3) {
    let [s, l] = vint(d, p, false);
    p += l; sizes.push(s);
    for (let k = 1; k < n - 1; k++) { const [raw, l2] = vint(d, p, false); p += l2; s += raw - (2 ** (7 * l2 - 1) - 1); sizes.push(s); }
  } else { const each = (end - p) / n; for (let k = 0; k < n - 1; k++) sizes.push(each); }
  sizes.push(end - p - sizes.reduce((x, y) => x + y, 0));
  return sizes.map((s) => { const f = d.subarray(p, p + s); p += s; return f; });
}

const idBytes = (id: number) => { const out: number[] = []; for (let v = id; v; v = Math.floor(v / 256)) out.unshift(v & 255); return out; };
/** An EBML element with an 8-byte size. */
export function element(id: number, parts: Uint8Array[]) {
  const n = parts.reduce((s, p) => s + p.length, 0), ib = idBytes(id), b = new Uint8Array(ib.length + 8 + n);
  b.set(ib); b[ib.length] = 1;
  for (let k = 0; k < 7; k++) b[ib.length + 1 + k] = Math.floor(n / 256 ** (6 - k)) & 255;
  parts.reduce((o, p) => (b.set(p, o), o + p.length), ib.length + 8);
  return b;
}

/** A copy of a Matroska/WebM file without the given tracks (their entries and blocks). Cues and SeekHead are dropped. */
export function mkvWithout(d: Uint8Array, drop: Set<number>): Uint8Array {
  const root = ebml(d, 0, d.length), raw = (e: El) => d.subarray(e.start, e.end), uintOf = (e?: El) => { let v = 0; if (e) for (let i = e.at; i < e.end; i++) v = v * 256 + d[i]; return v; };
  const trackOf = (e: El) => { const blk = e.id === ID.SimpleBlock ? e : e.kids?.find((x) => x.id === ID.Block); return blk ? vint(d, blk.at, false)[0] : -1; };
  const seg = root.find((e) => e.id === ID.Segment);
  if (!seg) throw new UserError("Not a Matroska/WebM file");
  const parts = seg.kids!.flatMap((e) => {
    if (e.id === ID.SeekHead || e.id === ID.Cues || e.id === ID.Void) return [];
    if (e.id === ID.Tracks) return [element(e.id, e.kids!.filter((t) => !(t.id === ID.TrackEntry && drop.has(uintOf(t.kids?.find((x) => x.id === 0xd7))))).map(raw))];
    if (e.id === ID.Cluster) return [element(e.id, e.kids!.filter((b) => !((b.id === ID.SimpleBlock || b.id === ID.BlockGroup) && drop.has(trackOf(b)))).map(raw))];
    return [raw(e)];
  });
  const head = root.filter((e) => e.id !== ID.Segment).map(raw), body = element(ID.Segment, parts), out = new Uint8Array(head.reduce((s, h) => s + h.length, 0) + body.length);
  [...head, body].reduce((o, p) => (out.set(p, o), o + p.length), 0);
  return out;
}

// ---------- building MP4 from elementary samples ----------

export type NewTrack = { handler: "vide" | "soun" | "sbtl"; timescale: number; entry: Uint8Array; samples: { data: Uint8Array; dur: number; sync?: boolean }[]; width?: number; height?: number; language?: string; name?: string };
const zeros = (n: number) => new Uint8Array(n);
const u16b = (v: number) => Uint8Array.of((v >> 8) & 255, v & 255);
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
const packLang = (l = "und") => u16b(l.split("").reduce((v, c) => (v << 5) | ((c.charCodeAt(0) - 0x60) & 31), 0));

/** Visual sample entry (e.g. avc1) with its codec configuration boxes. */
export const videoEntry = (type: string, w: number, h: number, ...ext: Uint8Array[]) =>
  box(type, zeros(6), u16b(1), zeros(16), u16b(w), u16b(h), u32b(0x480000), u32b(0x480000), zeros(4), u16b(1), zeros(32), u16b(0x18), u16b(0xffff), ...ext);
/** mp4a sample entry: objectType 0x40 (AAC, with its AudioSpecificConfig) or 0x6B (MP3). */
export function mp4aEntry(channels: number, rate: number, objectType: number, asc?: Uint8Array) {
  const desc = (tag: number, body: Uint8Array) => Uint8Array.of(tag, 0x80, 0x80, 0x80, body.length, ...body);
  const dcd = desc(4, Uint8Array.of(objectType, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...(asc ? desc(5, asc) : [])));
  const es = desc(3, Uint8Array.of(0, 0, 0, ...dcd, ...desc(6, Uint8Array.of(2))));
  return box("mp4a", zeros(6), u16b(1), zeros(8), u16b(channels), u16b(16), zeros(4), u32b(rate < 65536 ? rate * 65536 : 0), box("esds", zeros(4), es));
}
/** 3GPP timed text (tx3g / mov_text) sample entry. */
export const tx3gEntry = () => box("tx3g", zeros(6), u16b(1), zeros(4), Uint8Array.of(1, 0xff), zeros(4), zeros(8), Uint8Array.of(0, 0, 0, 0, 0, 1, 0, 0x12, 0xff, 0xff, 0xff, 0xff), box("ftab", u16b(1), u16b(1), Uint8Array.of(5), ascii("Serif")));
/** A tx3g sample: 16-bit length then UTF-8 text. */
export const tx3gSample = (text: string) => { const t = new TextEncoder().encode(text); return Uint8Array.of(t.length >> 8, t.length & 255, ...t); };

/** An MP4 from tracks of samples (with optional Nero chapters), interleaved and `moov` first. */
export function buildMp4(tracks: NewTrack[], o: { brand?: string; chapters?: { start: number; title: string }[] } = {}): Uint8Array {
  const ms = (t: NewTrack) => Math.round((t.samples.reduce((s, x) => s + x.dur, 0) / t.timescale) * 1000);
  const total = Math.max(0, ...tracks.map(ms)), data = tracks.flatMap((t) => t.samples.map((s) => s.data)), mdatLen = data.reduce((s, x) => s + x.length, 0);
  const moov = (base: number) => {
    let off = base;
    const traks = tracks.map((t, k) => {
      const n = t.samples.length, dur = t.samples.reduce((s, x) => s + x.dur, 0), sync = t.samples.some((x) => x.sync === false) ? t.samples.flatMap((x, i) => (x.sync === false ? [] : [i + 1])) : null;
      const stts = runs(t.samples.map((x) => x.dur)), chunk = off;
      off += t.samples.reduce((s, x) => s + x.data.length, 0);
      const head = t.handler === "vide" ? box("vmhd", u32b(1), zeros(8)) : t.handler === "soun" ? box("smhd", zeros(8)) : box("nmhd", zeros(4));
      const stbl = box("stbl", box("stsd", zeros(4), u32b(1), t.entry), words("stts", [0, stts.length / 2], stts), words("stsc", [0, 1, 1, n, 1]), words("stsz", [0, 0, n], t.samples.map((x) => x.data.length)), words("stco", [0, 1, chunk]), ...(sync ? [words("stss", [0, sync.length], sync)] : []));
      return box("trak",
        box("tkhd", u32b(7), zeros(8), u32b(k + 1), zeros(4), u32b(ms(t)), zeros(8), zeros(4), u16b(t.handler === "soun" ? 0x100 : 0), zeros(2), ...MATRIX.map(u32b), u32b((t.width ?? 0) * 65536), u32b((t.height ?? 0) * 65536)),
        box("mdia", box("mdhd", zeros(12), u32b(t.timescale), u32b(dur), packLang(t.language), zeros(2)), box("hdlr", zeros(8), ascii(t.handler), zeros(12), ascii(`${t.name ?? ""}\0`)),
          box("minf", head, box("dinf", box("dref", zeros(4), u32b(1), box("url ", u32b(1)))), stbl)));
    });
    const chpl = o.chapters?.length ? [box("udta", box("chpl", u32b(0x1000000), zeros(4), Uint8Array.of(o.chapters.length), ...o.chapters.flatMap((c) => { const t = new TextEncoder().encode(c.title).subarray(0, 255), v = Math.round(c.start * 1e7); return [u32b(Math.floor(v / 2 ** 32)), u32b(v >>> 0), Uint8Array.of(t.length), t]; })))] : [];
    return box("moov", box("mvhd", zeros(12), u32b(1000), u32b(total), u32b(0x10000), u16b(0x100), zeros(10), ...MATRIX.map(u32b), zeros(24), u32b(tracks.length + 1)), ...traks, ...chpl);
  };
  const brand = o.brand ?? "isom", ftyp = box("ftyp", ascii(brand), u32b(0x200), ...[...new Set([brand, "isom", "iso2", "mp41"])].map(ascii));
  const raw = box("_", ftyp, moov(ftyp.length + moov(0).length + 8), u32b(mdatLen + 8), ascii("mdat"), ...data).subarray(8);
  const movie = readMovie(raw);
  return writeMovie([{ d: raw, movie }], movie.tracks.map((t) => ({ track: t, samples: t.samples })), { brand }); // re-interleaved
}
