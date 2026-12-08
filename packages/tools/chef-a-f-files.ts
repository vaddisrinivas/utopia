import { inflateSync, unzlibSync } from "fflate";
import { file, hex, isBytes, str, tool, unb64, utf8, type Bytes, type Tool } from "./kit";

// Binary forensics: carve embedded files, read image pixels/LSBs, inspect ELF, decode Avro. All hand-written parsers.

const need: (ok: unknown, msg: string) => asserts ok = (ok, msg) => { if (!ok) throw new Error(msg); };
const u16 = (d: Uint8Array, o: number, be = false) => (be ? (d[o] << 8) | d[o + 1] : d[o] | (d[o + 1] << 8));
const u32 = (d: Uint8Array, o: number, be = false) => (be ? ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) : d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
const u64 = (d: Uint8Array, o: number) => u32(d, o) + u32(d, o + 4) * 2 ** 32;
const i32 = (d: Uint8Array, o: number) => u32(d, o) | 0;
const latin = (d: Uint8Array, o = 0, n = d.length - o) => { let s = ""; for (let i = o; i < o + n && i < d.length; i++) s += String.fromCharCode(d[i]); return s; };
const at = (d: Uint8Array, o: number, pat: ArrayLike<number>) => { for (let i = 0; i < pat.length; i++) if (d[o + i] !== pat[i]) return false; return true; };
const find = (d: Uint8Array, pat: ArrayLike<number>, from = 0, to = d.length) => {
  for (let i = d.indexOf(pat[0], from); i >= 0 && i + pat.length <= to; i = d.indexOf(pat[0], i + 1)) if (at(d, i, pat)) return i;
  return -1;
};
const bytesOf = (v: unknown, what = "file"): Uint8Array => { need(isBytes(v), `Choose a ${what} first`); return v.data; };
const fail = (msg: string): never => { throw new Error(msg); };
const fails = (f: () => unknown, re: RegExp) => { try { f(); return false; } catch (e) { return re.test((e as Error).message); } };
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (d: Uint8Array) => { let c = ~0; for (const b of d) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
/** Test helper: zeros of `len` with hex patches at offsets. */
const sparse = (len: number, patches: Record<number, string>) => { const d = new Uint8Array(len); for (const [o, h] of Object.entries(patches)) d.set(hexBytes(h), +o); return d; };
const hexBytes = (h: string) => Uint8Array.from(h.replace(/\s/g, "").match(/../g) ?? [], (x) => parseInt(x, 16));
const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let n = 0; for (const x of p) (o.set(x, n), (n += x.length)); return o; };

// ---------- Images: PNG + BMP → RGBA8 ----------

type Img = { w: number; h: number; px: Uint8Array };
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

function decodePng(d: Uint8Array): Img {
  need(at(d, 0, PNG_SIG), "Not a PNG");
  let p = 8, w = 0, h = 0, depth = 0, ct = 0, il = 0, plte: Uint8Array = new Uint8Array(), trns: Uint8Array | undefined;
  const idat: Uint8Array[] = [];
  while (p + 12 <= d.length) {
    const len = u32(d, p, true), type = latin(d, p + 4, 4), body = d.subarray(p + 8, p + 8 + len);
    need(p + 12 + len <= d.length, "PNG is truncated");
    if (type === "IHDR") [w, h, depth, ct, il] = [u32(body, 0, true), u32(body, 4, true), body[8], body[9], body[12]];
    else if (type === "PLTE") plte = body;
    else if (type === "tRNS") trns = body;
    else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[ct];
  need(w && h && idat.length, "PNG has no image data");
  need(ch && [1, 2, 4, 8, 16].includes(depth) && (depth >= 8 || ct === 0 || ct === 3) && !(ct === 3 && depth === 16), `Unsupported PNG (colour type ${ct}, ${depth}-bit)`);
  const raw = unzlibSync(cat(...idat)), px = new Uint8Array(w * h * 4), bpp = Math.max(1, (ch * depth) >> 3), max = (1 << depth) - 1;
  // raw sample n of a row (full depth), and that sample scaled to 8 bits
  const samp = (row: Uint8Array, n: number) => depth === 8 ? row[n] : depth === 16 ? (row[2 * n] << 8) | row[2 * n + 1] : (row[(n * depth) >> 3] >> (8 - depth - ((n * depth) & 7))) & max;
  const to8 = (v: number) => (depth === 16 ? v >> 8 : depth === 8 ? v : Math.round((v * 255) / max));
  let off = 0;
  for (const [x0, y0, dx, dy] of il ? ADAM7 : [[0, 0, 1, 1]]) {
    const pw = w > x0 ? Math.ceil((w - x0) / dx) : 0, ph = h > y0 ? Math.ceil((h - y0) / dy) : 0;
    if (!pw || !ph) continue;
    const stride = Math.ceil((pw * ch * depth) / 8);
    let prev: Uint8Array = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      need(off + 1 + stride <= raw.length, "PNG image data is short");
      const ft = raw[off], row = raw.slice(off + 1, off + 1 + stride);
      off += 1 + stride;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        need(ft <= 4, `Bad PNG filter ${ft}`);
        row[i] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][ft];
      }
      for (let x = 0; x < pw; x++) {
        const o = ((y0 + y * dy) * w + x0 + x * dx) * 4, n = x * ch;
        let r: number, g: number, bl: number, al = 255;
        if (ct === 3) { const k = samp(row, x); need(k * 3 < plte.length, "PNG palette index out of range"); [r, g, bl] = plte.subarray(k * 3, k * 3 + 3); al = trns?.[k] ?? 255; }
        else if (ct === 0 || ct === 4) { const v = samp(row, n); r = g = bl = to8(v); if (ct === 4) al = to8(samp(row, n + 1)); else if (trns && v === u16(trns, 0, true)) al = 0; }
        else {
          const [rv, gv, bv] = [samp(row, n), samp(row, n + 1), samp(row, n + 2)];
          [r, g, bl] = [to8(rv), to8(gv), to8(bv)];
          if (ct === 6) al = to8(samp(row, n + 3));
          else if (trns && rv === u16(trns, 0, true) && gv === u16(trns, 2, true) && bv === u16(trns, 4, true)) al = 0;
        }
        px.set([r, g, bl, al], o);
      }
      prev = row;
    }
  }
  return { w, h, px };
}

