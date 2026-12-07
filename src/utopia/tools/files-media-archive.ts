// Archive containers: zip, tar (ustar/GNU/pax), ar/deb, cpio, ISO 9660 (with Joliet), cab (MSZIP), and single-file
// compressors (gzip, bzip2, xz, lzma, zstd, lz4, brotli). Readers give entries with lazy data; zip and tar have writers.
import { deflateSync, gunzipSync, inflateSync } from "fflate";
import { unbrotli } from "./files-media-brotli";
import { bunzip2 } from "./files-media-bzip2";
import { Buf, crc32 } from "./files-media-codec";
import { lzmaRaw, unlz4, unlzma, unxz } from "./files-media-lz";
import { unzstd } from "./files-media-zstd";
import { stem, str, utf8 } from "./kit";

export type Entry = { path: string; size: number; dir?: boolean; mtime?: Date; mode?: number; link?: string; packed?: number; method?: string; crc?: number; read: () => Uint8Array };
export type Kind = "zip" | "tar" | "gz" | "bz2" | "xz" | "zst" | "lz4" | "lzma" | "br" | "ar" | "cpio" | "iso" | "cab" | "7z" | "rar";
export const COMPRESSORS = ["gz", "bz2", "xz", "zst", "lz4", "lzma", "br"] as const;

const u16 = (d: Uint8Array, i: number) => d[i] | (d[i + 1] << 8);
const u32 = (d: Uint8Array, i: number) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const u64 = (d: Uint8Array, i: number) => u32(d, i) + u32(d, i + 4) * 2 ** 32;
const at = (d: Uint8Array, i: number, s: string) => [...s].every((c, k) => d[i + k] === c.charCodeAt(0));
const cstr = (d: Uint8Array, i: number, n: number) => { let e = i; while (e < i + n && d[e]) e++; return str(d.subarray(i, e)); };

/** Which container or compressor this is, from its bytes (brotli has no signature, so it needs the .br name). */
export function kind(d: Uint8Array, name = ""): Kind | null {
  if (at(d, 0, "PK\x03\x04") || at(d, 0, "PK\x05\x06")) return "zip";
  if (d[0] === 0x1f && d[1] === 0x8b) return "gz";
  if (at(d, 0, "BZh") && d[3] >= 0x31 && d[3] <= 0x39) return "bz2";
  if (at(d, 0, "\xfd7zXZ\x00")) return "xz";
  if (u32(d, 0) === 0xfd2fb528) return "zst";
  if (u32(d, 0) === 0x184d2204 || u32(d, 0) === 0x184c2102) return "lz4";
  if (at(d, 0, "7z\xbc\xaf\x27\x1c")) return "7z";
  if (at(d, 0, "Rar!\x1a\x07")) return "rar";
  if (at(d, 0, "MSCF\0\0\0\0")) return "cab";
  if (at(d, 0, "!<arch>\n")) return "ar";
  if (at(d, 0, "070701") || at(d, 0, "070702") || at(d, 0, "070707")) return "cpio";
  if (d.length > 0x8006 && at(d, 0x8001, "CD001")) return "iso";
  if (d.length >= 512 && tarSum(d, 0)) return "tar";
  if ((/\.lzma$/i.test(name) && d[0] < 225) || (d[0] === 0x5d && d[1] === 0 && d.length > 13 && (d.subarray(5, 13).every((b) => b === 255) || d[12] === 0))) return "lzma";
  if (/\.br$/i.test(name)) return "br";
  return null;
}

/** Decompresses one gz/bz2/xz/zst/lz4/lzma/br stream. */
export function decompress(d: Uint8Array, k: Kind): Uint8Array {
  switch (k) {
    case "gz": return gunzipSync(d);
    case "bz2": return bunzip2(d);
    case "xz": return unxz(d);
    case "zst": return unzstd(d);
    case "lz4": return unlz4(d);
    case "lzma": return unlzma(d);
    case "br": return unbrotli(d);
    default: throw new Error(`Not a compressed stream: ${k}`);
  }
}

/** The name stored in a gzip header, if any. */
export function gzName(d: Uint8Array) {
  if (!(d[3] & 8)) return undefined;
  let i = 10;
  if (d[3] & 4) i += 2 + u16(d, 10);
  return cstr(d, i, 1024) || undefined;
}

// ---------- tar ----------