function decodeBmp(d: Uint8Array): Img {
  need(d[0] === 0x42 && d[1] === 0x4d, "Not a BMP");
  const off = u32(d, 10), dib = u32(d, 14), core = dib === 12;
  const w = core ? u16(d, 18) : i32(d, 18), hs = core ? u16(d, 20) : i32(d, 22), bpp = u16(d, core ? 24 : 28), comp = core ? 0 : u32(d, 30);
  const h = Math.abs(hs), stride = (((w * bpp + 31) >> 5) * 4), pal = 14 + dib, pe = core ? 3 : 4;
  need(w > 0 && h > 0 && [8, 24, 32].includes(bpp) && (comp === 0 || (comp === 3 && bpp === 32)), "Only uncompressed 8, 24 and 32-bit BMPs are supported");
  need(off + stride * h <= d.length, "BMP is truncated");
  const px = new Uint8Array(w * h * 4);
  let alpha = false;
  for (let y = 0; y < h; y++)
    for (let x = 0, row = off + (hs < 0 ? y : h - 1 - y) * stride; x < w; x++) {
      const q = bpp === 8 ? pal + d[row + x] * pe : row + (x * bpp) / 8, a = bpp === 32 ? d[q + 3] : 255;
      alpha ||= bpp === 32 && a > 0;
      px.set([d[q + 2], d[q + 1], d[q], a], (y * w + x) * 4);
    }
  if (bpp === 32 && !alpha) for (let i = 3; i < px.length; i += 4) px[i] = 255; // all-zero alpha = no alpha channel
  return { w, h, px };
}

const decodeImage = (d: Uint8Array) => (at(d, 0, PNG_SIG) ? decodePng(d) : d[0] === 0x42 && d[1] === 0x4d ? decodeBmp(d) : fail("Unsupported image: use a PNG or BMP"));
// ---------- ELF ----------

type Rec = Record<string, number | string>;
const ELF_TYPE: Record<number, string> = { 0: "NONE (No file type)", 1: "REL (Relocatable file)", 2: "EXEC (Executable file)", 3: "DYN (Shared object file)", 4: "CORE (Core file)" };
const ELF_MACHINE: Record<number, string> = { 0: "None", 2: "SPARC", 3: "x86", 8: "MIPS", 20: "PowerPC", 21: "PowerPC64", 22: "S390", 40: "ARM", 42: "SuperH", 43: "SPARC V9", 50: "IA-64", 62: "x86-64", 183: "AArch64", 243: "RISC-V", 247: "BPF", 258: "LoongArch" };
const ELF_OSABI: Record<number, string> = { 0: "UNIX - System V", 1: "HP-UX", 2: "NetBSD", 3: "Linux", 6: "Solaris", 9: "FreeBSD", 12: "OpenBSD", 64: "ARM EABI", 97: "ARM", 255: "Standalone" };
const PH_TYPE: Record<number, string> = { 0: "NULL", 1: "LOAD", 2: "DYNAMIC", 3: "INTERP", 4: "NOTE", 5: "SHLIB", 6: "PHDR", 7: "TLS", 0x6474e550: "GNU_EH_FRAME", 0x6474e551: "GNU_STACK", 0x6474e552: "GNU_RELRO", 0x6474e553: "GNU_PROPERTY" };
const SH_TYPE: Record<number, string> = { 0: "NULL", 1: "PROGBITS", 2: "SYMTAB", 3: "STRTAB", 4: "RELA", 5: "HASH", 6: "DYNAMIC", 7: "NOTE", 8: "NOBITS", 9: "REL", 10: "SHLIB", 11: "DYNSYM", 14: "INIT_ARRAY", 15: "FINI_ARRAY", 16: "PREINIT_ARRAY", 17: "GROUP", 18: "SYMTAB_SHNDX", 0x6fff4c03: "LLVM_ADDRSIG", 0x6ffffff6: "GNU_HASH", 0x6ffffffd: "VERDEF", 0x6ffffffe: "VERNEED", 0x6fffffff: "VERSYM" };
const SYM_TYPE = ["NOTYPE", "OBJECT", "FUNC", "SECTION", "FILE", "COMMON", "TLS"], SYM_BIND = ["LOCAL", "GLOBAL", "WEAK"];
const nm = (m: Record<number, string>, v: number) => m[v] ?? `0x${v.toString(16)}`;
const flagStr = (v: number, letters: [number, string][]) => letters.filter(([b]) => v & b).map(([, l]) => l).join("");

function parseElf(d: Uint8Array) {
  need(at(d, 0, [0x7f, 0x45, 0x4c, 0x46]), "Not an ELF file");
  need((d[4] === 1 || d[4] === 2) && (d[5] === 1 || d[5] === 2), "Bad ELF class or byte order");
  const is64 = d[4] === 2, be = d[5] === 2, W = is64 ? 8 : 4;
  // Reads a record laid out as [field, width, isAddress]; addresses become hex strings (exact even above 2^53).
  const rec = (o: number, layout: [string, number, 1?][]): Rec => {
    need(o + layout.reduce((n, f) => n + f[1], 0) <= d.length, "ELF is truncated");
    const r: Rec = {};
    for (const [k, w, addr] of layout) {
      const idx = Array.from({ length: w }, (_, i) => o + (be ? i : w - 1 - i));
      r[k] = addr ? `0x${idx.map((i) => d[i].toString(16).padStart(2, "0")).join("").replace(/^0+(?=.)/, "")}` : idx.reduce((n, i) => n * 256 + d[i], 0);
      o += w;
    }
    return r;
  };
  const hdr = rec(16, [["type", 2], ["machine", 2], ["version", 4], ["entry", W, 1], ["phoff", W], ["shoff", W], ["flags", 4, 1], ["ehsize", 2], ["phentsize", 2], ["phnum", 2], ["shentsize", 2], ["shnum", 2], ["shstrndx", 2]]);
  const n = (k: string) => hdr[k] as number;
  const PH: [string, number, 1?][] = is64 ? [["type", 4], ["flags", 4], ["offset", 8], ["vaddr", 8, 1], ["paddr", 8, 1], ["filesz", 8], ["memsz", 8], ["align", 8]] : [["type", 4], ["offset", 4], ["vaddr", 4, 1], ["paddr", 4, 1], ["filesz", 4], ["memsz", 4], ["flags", 4], ["align", 4]];
  const SH: [string, number, 1?][] = [["name", 4], ["type", 4], ["flags", W], ["addr", W, 1], ["offset", W], ["size", W], ["link", 4], ["info", 4], ["addralign", W], ["entsize", W]];
  const ph = Array.from({ length: n("phoff") ? n("phnum") : 0 }, (_, i) => rec(n("phoff") + i * n("phentsize"), PH));
  let shnum = n("shoff") ? n("shnum") : 0, strndx = n("shstrndx");
  const sec0 = n("shoff") ? rec(n("shoff"), SH) : undefined;
  if (sec0 && !shnum) shnum = sec0.size as number; // extended numbering: real counts live in section 0
  if (sec0 && strndx === 0xffff) strndx = sec0.link as number;
  const sh = Array.from({ length: shnum }, (_, i) => rec(n("shoff") + i * n("shentsize"), SH));
  const cstr = (s: Rec | undefined, o: number) => { if (!s || s.type === 8) return ""; const b = (s.offset as number) + o, e = d.indexOf(0, b); return b < d.length ? str(d.subarray(b, e < 0 ? d.length : e)) : ""; };
  const secs: Rec[] = sh.map((s) => ({ ...s, name: cstr(sh[strndx], s.name as number) }));
  const symbols: Rec[] = [];
  for (const s of secs.filter((s) => s.type === 2 || s.type === 11)) {
    const es = (s.entsize as number) || (is64 ? 24 : 16);
    for (let i = 0; i < Math.floor((s.size as number) / es); i++) {
      const y = rec((s.offset as number) + i * es, is64 ? [["name", 4], ["info", 1], ["other", 1], ["shndx", 2], ["value", 8, 1], ["size", 8]] : [["name", 4], ["value", 4, 1], ["size", 4], ["info", 1], ["other", 1], ["shndx", 2]]);
      const k = y.shndx as number, info = y.info as number;
      symbols.push({ table: s.name, name: cstr(sh[s.link as number], y.name as number), value: y.value, size: y.size, type: SYM_TYPE[info & 15] ?? String(info & 15), bind: SYM_BIND[info >> 4] ?? String(info >> 4), section: k === 0 ? "UND" : k === 0xfff1 ? "ABS" : k === 0xfff2 ? "COM" : secs[k]?.name ?? String(k) });
    }
  }
  const header = {
    class: is64 ? "ELF64" : "ELF32", data: be ? "big endian" : "little endian", osabi: nm(ELF_OSABI, d[7]), abiVersion: d[8],
    type: nm(ELF_TYPE, n("type")), machine: nm(ELF_MACHINE, n("machine")), version: n("version"), entry: hdr.entry, flags: hdr.flags,
    phoff: n("phoff"), phentsize: n("phentsize"), phnum: ph.length, shoff: n("shoff"), shentsize: n("shentsize"), shnum, shstrndx: strndx, ehsize: n("ehsize"),
  };
  const programHeaders: Rec[] = ph.map((p) => ({ ...p, type: nm(PH_TYPE, p.type as number), flags: flagStr(p.flags as number, [[4, "R"], [2, "W"], [1, "E"]]) }));
  const sections: Rec[] = secs.map((s) => ({ ...s, type: nm(SH_TYPE, s.type as number), flags: flagStr(s.flags as number, [[1, "W"], [2, "A"], [4, "X"], [0x10, "M"], [0x20, "S"], [0x40, "I"], [0x80, "L"], [0x100, "O"], [0x200, "G"], [0x400, "T"]]) }));
  // Bytes the file really spans (for carving): headers, segments and non-NOBITS sections.
  let size = n("ehsize");
  for (const p of ph) size = Math.max(size, (p.offset as number) + (p.filesz as number));
  for (const s of sh) if (s.type !== 8) size = Math.max(size, (s.offset as number) + (s.size as number));
  size = Math.max(size, n("phoff") + ph.length * n("phentsize"), n("shoff") + shnum * n("shentsize"));
  return { header, programHeaders, sections, symbols, size };
}

/** Columns padded to the widest cell. */
const table = (rows: (string | number)[][]) => {
  const w = rows[0].map((_, c) => Math.max(...rows.map((r) => String(r[c]).length)));
  return rows.map((r) => "  " + r.map((v, c) => String(v).padEnd(w[c])).join("  ").trimEnd()).join("\n");
};
const hx = (v: number | string) => (typeof v === "string" ? v : `0x${v.toString(16)}`);

function elfText(e: ReturnType<typeof parseElf>) {
  const h = e.header, out = [
    "ELF Header",
    table([["Class:", h.class], ["Data:", h.data], ["OS/ABI:", h.osabi], ["ABI version:", h.abiVersion], ["Type:", h.type], ["Machine:", h.machine], ["Version:", h.version], ["Entry point:", h.entry], ["Flags:", h.flags], ["Header size:", h.ehsize],
      ["Program headers:", `${h.phnum} at offset ${h.phoff} (${h.phentsize} bytes each)`], ["Section headers:", `${h.shnum} at offset ${h.shoff} (${h.shentsize} bytes each)`], ["Names section:", h.shstrndx]]),
  ];
  if (e.programHeaders.length) out.push("", "Program Headers", table([["Type", "Offset", "VirtAddr", "PhysAddr", "FileSiz", "MemSiz", "Flags", "Align"], ...e.programHeaders.map((p) => [p.type, hx(p.offset), p.vaddr, p.paddr, hx(p.filesz), hx(p.memsz), p.flags, hx(p.align)])]));
  if (e.sections.length) out.push("", "Section Headers", table([["[Nr]", "Name", "Type", "Address", "Offset", "Size", "Flags", "Link", "Info", "Align"], ...e.sections.map((s, i) => [`[${i}]`, s.name, s.type, s.addr, hx(s.offset), hx(s.size), s.flags, s.link, s.info, s.addralign])]));
  for (const t of [...new Set(e.symbols.map((s) => s.table))]) {
    const syms = e.symbols.filter((s) => s.table === t);
    out.push("", `Symbol Table ${t} (${syms.length} entries)`, table([["Value", "Size", "Type", "Bind", "Section", "Name"], ...syms.map((s) => [s.value, s.size, s.type, s.bind, s.section, s.name])]));
  }
  return out.join("\n");
}
// ---------- File carving ----------
// Each format: magic bytes and a length finder. The finder returns 0 when the header doesn't hold up (a false match,
// skipped silently) and throws when it looks real but is broken or cut short (a failed extraction).

type Cat = "images" | "documents" | "archives" | "applications" | "other";
type Sig = { ext: string; mime: string; cat: Cat; magic: number[]; len(d: Uint8Array, o: number): number };
const asc = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const inside = (d: Uint8Array, o: number, n: number, what: string) => { need(o + n <= d.length, `${what} is truncated`); return n; };