const oct = (d: Uint8Array, i: number, n: number) => {
  if (d[i] & 0x80) { let v = d[i] & 0x7f; for (let k = 1; k < n; k++) v = v * 256 + d[i + k]; return v; } // GNU base-256
  return parseInt(cstr(d, i, n).trim() || "0", 8);
};
function tarSum(d: Uint8Array, i: number) {
  let s = 0;
  for (let k = 0; k < 512; k++) s += k >= 148 && k < 156 ? 32 : d[i + k];
  const want = oct(d, i + 148, 8);
  return want > 0 && s === want;
}

export function readTar(d: Uint8Array): Entry[] {
  const out: Entry[] = [];
  let off = 0, long: string | undefined, longLink: string | undefined, pax: Record<string, string> = {};
  while (off + 512 <= d.length) {
    if (d.subarray(off, off + 512).every((b) => !b)) break;
    if (!tarSum(d, off)) throw new Error("Corrupt tar header");
    const h = d.subarray(off, off + 512), type = String.fromCharCode(h[156] || 48);
    let name = cstr(h, 0, 100);
    if (at(h, 257, "ustar")) { const pre = cstr(h, 345, 155); if (pre) name = `${pre}/${name}`; }
    const size = pax.size ? Number(pax.size) : oct(h, 124, 12), start = off + 512;
    off = start + Math.ceil(size / 512) * 512;
    const body = d.subarray(start, start + size);
    if (type === "L") { long = cstr(body, 0, size); continue; }
    if (type === "K") { longLink = cstr(body, 0, size); continue; }
    if (type === "x") { pax = parsePax(body); continue; }
    if (type === "g") continue;
    const path = (pax.path ?? long ?? name).replace(/^\.\//, ""), mtime = new Date(Number(pax.mtime ?? oct(h, 136, 12)) * 1000);
    out.push({ path, size, dir: type === "5" || path.endsWith("/"), mtime, mode: oct(h, 100, 8), link: type === "1" || type === "2" ? pax.linkpath ?? longLink ?? cstr(h, 157, 100) : undefined, read: () => body });
    long = longLink = undefined;
    pax = {};
  }
  return out;
}
function parsePax(b: Uint8Array) {
  const r: Record<string, string> = {};
  for (let i = 0; i < b.length; ) {
    let sp = i;
    while (b[sp] !== 32 && sp < b.length) sp++;
    const len = parseInt(str(b.subarray(i, sp)), 10);
    if (!len) break;
    const rec = str(b.subarray(sp + 1, i + len - 1)), eq = rec.indexOf("=");
    r[rec.slice(0, eq)] = rec.slice(eq + 1);
    i += len;
  }
  return r;
}

export type NewEntry = { path: string; data?: Uint8Array; dir?: boolean; mtime?: Date; mode?: number };

/** A ustar archive; names that don't fit (or aren't ASCII) get a pax header. */
export function writeTar(list: NewEntry[]) {
  const out = new Buf(list.reduce((n, e) => n + 1024 + (e.data?.length ?? 0), 1024));
  const header = (name: string, size: number, type: string, mode: number, mtime: number, prefix = "") => {
    const h = new Uint8Array(512), put = (s: string | Uint8Array, i: number, n: number) => h.set((typeof s === "string" ? utf8(s) : s).subarray(0, n), i);
    const o = (v: number, i: number, n: number) => put(v.toString(8).padStart(n - 1, "0"), i, n - 1);
    put(name, 0, 100); o(mode, 100, 8); o(0, 108, 8); o(0, 116, 8); o(size, 124, 12); o(Math.floor(mtime), 136, 12);
    h.fill(32, 148, 156); h[156] = type.charCodeAt(0); put("ustar\x0000", 257, 8); put(prefix, 345, 155);
    o(h.reduce((s, b) => s + b, 0), 148, 7);
    out.bytes(h);
  };
  const zeros = (n: number) => { out.need(n); out.a.fill(0, out.n, out.n + n); out.n += n; };
  const body = (b: Uint8Array) => { out.bytes(b); zeros((512 - (b.length % 512)) % 512); };
  for (const e of list) {
    const path = e.dir && !e.path.endsWith("/") ? `${e.path}/` : e.path, mtime = (e.mtime?.getTime() ?? Date.now()) / 1000, size = e.dir ? 0 : e.data?.length ?? 0;
    let name = path, prefix = "";
    if (utf8(path).length > 100 || /[^\x20-\x7e]/.test(path)) {
      const cut = path.lastIndexOf("/", path.length - 2);
      if (!/[^\x20-\x7e]/.test(path) && cut > 0 && cut <= 155 && path.length - cut - 1 <= 100) { prefix = path.slice(0, cut); name = path.slice(cut + 1); }
      else {
        const rec = (n: number) => `${n} path=${path}\n`;
        let n = utf8(rec(0)).length;
        while (utf8(rec(n)).length !== n) n = utf8(rec(n)).length;
        const pax = utf8(rec(n));
        header(`PaxHeaders/${path.slice(-80).replace(/[^\x20-\x7e]/g, "_")}`, pax.length, "x", 0o644, mtime);
        body(pax);
        name = path.replace(/[^\x20-\x7e]/g, "_").slice(-100);
      }
    }
    header(name, size, e.dir ? "5" : "0", e.mode ?? (e.dir ? 0o755 : 0o644), mtime, prefix);
    if (size) body(e.data!);
  }
  zeros(1024);
  return out.done();
}

// ---------- zip ----------

const dosDate = (t: number, d: number) => new Date(1980 + (d >> 9), ((d >> 5) & 15) - 1, d & 31, t >> 11, (t >> 5) & 63, (t & 31) * 2);
const METHODS: Record<number, string> = { 0: "stored", 8: "deflate", 9: "deflate64", 12: "bzip2", 14: "lzma", 93: "zstd", 95: "xz", 98: "ppmd", 99: "aes" };

export function readZip(d: Uint8Array): Entry[] {
  let e = d.length - 22;
  while (e >= Math.max(0, d.length - 65557) && u32(d, e) !== 0x06054b50) e--;
  if (e < 0 || u32(d, e) !== 0x06054b50) throw new Error("Not a zip file (no central directory)");
  let count = u16(d, e + 10), cd = u32(d, e + 16);
  if ((count === 0xffff || cd === 0xffffffff) && u32(d, e - 20) === 0x07064b50) { const z = u64(d, e - 12); count = u64(d, z + 32); cd = u64(d, z + 48); }
  const out: Entry[] = [];
  for (let k = 0, p = cd; k < count; k++) {
    if (u32(d, p) !== 0x02014b50) throw new Error("Corrupt zip central directory");
    const flags = u16(d, p + 8), method = u16(d, p + 10), crc = u32(d, p + 16), nl = u16(d, p + 28), xl = u16(d, p + 30), cl = u16(d, p + 32);
    let packed = u32(d, p + 20), size = u32(d, p + 24), local = u32(d, p + 42);
    const name = flags & 0x800 ? str(d.subarray(p + 46, p + 46 + nl)) : String.fromCharCode(...d.subarray(p + 46, p + 46 + nl));
    for (let x = p + 46 + nl; x < p + 46 + nl + xl; x += 4 + u16(d, x + 2)) {
      if (u16(d, x) !== 1) continue;
      let q = x + 4;
      if (size === 0xffffffff) { size = u64(d, q); q += 8; }
      if (packed === 0xffffffff) { packed = u64(d, q); q += 8; }
      if (local === 0xffffffff) local = u64(d, q);
    }
    const unix = d[p + 5] === 3, mode = unix ? u32(d, p + 38) >>> 16 : undefined, mtime = dosDate(u16(d, p + 12), u16(d, p + 14));
    const at0 = local + 30 + u16(d, local + 26) + u16(d, local + 28);
    out.push({
      path: name, size, packed, crc, mtime, mode, dir: name.endsWith("/") || (mode !== undefined && (mode & 0o170000) === 0o040000), method: METHODS[method] ?? `method ${method}`,
      read: () => {
        if (flags & 1) throw new Error(`${name} is encrypted`);
        const raw = d.subarray(at0, at0 + packed);
        const data = method === 0 ? raw : method === 8 ? inflateSync(raw) : method === 12 ? bunzip2(raw) : method === 14 ? lzmaRaw(raw, 4 + u16(raw, 2), raw[4], size) : method === 93 ? unzstd(raw) : method === 95 ? unxz(raw) : null;
        if (!data) throw new Error(`${name} uses ${METHODS[method] ?? `compression method ${method}`}, which isn't supported`);
        if (crc32(data) !== crc) throw new Error(`${name}: CRC mismatch (damaged)`);
        return data;
      },
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}

/** A zip of the given entries (deflated when that helps, UTF-8 names). */
export function writeZip(list: NewEntry[], level = 6) {
  const out = new Buf(list.reduce((n, e) => n + 100 + (e.data?.length ?? 0), 100)), cd = new Buf(list.length * 80 + 22);
  for (const e of list) {
    const name = utf8(e.dir && !e.path.endsWith("/") ? `${e.path}/` : e.path), data = e.dir ? new Uint8Array(0) : e.data ?? new Uint8Array(0);
    const crc = crc32(data), z = level > 0 && data.length > 0 ? deflateSync(data, { level: Math.min(9, level) as 6 }) : data, deflate = z.length < data.length, body = deflate ? z : data;
    const t = e.mtime ?? new Date(), time = (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1), date = (Math.max(0, t.getFullYear() - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate();
    const head = (b: Buf) => { b.u16(20); b.u16(0x800); b.u16(deflate ? 8 : 0); b.u16(time); b.u16(date); b.u32(crc); b.u32(body.length); b.u32(data.length); b.u16(name.length); b.u16(0); };
    const off = out.n;
    out.u32(0x04034b50); head(out); out.bytes(name); out.bytes(body);
    cd.u32(0x02014b50); cd.u16(0x031e); head(cd); cd.u16(0); cd.u16(0); cd.u16(0); cd.u32(((e.mode ?? (e.dir ? 0o40755 : 0o100644)) << 16) >>> 0); cd.u32(off); cd.bytes(name);
  }
  const cdOff = out.n, cdBytes = cd.done();
  out.bytes(cdBytes);
  out.u32(0x06054b50); out.u16(0); out.u16(0); out.u16(list.length); out.u16(list.length); out.u32(cdBytes.length); out.u32(cdOff); out.u16(0);
  return out.done();
}

// ---------- ar, cpio, iso, cab ----------

function readAr(d: Uint8Array): Entry[] {
  const out: Entry[] = [];
  let names = "", off = 8;
  while (off + 60 <= d.length) {
    const h = d.subarray(off, off + 60), size = parseInt(cstr(h, 48, 10).trim(), 10);
    let name = cstr(h, 0, 16).trim(), start = off + 60, len = size;
    off = start + size + (size & 1);
    if (name === "/" || name === "/SYM64/" || name === "__.SYMDEF" || name === "__.SYMDEF SORTED") continue;
    if (name === "//") { names = str(d.subarray(start, start + size)); continue; }
    if (/^\/\d+$/.test(name)) { const i = Number(name.slice(1)); name = names.slice(i, names.indexOf("\n", i)); }
    if (/^#1\/\d+$/.test(name)) { const n = Number(name.slice(3)); name = cstr(d, start, n); start += n; len -= n; }
    name = name.replace(/\/$/, "");
    const body = d.subarray(start, start + len);
    out.push({ path: name, size: len, mtime: new Date(Number(cstr(h, 16, 12).trim()) * 1000), mode: parseInt(cstr(h, 40, 8).trim() || "0", 8), read: () => body });
  }
  return out;
}

function readCpio(d: Uint8Array): Entry[] {
  const out: Entry[] = [];
  for (let off = 0; off < d.length; ) {
    const newc = at(d, off, "07070"), odc = at(d, off, "070707");
    if (!newc) break;
    let mode: number, mtime: number, size: number, nsz: number, start: number;
    const hx = (i: number) => parseInt(str(d.subarray(off + i, off + i + 8)), 16), oc = (i: number, n: number) => parseInt(str(d.subarray(off + i, off + i + n)), 8);
    if (odc) { mode = oc(18, 6); mtime = oc(48, 11); nsz = oc(59, 6); size = oc(65, 11); start = off + 76; }
    else { mode = hx(14); mtime = hx(46); size = hx(54); nsz = hx(94); start = off + 110; }
    const name = cstr(d, start, nsz);
    let data = start + nsz;
    if (!odc) data = (data + 3) & ~3;
    if (name === "TRAILER!!!") break;
    const body = d.subarray(data, data + size);
    off = odc ? data + size : (data + size + 3) & ~3;
    out.push({ path: name.replace(/^\.\//, ""), size, mode, mtime: new Date(mtime * 1000), dir: (mode & 0o170000) === 0o040000, read: () => body });
  }
  return out;
}

function readIso(d: Uint8Array): Entry[] {
  let pvd = 0x8000, joliet = false;
  for (let s = 0x8000; s + 2048 <= d.length && d[s] !== 255; s += 2048) {
    if (d[s] === 1 && pvd === 0x8000 && !joliet) pvd = s;
    if (d[s] === 2 && d[s + 88] === 0x25 && d[s + 89] === 0x2f && [0x40, 0x43, 0x45].includes(d[s + 90])) { pvd = s; joliet = true; }
  }
  const out: Entry[] = [], seen = new Set<number>();
  const name = (r: number) => {
    const n = d[r + 32], b = d.subarray(r + 33, r + 33 + n);
    const s = joliet ? String.fromCharCode(...Array.from({ length: n >> 1 }, (_, i) => (b[2 * i] << 8) | b[2 * i + 1])) : String.fromCharCode(...b);
    return s.replace(/;\d+$/, "").replace(/\.$/, "");
  };
  const walk = (lba: number, len: number, dir: string) => {
    if (seen.has(lba)) return;
    seen.add(lba);
    for (let p = lba * 2048, end = p + len; p < end; ) {
      const rl = d[p];
      if (!rl) { p = (Math.floor(p / 2048) + 1) * 2048; continue; }
      const ext = u32(d, p + 2), size = u32(d, p + 10), isDir = !!(d[p + 25] & 2), nl = d[p + 32];
      const t = new Date(Date.UTC(1900 + d[p + 18], d[p + 19] - 1, d[p + 20], d[p + 21], d[p + 22], d[p + 23]));
      if (!(nl === 1 && d[p + 33] <= 1)) {
        const path = dir + name(p);
        if (isDir) { out.push({ path: `${path}/`, size: 0, dir: true, mtime: t, read: () => new Uint8Array(0) }); walk(ext, size, `${path}/`); }
        else out.push({ path, size, mtime: t, read: () => d.subarray(ext * 2048, ext * 2048 + size) });
      }
      p += rl;
    }
  };
  walk(u32(d, pvd + 156 + 2), u32(d, pvd + 156 + 10), "");
  return out;
}

function readCab(d: Uint8Array): Entry[] {
  const flags = u16(d, 30), nFolders = u16(d, 26), nFiles = u16(d, 28);
  let p = 36, rFolder = 0, rData = 0;
  if (flags & 4) { const rh = u16(d, 36); rFolder = d[38]; rData = d[39]; p = 40 + rh; }
  for (let n = (flags & 1 ? 2 : 0) + (flags & 2 ? 2 : 0); n > 0; n--) p = d.indexOf(0, p) + 1; // previous/next cabinet names
  const folders: { start: number; blocks: number; type: number; data?: Uint8Array }[] = [];
  for (let k = 0; k < nFolders; k++, p += 8 + rFolder) folders.push({ start: u32(d, p), blocks: u16(d, p + 4), type: u16(d, p + 6) & 15 });
  const unpack = (f: (typeof folders)[number]) => {
    if (f.data) return f.data;
    const out = new Buf(65536);
    for (let b = 0, q = f.start; b < f.blocks; b++) {
      const size = u16(d, q + 4), raw = d.subarray(q + 8 + rData, q + 8 + rData + size);
      if (f.type === 0) out.bytes(raw);
      else if (f.type === 1) out.bytes(inflateSync(raw.subarray(2), { dictionary: out.a.subarray(Math.max(0, out.n - 32768), out.n) }));
      else throw new Error(`This cab uses ${f.type === 2 ? "Quantum" : "LZX"} compression, which isn't supported`);
      q += 8 + rData + size;
    }
    return (f.data = out.done());
  };
  const out: Entry[] = [];
  for (let k = 0, q = u32(d, 16); k < nFiles; k++) {
    const size = u32(d, q), off = u32(d, q + 4), fi = u16(d, q + 8), date = u16(d, q + 10), time = u16(d, q + 12), attr = u16(d, q + 14);
    const end = d.indexOf(0, q + 16), raw = d.subarray(q + 16, end), name = (attr & 0x80 ? str(raw) : String.fromCharCode(...raw)).replace(/\\/g, "/");
    out.push({ path: name, size, mtime: dosDate(time, date), method: ["stored", "mszip", "quantum", "lzx"][folders[fi]?.type ?? 0], read: () => unpack(folders[fi]).subarray(off, off + size) });
    q = end + 1;
  }
  return out;
}

/** Entries of any supported archive; compressed tars are unwrapped; a lone compressed file becomes one entry. */
export function readArchive(d: Uint8Array, name = ""): Entry[] {
  const k = kind(d, name);
  switch (k) {
    case "zip": return readZip(d);
    case "tar": return readTar(d);
    case "ar": return readAr(d);
    case "cpio": return readCpio(d);
    case "iso": return readIso(d);
    case "cab": return readCab(d);
    case "7z": throw new Error("7-Zip archives aren't supported yet");
    case "rar": throw new Error("RAR archives aren't supported (proprietary compression)");
    case null: throw new Error("Not an archive this tool understands");
    default: {
      const inner = decompress(d, k), ik = kind(inner);
      if (ik === "tar" || ik === "cpio") return readArchive(inner);
      const n = (k === "gz" && gzName(d)) || stem(name.split("/").pop() || "file") || "file";
      return [{ path: n, size: inner.length, packed: d.length, method: k, read: () => inner }];
    }
  }
}