const SIGS: Sig[] = [
  { ext: "png", mime: "image/png", cat: "images", magic: PNG_SIG, len(d, o) {
    if (latin(d, o + 12, 4) !== "IHDR") return 0;
    for (let p = o + 8; ; ) {
      need(p + 12 <= d.length, "PNG is truncated");
      const t = latin(d, p + 4, 4);
      need(/^[A-Za-z]{4}$/.test(t), "PNG chunk is corrupt");
      p += 12 + u32(d, p, true);
      if (t === "IEND") return inside(d, o, p - o, "PNG");
    }
  } },
  { ext: "jpg", mime: "image/jpeg", cat: "images", magic: [0xff, 0xd8, 0xff], len(d, o) {
    for (let p = o + 2; p < d.length; ) {
      need(d[p] === 0xff, "JPEG marker is corrupt");
      while (d[p] === 0xff) p++; // fill bytes
      const m = d[p++];
      if (m === 0xd9) return p - o;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
      p += u16(d, p, true);
      // after start-of-scan, skip entropy-coded data up to the next real marker (not FF00 stuffing or a restart)
      if (m === 0xda) while (p + 1 < d.length && !(d[p] === 0xff && d[p + 1] !== 0 && (d[p + 1] < 0xd0 || d[p + 1] > 0xd7))) p++;
    }
    return fail("JPEG has no end marker");
  } },
  ...["GIF87a", "GIF89a"].map((m): Sig => ({ ext: "gif", mime: "image/gif", cat: "images", magic: asc(m), len(d, o) {
    let p = o + 13;
    if (d[o + 10] & 0x80) p += 3 << ((d[o + 10] & 7) + 1);
    const blocks = () => { for (let n; (n = d[p++]); ) p += n; };
    for (;;) {
      need(p < d.length, "GIF is truncated");
      const b = d[p++];
      if (b === 0x3b) return p - o;
      if (b === 0x21) (p++, blocks());
      else if (b === 0x2c) { const f = d[p + 8]; p += 9 + (f & 0x80 ? 3 << ((f & 7) + 1) : 0) + 1; blocks(); }
      else fail("GIF block is corrupt");
    }
  } })),
  { ext: "bmp", mime: "image/bmp", cat: "images", magic: asc("BM"), len(d, o) {
    const size = u32(d, o + 2), off = u32(d, o + 10), dib = u32(d, o + 14);
    if (u32(d, o + 6) || ![12, 40, 52, 56, 64, 108, 124].includes(dib) || off < 14 + dib || off > size) return 0;
    return inside(d, o, size, "BMP");
  } },
  { ext: "pdf", mime: "application/pdf", cat: "documents", magic: asc("%PDF-"), len(d, o) {
    const next = find(d, asc("%PDF-"), o + 5), lim = next < 0 ? d.length : next;
    let end = -1;
    for (let i = find(d, asc("%%EOF"), o, lim); i >= 0; i = find(d, asc("%%EOF"), i + 5, lim)) end = i + 5; // last one wins (incremental saves)
    need(end > 0, "PDF has no %%EOF");
    if (d[end] === 0x0d) end++;
    if (d[end] === 0x0a) end++;
    return end - o;
  } },
  { ext: "zip", mime: "application/zip", cat: "archives", magic: [0x50, 0x4b, 3, 4], len(d, o) {
    if (u16(d, o + 4) > 100) return 0;
    const e = find(d, [0x50, 0x4b, 5, 6], o);
    need(e >= 0, "ZIP has no end of central directory");
    return inside(d, o, e + 22 + u16(d, e + 20) - o, "ZIP");
  } },
  { ext: "gz", mime: "application/gzip", cat: "archives", magic: [0x1f, 0x8b, 8], len(d, o) {
    const f = d[o + 3];
    if (f & 0xe0) return 0;
    let p = o + 10;
    if (f & 4) p += 2 + u16(d, p);
    for (const bit of [8, 16]) if (f & bit) p = d.indexOf(0, p) + 1 || d.length;
    if (f & 2) p += 2;
    // inflate tells us the content, not where the stream ended: find the trailer (CRC32 + size) that matches it
    const out = inflateSync(d.subarray(p)), crc = crc32(out), size = out.length >>> 0;
    for (let q = p; q + 8 <= d.length; q++) if (u32(d, q) === crc && u32(d, q + 4) === size) return q + 8 - o;
    return fail("GZIP trailer not found");
  } },
  { ext: "7z", mime: "application/x-7z-compressed", cat: "archives", magic: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], len: (d, o) => inside(d, o, 32 + u64(d, o + 12) + u64(d, o + 20), "7z") },
  { ext: "rar", mime: "application/vnd.rar", cat: "archives", magic: [...asc("Rar!"), 0x1a, 7, 0], len(d, o) {
    for (let p = o + 7; ; ) {
      if (p === d.length) return p - o; // old archives may lack an end block
      need(p + 7 <= d.length, "RAR is truncated");
      const type = d[p + 2], flags = u16(d, p + 3), size = u16(d, p + 5);
      need(size >= 7, "RAR block is corrupt");
      p += size + (flags & 0x8000 ? u32(d, p + 7) : 0);
      if (type === 0x7b) return inside(d, o, p - o, "RAR");
    }
  } },
  { ext: "rar", mime: "application/vnd.rar", cat: "archives", magic: [...asc("Rar!"), 0x1a, 7, 1, 0], len(d, o) {
    let p = o + 8;
    const vint = () => { let v = 0, m = 1, b; do { need(p < d.length, "RAR is truncated"); b = d[p++]; v += (b & 0x7f) * m; m *= 128; } while (b & 0x80); return v; };
    for (;;) {
      p += 4; // header CRC
      const hsize = vint(), body = p, type = vint(), flags = vint();
      if (flags & 1) vint();
      const data = flags & 2 ? vint() : 0;
      p = body + hsize + data;
      need(p <= d.length, "RAR is truncated");
      if (type === 5) return p - o;
    }
  } },
  { ext: "elf", mime: "application/x-elf", cat: "applications", magic: [0x7f, 0x45, 0x4c, 0x46], len(d, o) {
    if (d[o + 4] < 1 || d[o + 4] > 2 || d[o + 5] < 1 || d[o + 5] > 2 || d[o + 6] !== 1) return 0;
    return inside(d, o, parseElf(d.subarray(o)).size, "ELF");
  } },
  { ext: "exe", mime: "application/vnd.microsoft.portable-executable", cat: "applications", magic: asc("MZ"), len(d, o) {
    const pe = o + u32(d, o + 0x3c);
    if (pe + 24 > d.length || !at(d, pe, [0x50, 0x45, 0, 0])) return 0;
    const nsec = u16(d, pe + 6), opt = pe + 24, sec = opt + u16(d, pe + 20), pe32 = u16(d, opt) === 0x10b;
    let end = Math.max(u32(d, opt + 60), sec + nsec * 40 - o); // SizeOfHeaders, section table
    for (let i = 0; i < nsec; i++) end = Math.max(end, u32(d, sec + i * 40 + 20) + u32(d, sec + i * 40 + 16));
    if (u32(d, opt + (pe32 ? 92 : 108)) > 4) { const cert = opt + (pe32 ? 96 : 112) + 32; end = Math.max(end, u32(d, cert) + u32(d, cert + 4)); } // signature appended after sections
    return inside(d, o, end, "PE");
  } },
  { ext: "sqlite", mime: "application/vnd.sqlite3", cat: "other", magic: asc("SQLite format 3\0"), len(d, o) {
    const ps = u16(d, o + 16, true) === 1 ? 65536 : u16(d, o + 16, true), pages = u32(d, o + 28, true);
    if (ps < 512 || ps & (ps - 1)) return 0;
    need(pages && u32(d, o + 92, true) === u32(d, o + 24, true), "SQLite page count is not recorded");
    return inside(d, o, ps * pages, "SQLite");
  } },
];

function carve(d: Uint8Array, cats: Set<Cat>, ignoreFailed: boolean): Bytes[] {
  const byFirst = new Map<number, Sig[]>();
  for (const s of SIGS) if (cats.has(s.cat)) byFirst.set(s.magic[0], [...(byFirst.get(s.magic[0]) ?? []), s]);
  const out: Bytes[] = [];
  for (let p = 0; p < d.length; p++) {
    for (const s of byFirst.get(d[p]) ?? []) {
      if (!at(d, p, s.magic)) continue;
      const nm = `extracted_at_0x${p.toString(16)}`;
      let n = 0;
      try { n = s.len(d, p); } catch { if (!ignoreFailed) out.push(file(`${nm}_failed.${s.ext}`, d.slice(p), s.mime)); continue; }
      if (n <= 0) continue;
      out.push(file(`${nm}.${s.ext}`, d.slice(p, p + n), s.mime));
      p += n - 1; // carry on after this file (its insides aren't re-reported)
      break;
    }
  }
  return out;
}
// ---------- Avro object container ----------

class AvroR {
  p = 0;
  constructor(public d: Uint8Array) {}
  raw(n: number) { need(n >= 0 && this.p + n <= this.d.length, "Avro data ended early"); return this.d.subarray(this.p, (this.p += n)); }
  long() { // zigzag varint; exact up to 2^53
    let n = 0, m = 1, b: number;
    do { b = this.raw(1)[0]; n += (b & 0x7f) * m; m *= 128; } while (b & 0x80);
    return n % 2 ? -(n + 1) / 2 : n / 2;
  }
  bytes() { return this.raw(this.long()); }
  num(n: 4 | 8) { const b = this.raw(n), v = new DataView(b.buffer, b.byteOffset, n); return n === 4 ? v.getFloat32(0, true) : v.getFloat64(0, true); }
  /** Array/map blocks: count (negative = followed by a byte size), 0 ends. */
  blocks(each: () => void) { for (let n; (n = this.long()); ) { if (n < 0) (n = -n), this.long(); while (n--) each(); } }
}
type Dec = (r: AvroR) => unknown;
type Schema = string | Schema[] | { type: Schema; name?: string; namespace?: string; fields?: { name: string; type: Schema }[]; symbols?: string[]; items?: Schema; values?: Schema; size?: number };

function compile(s: Schema, names: Map<string, Dec>, ns = ""): Dec {
  if (Array.isArray(s)) { const bs = s.map((x) => compile(x, names, ns)); return (r) => { const i = r.long(); need(bs[i], `Avro union branch ${i} doesn't exist`); return bs[i](r); }; }
  if (typeof s === "string") {
    const prim: Record<string, Dec> = { null: () => null, boolean: (r) => r.raw(1)[0] !== 0, int: (r) => r.long(), long: (r) => r.long(), float: (r) => r.num(4), double: (r) => r.num(8), bytes: (r) => latin(r.bytes()), string: (r) => str(r.bytes()) };
    return prim[s] ?? names.get(s.includes(".") || !ns ? s : `${ns}.${s}`) ?? names.get(s) ?? fail(`Unknown Avro type "${s}"`);
  }
  const t = s.type;
  if (t === "record" || t === "error" || t === "enum" || t === "fixed") {
    const n = s.name ?? "", full = n.includes(".") ? n : s.namespace ?? ns ? `${s.namespace ?? ns}.${n}` : n, inner = full.slice(0, Math.max(0, full.lastIndexOf(".")));
    let dec: Dec;
    if (t === "enum") dec = (r) => { const i = r.long(); return s.symbols?.[i] ?? fail(`Avro enum index ${i} out of range`); };
    else if (t === "fixed") dec = (r) => latin(r.raw(s.size ?? 0));
    else {
      const fields: [string, Dec][] = [];
      dec = (r) => Object.fromEntries(fields.map(([k, f]) => [k, f(r)]));
      names.set(full, dec).set(n, dec); // before the fields, so a record can contain itself
      for (const f of s.fields ?? []) fields.push([f.name, compile(f.type, names, inner)]);
    }
    names.set(full, dec).set(n, dec);
    return dec;
  }
  if (t === "array") { const it = compile(s.items ?? "null", names, ns); return (r) => { const a: unknown[] = []; r.blocks(() => a.push(it(r))); return a; }; }
  if (t === "map") { const v = compile(s.values ?? "null", names, ns); return (r) => { const o: Record<string, unknown> = {}; r.blocks(() => { const k = str(r.bytes()); o[k] = v(r); }); return o; }; }
  return compile(t, names, ns); // {"type": "long", "logicalType": ...} etc: decoded as the underlying type
}

function readAvro(d: Uint8Array): unknown[] {
  need(at(d, 0, [0x4f, 0x62, 0x6a, 1]), "Not an Avro container file (no Obj\\x01 header)");
  const r = new AvroR(d), meta: Record<string, Uint8Array> = {};
  r.p = 4;
  r.blocks(() => { const k = str(r.bytes()); meta[k] = r.bytes(); });
  need(meta["avro.schema"], "Avro file has no schema");
  const dec = compile(JSON.parse(str(meta["avro.schema"])), new Map()), codec = meta["avro.codec"] ? str(meta["avro.codec"]) : "null";
  need(codec === "null" || codec === "deflate", `Avro codec "${codec}" isn't supported (null and deflate are)`);
  const sync = r.raw(16).slice(), out: unknown[] = [];
  while (r.p < d.length) {
    const count = r.long(), raw = r.bytes(), br = new AvroR(codec === "deflate" ? inflateSync(raw) : raw);
    for (let i = 0; i < count; i++) out.push(dec(br));
    need(at(r.raw(16), 0, sync), "Avro sync marker mismatch (corrupt block)");
  }
  return out;
}
// ---------- Test fixtures (built with Python zlib/struct/zipfile/gzip/sqlite3, clang --target=x86_64-linux-gnu) ----------

const P = (b: string, name = "t.png") => file(name, unb64(b), "image/png");
const X = {
  rgba: "iVBORw0KGgoAAAANSUhEUgAAAAMAAAAFCAYAAACAcVaiAAAAN0lEQVR4nGNgYP/f4CZ9fV6P/vo9jHKJXxrdRG7IgTCTXNRXRhhmttmR5WS0/bkACLOARUUgGAAcFxeJCPuqjwAAAABJRU5ErkJggg==", pal: "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACAgMAAADgGo6JAAAADFBMVEUKFB7IZDIA/wAJCQn9f51hAAAAAnRSTlMAgJsrThgAAAAMSURBVHicY5RgOgMAASAA6GISvREAAAAASUVORK5CYII=", g16: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABEAAAAACB2fwVAAAAAnRSTlOrzd61FhcAAAANSURBVHicYxAyWX0WAAMMAb9uucZdAAAAAElFTkSuQmCC", ga: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAQAAABeK7cBAAAADUlEQVR4nGM0shERAQABwgCYa85fuQAAAABJRU5ErkJggg==", g1: "iVBORw0KGgoAAAANSUhEUgAAAAMAAAABAQAAAAAzmykZAAAACklEQVR4nGNYAAAAogCh3I2xzAAAAABJRU5ErkJggg==", adam7: "iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAIAAAF1CoEkAAAASklEQVR4nCWKoRGAQBAD9+EN9hzz9i0mghooJAWhqOnK4hgma7JJB1rCSpK+F1d3Xh1XZtFUovbdIR0LDnyCkDYrHo3U/O4QMH5ekN4NhlIMknAAAAAASUVORK5CYII=", lsb: "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAMUlEQVR4nGNkYOVSUVNRU1ZTVVdh5BIUUVdWB/FVVBnFpBXBMqogGUV1bSALJK6iDgCWYAY7B+A8rgAAAABJRU5ErkJggg==", bmp24: "Qk1GAAAAAAAAADYAAAAoAAAAAgAAAAIAAAABABgAAAAAABAAAAATCwAAEwsAAAAAAAAAAAAACQgH/Pv6AAADAgEGBQQAAA==", bmp32: "Qk0+AAAAAAAAADYAAAAoAAAAAQAAAP7///8BACAAAAAAAAgAAAATCwAAEwsAAAAAAAAAAAAAAwIBKAcICcg=",
  zip: "UEsDBBQAAAAAAAAAIVBqOeDQBQAAAAUAAAAFAAAAYS50eHRhbHBoYVBLAwQUAAAAAAAAACFQi4QTmQQAAAAEAAAABQAAAGIucG5nUE5HP1BLAQIUAxQAAAAAAAAAIVBqOeDQBQAAAAUAAAAFAAAAAAAAAAAAAACAAQAAAABhLnR4dFBLAQIUAxQAAAAAAAAAIVCLhBOZBAAAAAQAAAAFAAAAAAAAAAAAAACAASgAAABiLnBuZ1BLBQYAAAAAAgACAGYAAABPAAAAAgBoaQ==", gz: "H4sICAAAAAAC/2EudHh0AMtIzcnJV8hAItOrMgu4MkgSBgCn+DeTRQAAAA==", sqlite: "U1FMaXRlIGZvcm1hdCAzAAIAAQEAQCAgAAAAAgAAAAIAAAAAAAAAAAAAAAEAAAAEAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAC6KFA0AAAABAd8AAd8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAfAQYXDw8BL3RhYmxldHQCQ1JFQVRFIFRBQkxFIHQoYSkNAAAAAQH7AAH7AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAQIPeA==", elf: "f0VMRgIBAQAAAAAAAAAAAAEAPgABAAAAAAAAAAAAAAAAAAAAAAAAABABAAAAAAAAAAAAAEAAAAAAAEAACAABAIn4AwUAAAAAwwAAAAUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAuAAAABADx/wAAAAAAAAAAAAAAAAAAAAAsAAAAEgACAAAAAAAAAAAACQAAAAAAAAABAAAAEQAEAAAAAAAAAAAABAAAAAAAAAAEAAAAAAAAAAIAAAADAAAA/P////////8AeAAucmVsYS50ZXh0AC5ub3RlLkdOVS1zdGFjawAubGx2bV9hZGRyc2lnAGYAdC5jAC5zdHJ0YWIALnN5bXRhYgAuZGF0YQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMgAAAAMAAAAAAAAAAAAAAAAAAAAAAAAAyAAAAAAAAABIAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAgAAAABAAAABgAAAAAAAAAAAAAAAAAAAEAAAAAAAAAACQAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAADAAAABAAAAEAAAAAAAAAAAAAAAAAAAACwAAAAAAAAABgAAAAAAAAABwAAAAIAAAAIAAAAAAAAABgAAAAAAAAAQgAAAAEAAAADAAAAAAAAAAAAAAAAAAAATAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAA4AAAABAAAAAAAAAAAAAAAAAAAAAAAAAFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAeAAAAA0z/bwAAAIAAAAAAAAAAAAAAAADIAAAAAAAAAAAAAAAAAAAABwAAAAAAAAABAAAAAAAAAAAAAAAAAAAAOgAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAUAAAAAAAAABgAAAAAAAAAAEAAAACAAAACAAAAAAAAAAYAAAAAAAAAA==", avro: "T2JqAQQWYXZyby5zY2hlbWGyC3sidHlwZSI6ICJyZWNvcmQiLCAibmFtZSI6ICJVc2VyIiwgIm5hbWVzcGFjZSI6ICJleCIsICJmaWVsZHMiOiBbeyJuYW1lIjogIm5hbWUiLCAidHlwZSI6ICJzdHJpbmcifSwgeyJuYW1lIjogImFnZSIsICJ0eXBlIjogImludCJ9LCB7Im5hbWUiOiAic2NvcmUiLCAidHlwZSI6ICJkb3VibGUifSwgeyJuYW1lIjogInJhdGlvIiwgInR5cGUiOiAiZmxvYXQifSwgeyJuYW1lIjogInRhZ3MiLCAidHlwZSI6IHsidHlwZSI6ICJhcnJheSIsICJpdGVtcyI6ICJzdHJpbmcifX0sIHsibmFtZSI6ICJhdHRycyIsICJ0eXBlIjogeyJ0eXBlIjogIm1hcCIsICJ2YWx1ZXMiOiAibG9uZyJ9fSwgeyJuYW1lIjogImtpbmQiLCAidHlwZSI6IHsidHlwZSI6ICJlbnVtIiwgIm5hbWUiOiAiS2luZCIsICJzeW1ib2xzIjogWyJBIiwgIkIiLCAiQyJdfX0sIHsibmFtZSI6ICJuaWNrIiwgInR5cGUiOiBbIm51bGwiLCAic3RyaW5nIl19LCB7Im5hbWUiOiAiaWQiLCAidHlwZSI6IHsidHlwZSI6ICJmaXhlZCIsICJuYW1lIjogIklkIiwgInNpemUiOiAyfX0sIHsibmFtZSI6ICJyYXciLCAidHlwZSI6ICJieXRlcyJ9LCB7Im5hbWUiOiAib2siLCAidHlwZSI6ICJib29sZWFuIn0sIHsibmFtZSI6ICJuZXh0IiwgInR5cGUiOiBbIm51bGwiLCAiZXguVXNlciJdfSwgeyJuYW1lIjogIndoZW4iLCAidHlwZSI6IHsidHlwZSI6ICJsb25nIiwgImxvZ2ljYWxUeXBlIjogInRpbWVzdGFtcC1taWxsaXMifX1dfRRhdnJvLmNvZGVjDmRlZmxhdGUAAAECAwQFBgcICQoLDA0ODwKgAWNzzMuzYQADJgcGhoZ9LEwVLIdXMjBLMWUzsiVlpk+bfGP+O3cGJiauxLy8zFRHJxbGBkYmtuzMFFaItgf2DAwHgJiFgeE/iN+wYPW/n0kAAAECAwQFBgcICQoLDA0ODwI6Y3PKT6pnYGBQiF/AdIiBwcGBiakSyGWoqgISjAAAAQIDBAUGBwgJCgsMDQ4P", avroLong: "T2JqAQIWYXZyby5zY2hlbWEMImxvbmciAAABAgMEBQYHCAkKCwwNDg8KFAABfn+AgICAgEAAAQIDBAUGBwgJCgsMDQ4P",
};
const JPEG = hexBytes("ffd8 ffe0 0010 4a46494600 0101 00 0001 0001 0000 ffe1 0008 ffd9ffd80000 ffdb 0004 0000 ffda 0008 010100003f00 12ff0034ffd056 ffd9");
const GIF = hexBytes("47494638396101000100800000000000ffffff21f90401000000002c00000000010001000002024401003b");
const PDF = utf8("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n2 0 obj<<>>endobj\n%%EOF\n");
const PE = sparse(0x400, { 0: "4d5a", 0x3c: "40", 0x40: "50450000 4c01 0100 000000000000000000000000 e000 0201", 0x58: "0b01", 0x94: "00020000", 0xb4: "10", 0x138: "2e74657874000000 00020000 00100000 00020000 00020000" });
const SEVENZ = sparse(38, { 0: "377abcaf271c0004", 12: "02", 20: "04" });
const RAR5 = hexBytes("526172211a070100 00000000 03 010000 00000000 06 020204000000 deadbeef 00000000 03 050000");
const ELF32BE = sparse(84, { 0: "7f454c46010201", 16: "0002 0008 00000001 00400100 00000034 00000000 70001007 0034 0020 0001 0028 0000 0000", 52: "00000001 00000000 00400000 00400000 00000054 00000080 00000005 00010000" });
const blob = (parts: [string, Uint8Array][], gap = utf8("--gap MZ BM \xff--")) => {
  const chunks: Uint8Array[] = [utf8("junk MZ BM "), Uint8Array.of(0xff, 0xd8, 0xff, 0)], want: Bytes[] = [];
  let n = 15;
  for (const [ext, d] of parts) { want.push(file(`extracted_at_0x${n.toString(16)}.${ext}`, d)); chunks.push(d, gap); n += d.length + gap.length; }
  return { data: file("blob.bin", cat(...chunks)), want };
};
const sameFiles = (got: unknown, want: Bytes[]) => Array.isArray(got) && got.length === want.length && got.every((g: Bytes, i) => g.name === want[i].name && hex(g.data) === hex(want[i].data));
const ALL = blob([["png", unb64(X.rgba)], ["jpg", JPEG], ["gif", GIF], ["bmp", unb64(X.bmp24)], ["pdf", PDF], ["zip", unb64(X.zip)], ["gz", unb64(X.gz)], ["7z", SEVENZ], ["rar", RAR5], ["elf", unb64(X.elf)], ["exe", PE], ["sqlite", unb64(X.sqlite)]]);
const NOT_IMG = file("t.txt", "plain text");

// ---------- Tools ----------

const CATS: [Cat, string][] = [["images", "Images (PNG, JPEG, GIF, BMP)"], ["documents", "Documents (PDF)"], ["archives", "Archives (ZIP, GZIP, 7z, RAR)"], ["applications", "Programs (ELF, Windows EXE/DLL)"], ["other", "Databases (SQLite)"]];
const DELIM: Record<string, string> = { Space: " ", Comma: ",", "Semi-colon": ";", Colon: ":", "Line feed": "\n", CRLF: "\r\n" };
const imageIn = { name: "image", kind: "file" as const, accept: "image/png,image/bmp" };

export const tools: Tool[] = [
  tool({
    id: "extract-files", name: "Extract Files", summary: "Find files hidden inside another file (by their signatures) and pull each one out whole.", group: "files",
    in: [{ name: "file", kind: "file" }, ...CATS.map(([name, label]) => ({ name, label, kind: "bool" as const, value: true })), { name: "ignoreFailed", label: "Ignore failed extractions", kind: "bool", value: true, hint: "Off: broken/truncated finds are kept as *_failed.* (signature to end of input)" }],
    run: (i) => {
      const d = bytesOf(i.file), out = carve(d, new Set(CATS.filter(([c]) => i[c] !== false).map(([c]) => c)), i.ignoreFailed !== false);
      return out.length ? out : "No embedded files found.";
    },
    tests: [
      [{ file: ALL.data }, (o) => sameFiles(o, ALL.want)],
      // only images; a PNG cut short is kept as a failed partial when failures aren't ignored
      [{ file: file("b.bin", cat(GIF, utf8("x"), unb64(X.zip), unb64(X.rgba).slice(0, 40))), archives: false, ignoreFailed: false },
        (o) => sameFiles(o, [file("extracted_at_0x0.gif", GIF), file(`extracted_at_0x${(GIF.length + 1 + unb64(X.zip).length).toString(16)}_failed.png`, unb64(X.rgba).slice(0, 40))])],
      [{ file: file("b.bin", cat(utf8("MZ BM nothing here"), unb64(X.rgba).slice(0, 40))) }, "No embedded files found."],
    ],
  }),
  tool({
    id: "extract-lsb", name: "Extract LSB", summary: "Read the hidden bits (least significant bit or another bit) out of an image's colour values.", group: "image",
    in: [imageIn, { name: "colours", label: "Colour planes (in order)", value: "R G B", hint: "Any of R G B A, e.g. B G R" }, { name: "order", label: "Pixel order", kind: "choice", options: ["Row", "Column"], value: "Row" },
      { name: "bit", kind: "number", value: 0, hint: "0 = least significant" }, { name: "output", kind: "choice", options: ["Text", "Hex", "File"], value: "Text", hint: "Text stops at the first zero byte" }],
    run: (i) => {
      const { w, h, px } = decodeImage(bytesOf(i.image, "image")), bit = Number(i.bit ?? 0);
      const planes = (String(i.colours ?? "R G B").toUpperCase().match(/[RGBA]/g) ?? []).map((c) => "RGBA".indexOf(c));
      need(planes.length, "Give colour planes, e.g. R G B");
      need(Number.isInteger(bit) && bit >= 0 && bit <= 7, "Bit must be 0–7");
      const out = new Uint8Array(Math.floor((w * h * planes.length) / 8));
      let n = 0, acc = 0, k = 0;
      const visit = (x: number, y: number) => { for (const c of planes) { acc = (acc << 1) | ((px[(y * w + x) * 4 + c] >> bit) & 1); if (++k === 8) (out[n++] = acc), (acc = k = 0); } };
      if (i.order === "Column") for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) visit(x, y);
      else for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) visit(x, y);
      if (i.output === "Hex") return hex(out);
      if (i.output === "File") return file("lsb.bin", out);
      const z = out.indexOf(0);
      return str(z < 0 ? out : out.subarray(0, z));
    },
    tests: [
      [{ image: P(X.lsb), colours: "R G B", order: "Row", bit: 0, output: "Text" }, "Hello!"],
      [{ image: P(X.lsb), colours: "B G R", order: "Column", bit: 0, output: "Hex" }, "4b757114165c"],
      [{ image: P(X.lsb), bit: 1, output: "Hex" }, (o) => o === "2f485ed0b7a1" && fails(() => decodeImage(NOT_IMG.data), /Unsupported image/)],
    ],
  }),
  tool({
    id: "extract-rgba", name: "Extract RGBA", summary: "List every pixel's red, green, blue (and alpha) values as text.", group: "image",
    in: [imageIn, { name: "delimiter", kind: "choice", options: Object.keys(DELIM), value: "Comma" }, { name: "alpha", label: "Include alpha", kind: "bool", value: true }],
    run: (i) => {
      const { px } = decodeImage(bytesOf(i.image, "image")), keep = i.alpha !== false, out: number[] = [];
      for (let p = 0; p < px.length; p++) if (keep || p % 4 !== 3) out.push(px[p]);
      return out.join(DELIM[i.delimiter] ?? ",");
    },
    tests: [
      [{ image: P(X.rgba), delimiter: "Comma", alpha: true }, "0,7,255,128,70,27,215,158,140,47,175,188,30,97,244,129,100,117,204,159,170,137,164,189,60,187,233,130,130,207,193,160,200,227,153,190,90,21,222,131,160,41,182,161,230,61,142,191,120,111,211,132,190,131,171,162,4,151,131,192"],
      [{ image: P(X.rgba), delimiter: "Space", alpha: false }, "0 7 255 70 27 215 140 47 175 30 97 244 100 117 204 170 137 164 60 187 233 130 207 193 200 227 153 90 21 222 160 41 182 230 61 142 120 111 211 190 131 171 4 151 131"],
      [{ image: P(X.pal), delimiter: "Semi-colon" }, "10;20;30;0;200;100;50;128;0;255;0;255;9;9;9;255;0;255;0;255;200;100;50;128"],
      [{ image: P(X.g16) }, "18,18,18,255,171,171,171,0"],
      [{ image: P(X.ga) }, "50,50,50,60,70,70,70,80"],
      [{ image: P(X.g1) }, "255,255,255,255,0,0,0,255,255,255,255,255"],
      [{ image: P(X.adam7), alpha: false }, "0,0,0,50,0,0,100,0,0,150,0,0,200,0,0,0,50,0,50,50,9,100,50,18,150,50,27,200,50,36,0,100,0,50,100,18,100,100,36,150,100,54,200,100,72,0,150,0,50,150,27,100,150,54,150,150,81,200,150,108,0,200,0,50,200,36,100,200,72,150,200,108,200,200,144"],
      [{ image: file("t.bmp", unb64(X.bmp24)), delimiter: "Space" }, "1 2 3 255 4 5 6 255 7 8 9 255 250 251 252 255"],
      [{ image: file("t.bmp", unb64(X.bmp32)) }, (o) => o === "1,2,3,40,9,8,7,200" && fails(() => decodePng(unb64(X.rgba).slice(0, 60)), /truncated|short|no image/)],
    ],
  }),
  tool({
    id: "elfinfo", name: "ELF Info", summary: "Show what's inside a Linux/Unix ELF binary: header, segments, sections and symbols.", group: "dev",
    in: [{ name: "file", kind: "file" }, { name: "format", kind: "choice", options: ["Text", "JSON"], value: "Text" }],
    run: (i) => {
      const e = parseElf(bytesOf(i.file));
      return i.format === "JSON" ? { header: e.header, programHeaders: e.programHeaders, sections: e.sections, symbols: e.symbols } : elfText(e);
    },
    tests: [
      [{ file: file("mips.elf", ELF32BE), format: "Text" }, "ELF Header\n  Class:            ELF32\n  Data:             big endian\n  OS/ABI:           UNIX - System V\n  ABI version:      0\n  Type:             EXEC (Executable file)\n  Machine:          MIPS\n  Version:          1\n  Entry point:      0x400100\n  Flags:            0x70001007\n  Header size:      52\n  Program headers:  1 at offset 52 (32 bytes each)\n  Section headers:  0 at offset 0 (40 bytes each)\n  Names section:    0\n\nProgram Headers\n  Type  Offset  VirtAddr  PhysAddr  FileSiz  MemSiz  Flags  Align\n  LOAD  0x0     0x400000  0x400000  0x54     0x80    RE     0x10000"],
      [{ file: file("t.o", unb64(X.elf)), format: "JSON" }, (o) => {
        const e = o as ReturnType<typeof parseElf>, f = e.symbols.find((s) => s.name === "f");
        return e.header.class === "ELF64" && e.header.machine === "x86-64" && e.header.type.startsWith("REL") && e.programHeaders.length === 0 &&
          JSON.stringify(e.sections.map((s) => [s.name, s.size])) === JSON.stringify([["", 0], [".strtab", 0x48], [".text", 9], [".rela.text", 0x18], [".data", 4], [".note.GNU-stack", 0], [".llvm_addrsig", 0], [".symtab", 0x60]]) &&
          e.sections[2].flags === "AX" && JSON.stringify(f) === JSON.stringify({ table: ".symtab", name: "f", value: "0x0", size: 9, type: "FUNC", bind: "GLOBAL", section: ".text" }) &&
          e.symbols.filter((s) => s.name).map((s) => s.name).join() === "t.c,f,x" && fails(() => parseElf(PE), /Not an ELF/);
      }],
    ],
  }),
  tool({
    id: "avro-to-json", name: "Avro to JSON", summary: "Decode an Avro data file (with its embedded schema) into JSON records.", group: "data",
    in: [{ name: "file", kind: "file" }, { name: "forceValid", label: "Force valid JSON", kind: "bool", value: true, hint: "Off: one record per line" }],
    run: (i) => { const recs = readAvro(bytesOf(i.file)); return i.forceValid === false ? recs.map((r) => JSON.stringify(r)).join("\n") : JSON.stringify(recs, null, 2); },
    tests: [
      [{ file: file("users.avro", unb64(X.avro)), forceValid: true }, (o) => typeof o === "string" && JSON.stringify(JSON.parse(o)) === JSON.stringify([
        { name: "Ann", age: 30, score: 2.25, ratio: -0.25, tags: ["x", "é"], attrs: { k: -1, big: 1234567890123 }, kind: "B", nick: "annie", id: "AB", raw: "\u0001\u0080", ok: true,
          next: { name: "kid", age: -3, score: 0.5, ratio: 1.5, tags: [], attrs: {}, kind: "C", nick: null, id: "\u0000ÿ", raw: "", ok: false, next: null, when: 0 }, when: 1700000000000 },
        { name: "Bob", age: -64, score: -1e10, ratio: 3, tags: ["y"], attrs: {}, kind: "A", nick: null, id: "zz", raw: "", ok: false, next: null, when: -1 },
      ])],
      [{ file: file("longs.avro", unb64(X.avroLong)), forceValid: false }, "0\n-1\n63\n-64\n1099511627776"],
      [{ file: file("longs.avro", unb64(X.avroLong)) }, (o) => o === "[\n  0,\n  -1,\n  63,\n  -64,\n  1099511627776\n]" && fails(() => readAvro(utf8("{}")), /Not an Avro/) && fails(() => readAvro(unb64(X.avroLong).slice(0, -3)), /ended early/)],
    ],
  }),
];
