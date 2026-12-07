import { format, isValid, parse } from "date-fns";
import { deflateSync, inflateSync, unzlibSync, zlibSync } from "fflate";
import { hex, lines, str, unhex, utf8, type Field, type Inputs, type Out, type Tool } from "./kit";
import { binIn, concat, DELIMS, delimIn, emit, latin1, outIn, read, S, T, unescapeText } from "./chef-q-z";
import { streebog } from "./chef-g-p-gost";

// Bytes, numbers, time, networking, compression and rule matching.

const errOut = (f: () => Out): Out => { try { return f(); } catch (e) { return `Error: ${(e as Error).message}`; } };
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(n));
/** Uniform integer in [0, n) without modulo bias. */
const pick = (n: number) => { const lim = Math.floor(2 ** 32 / n) * n; for (;;) { const v = rnd(1)[0]; if (v < lim) return v % n; } };

// Exact decimal arithmetic for sums so 0.1 + 0.2 = 0.3.
const dec = (s: string) => { const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s.trim()); if (!m || (!m[2] && !m[3])) return null; return { n: BigInt(`${m[1]}${m[2] || "0"}${m[3] ?? ""}`), scale: (m[3] ?? "").length }; };
function decFold(vals: string[], op: (a: bigint, b: bigint) => bigint): string {
  const ds = vals.map(dec);
  if (ds.some((d) => !d)) { const xs = vals.map(Number); return xs.some(Number.isNaN) ? "Error: enter numbers" : String(xs.reduce((a, b) => (op === sub ? a - b : a + b))); }
  const sc = Math.max(...ds.map((d) => d!.scale)), xs = ds.map((d) => d!.n * 10n ** BigInt(sc - d!.scale)), r = xs.slice(1).reduce(op, xs[0]);
  const neg = r < 0n, a = (neg ? -r : r).toString().padStart(sc + 1, "0"), int = a.slice(0, a.length - sc), frac = a.slice(a.length - sc).replace(/0+$/, "");
  return `${neg ? "-" : ""}${int}${frac ? `.${frac}` : ""}`;
}
const add = (a: bigint, b: bigint) => a + b, sub = (a: bigint, b: bigint) => a - b;
const numList = (s: string, d: string) => String(s ?? "").split(d === "Line feed" ? /\r?\n/ : d === "Space" ? /\s+/ : DELIMS[d] ?? /\s+/).map((x) => x.trim()).filter(Boolean);

// Magic numbers for the embedded-file scanner: [name, extension, hex signature, offset of the signature inside the file].
const MAGIC: [string, string, string, number?][] = [
  ["PNG image", "png", "89504e470d0a1a0a"], ["JPEG image", "jpg", "ffd8ffe0"], ["JPEG image", "jpg", "ffd8ffe1"], ["JPEG image", "jpg", "ffd8ffdb"], ["JPEG image", "jpg", "ffd8ffee"], ["GIF image", "gif", "474946383961"], ["GIF image", "gif", "474946383761"],
  ["PDF document", "pdf", "255044462d"], ["ZIP archive (also DOCX/XLSX/JAR/APK)", "zip", "504b0304"], ["GZIP archive", "gz", "1f8b08"], ["7-Zip archive", "7z", "377abcaf271c"], ["RAR archive", "rar", "526172211a07"],
  ["BZIP2 archive", "bz2", "425a6839314159265359"], ["XZ archive", "xz", "fd377a585a00"], ["Zstandard frame", "zst", "28b52ffd"], ["LZ4 frame", "lz4", "04224d18"], ["Microsoft Cabinet", "cab", "4d534346"],
  ["ELF executable", "elf", "7f454c46"], ["Mach-O binary (64-bit)", "macho", "cffaedfe"], ["Mach-O binary (32-bit)", "macho", "cefaedfe"], ["Java class / Mach-O fat", "class", "cafebabe"],
  ["SQLite database", "sqlite", "53514c69746520666f726d6174203300"], ["OLE2 compound file (DOC/XLS/MSI)", "ole", "d0cf11e0a1b11ae1"], ["RTF document", "rtf", "7b5c72746631"], ["XML document", "xml", "3c3f786d6c20"],
  ["Photoshop image", "psd", "38425053"], ["TIFF image (LE)", "tif", "49492a00"], ["TIFF image (BE)", "tif", "4d4d002a"], ["OGG container", "ogg", "4f676753"], ["FLAC audio", "flac", "664c6143"], ["MP3 with ID3", "mp3", "494433"],
  ["WebAssembly module", "wasm", "0061736d"], ["Android DEX", "dex", "6465780a"], ["Windows shortcut", "lnk", "4c0000000114020000000000c000000000000046"], ["TAR archive", "tar", "7573746172", 257], ["ISO 9660 image", "iso", "4344303031", 0x8001],
  ["Windows executable (PE)", "exe", "4d5a"],
];
function scanMagic(b: Uint8Array) {
  const s = latin1(b), hits: { offset: number; hex: string; type: string; extension: string }[] = [];
  for (const [type, ext, sig, at = 0] of MAGIC) {
    const pat = latin1(unhex(sig));
    for (let i = s.indexOf(pat); i >= 0; i = s.indexOf(pat, i + 1)) {
      const start = i - at;
      if (start < 0) continue;
      if (ext === "exe" && (start + 0x40 > b.length || s.slice(start + new DataView(b.buffer, b.byteOffset).getUint32(start + 0x3c, true)).slice(0, 4) !== "PE\0\0")) continue;
      hits.push({ offset: start, hex: `0x${start.toString(16)}`, type, extension: ext });
    }
  }
  for (const m of s.matchAll(/RIFF[\s\S]{4}(WAVE|AVI |WEBP)/g)) hits.push({ offset: m.index!, hex: `0x${m.index!.toString(16)}`, type: { WAVE: "WAV audio", "AVI ": "AVI video", WEBP: "WebP image" }[m[1]]!, extension: m[1].trim().toLowerCase() });
  for (const m of s.matchAll(/[\s\S]{4}ftyp(isom|mp4[12]|M4A |M4V |qt  |heic|avif|3gp\d)/g)) hits.push({ offset: m.index!, hex: `0x${m.index!.toString(16)}`, type: "ISO media (MP4/MOV/HEIC)", extension: m[1].startsWith("qt") ? "mov" : m[1].startsWith("he") ? "heic" : "mp4" });
  return hits.sort((a, b) => a.offset - b.offset);
}

// Network headers.
const stripper = (id: string, name: string, summary: string, len: (b: Uint8Array) => number, tests: Tool["tests"]) =>
  T({ id, name, summary, group: "network", in: [...binIn("input", "Hex"), outIn("Hex")], run: (i) => errOut(() => { const b = read(i), n = len(b); if (n > b.length) throw new Error("data is shorter than its header"); return emit(b.slice(n), i, "payload.bin"); }), tests });

const ipv4 = (s: string) => { const p = s.split("."); if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null; return p.reduce((a, x) => a * 256 + +x, 0); };
const v4s = (n: number) => [24, 16, 8, 0].map((k) => (n >>> k) & 255).join(".");
function ipv6(s: string): bigint | null {
  const [head, tail = ""] = s.includes("::") ? s.split("::") : [s, undefined as unknown as string];
  const parts = (x: string) => (x ? x.split(":") : []), h = parts(head), t = s.includes("::") ? parts(tail) : [];
  const groups = s.includes("::") ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return groups.reduce((a, g) => (a << 16n) | BigInt(parseInt(g, 16)), 0n);
}
const v6s = (n: bigint) => {
  const g = Array.from({ length: 8 }, (_, k) => Number((n >> BigInt(112 - 16 * k)) & 0xffffn).toString(16));
  let best = [-1, 0], cur = [-1, 0];
  g.forEach((x, k) => { if (x === "0") { cur = cur[0] < 0 ? [k, 1] : [cur[0], cur[1] + 1]; if (cur[1] > best[1]) best = [...cur]; } else cur = [-1, 0]; });
  return best[1] > 1 ? `${g.slice(0, best[0]).join(":")}::${g.slice(best[0] + best[1]).join(":")}` : g.join(":");
};
function subnet(input: string) {
  const s = input.trim(), [addr, rest = ""] = s.split(/[/\s]+/);
  if (addr.includes(":")) {
    const ip = ipv6(addr), bits = rest === "" ? 128 : Number(rest);
    if (ip === null || !(bits >= 0 && bits <= 128)) throw new Error("expected an IPv6 address with /prefix");
    const host = (1n << BigInt(128 - bits)) - 1n, net = ip & ~host & ((1n << 128n) - 1n);
    return { address: v6s(ip), network: `${v6s(net)}/${bits}`, firstAddress: v6s(net), lastAddress: v6s(net | host), addresses: ((1n << BigInt(128 - bits))).toString() };
  }
  const ip = ipv4(addr);
  if (ip === null) throw new Error("expected an address like 192.168.1.10/24");
  let bits = rest === "" ? 32 : /^\d+$/.test(rest) ? Number(rest) : NaN;
  if (Number.isNaN(bits)) { const m = ipv4(rest); if (m === null || !/^1*0*$/.test(m.toString(2).padStart(32, "0"))) throw new Error("bad netmask"); bits = m.toString(2).replace(/0/g, "").length; }
  if (bits < 0 || bits > 32) throw new Error("prefix must be 0–32");
  const mask = bits ? (0xffffffff << (32 - bits)) >>> 0 : 0, net = (ip & mask) >>> 0, bc = (net | ~mask) >>> 0, size = 2 ** (32 - bits);
  const first = (ip >>> 24) as number;
  return {
    address: v4s(ip), cidr: `${v4s(net)}/${bits}`, netmask: v4s(mask), wildcard: v4s(~mask >>> 0), network: v4s(net), broadcast: bits >= 31 ? "none" : v4s(bc),
    firstHost: v4s(bits >= 31 ? net : net + 1), lastHost: v4s(bits >= 31 ? bc : bc - 1), totalAddresses: size, usableHosts: bits === 32 ? 1 : bits === 31 ? 2 : size - 2,
    class: first < 128 ? "A" : first < 192 ? "B" : first < 224 ? "C" : first < 240 ? "D (multicast)" : "E (reserved)",
    private: (first === 10 || (first === 172 && ((ip >>> 16) & 255) >= 16 && ((ip >>> 16) & 255) < 32) || (first === 192 && ((ip >>> 16) & 255) === 168)),
    binaryMask: mask.toString(2).padStart(32, "0").replace(/(.{8})(?!$)/g, "$1."),
  };
}

// Time zones: "UTC", "+05:30" style offsets, or IANA names through Intl.
function tzOffset(zone: string, utcMs: number): number {
  const z = zone.trim();
  if (!z || /^(utc|gmt|z)$/i.test(z)) return 0;
  const m = /^(?:utc|gmt)?\s*([+-])(\d{1,2}):?(\d{2})?$/i.exec(z);
  if (m) return (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +(m[3] ?? 0));
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
  return Math.round((Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second) - Math.floor(utcMs / 1000) * 1000) / 60000);
}
const asLocal = (ms: number) => { const d = new Date(ms); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()); };
const wallMs = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());

// FILETIME: 100 ns ticks since 1601-01-01.
const EPOCH_DIFF = 11644473600n, UNIT: Record<string, bigint> = { Seconds: 10_000_000n, Milliseconds: 10_000n, Microseconds: 10n, "Nanoseconds (÷100)": 1n };
const decToTicks = (s: string, unit: string) => {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s.trim());
  if (!m) throw new Error("enter a number");
  const per = UNIT[unit] ?? UNIT.Seconds, frac = (m[3] ?? "").slice(0, 7), scale = 10n ** BigInt(frac.length);
  return ((BigInt(m[2]) * scale + BigInt(frac || "0")) * per) / scale * (m[1] ? -1n : 1n);
};

// MS-XCA plain LZ77 and LZ77+Huffman decompressors.
function xpress(b: Uint8Array): Uint8Array {
  const out: number[] = [], d = new DataView(b.buffer, b.byteOffset, b.length);
  let flags = 0, count = 0, pos = 0, half = 0;
  for (;;) {
    if (!count) { if (pos + 4 > b.length) break; flags = d.getUint32(pos, true); pos += 4; count = 32; }
    count--;
    if (!(flags & (1 << count))) { if (pos >= b.length) break; out.push(b[pos++]); continue; }
    if (pos + 2 > b.length) break;
    const tok = d.getUint16(pos, true);
    pos += 2;
    let len = tok & 7;
    const off = (tok >> 3) + 1;
    if (len === 7) {
      if (!half) (len = b[pos] & 15), (half = pos++);
      else (len = b[half] >> 4), (half = 0);
      if (len === 15) {
        len = b[pos++];
        if (len === 255) { len = d.getUint16(pos, true); pos += 2; if (!len) (len = d.getUint32(pos, true)), (pos += 4); if (len < 22) throw new Error("corrupt match length"); len -= 22; }
        len += 15;
      }
      len += 7;
    }
    len += 3;
    if (off > out.length) throw new Error("match points before the start of the data");
    for (let k = 0; k < len; k++) out.push(out[out.length - off]);
  }
  return Uint8Array.from(out);
}
function xpressHuffman(b: Uint8Array): Uint8Array {
  const out: number[] = [], u16 = (p: number) => (p + 1 < b.length ? b[p] | (b[p + 1] << 8) : 0);
  let pos = 0;
  while (pos + 256 <= b.length) {
    const lens = Array.from({ length: 512 }, (_, s) => (s & 1 ? b[pos + (s >> 1)] >> 4 : b[pos + (s >> 1)] & 15));
    pos += 256;
    // Canonical decode table indexed by the next 15 bits.
    const table = new Int32Array(1 << 15).fill(-1);
    let code = 0;
    for (let L = 1; L <= 15; L++) {
      for (let s = 0; s < 512; s++) if (lens[s] === L) { const lo = code << (15 - L), hi = (code + 1) << (15 - L); if (hi > 1 << 15) throw new Error("bad Huffman table"); table.fill(s | (L << 16), lo, hi); code++; }
      code <<= 1;
    }
    let bits = ((u16(pos) << 16) | u16(pos + 2)) >>> 0, extra = 16;
    pos += 4;
    const take = (n: number) => { const v = n ? bits >>> (32 - n) : 0; bits = n === 32 ? 0 : (bits << n) >>> 0; extra -= n; if (extra < 0) { bits = (bits | (u16(pos) << -extra)) >>> 0; pos += 2; extra += 16; } return v; };
    const end = out.length + 65536;
    while (out.length < end) {
      const e = table[bits >>> 17];
      if (e < 0) throw new Error("invalid Huffman code");
      const sym = e & 0xffff;
      take(e >>> 16);
      if (sym < 256) { out.push(sym); continue; }
      if (sym === 256 && pos >= b.length) return Uint8Array.from(out);
      let len = (sym - 256) & 15;
      const ob = (sym - 256) >> 4;
      if (len === 15) { len = b[pos++]; if (len === 255) { len = u16(pos); pos += 2; if (len < 15) throw new Error("corrupt match length"); len -= 15; } len += 15; }
      len += 3;
      const off = take(ob) + (1 << ob);
      if (off > out.length) throw new Error("match points before the start of the data");
      for (let k = 0; k < len; k++) out.push(out[out.length - off]);
      if (pos > b.length + 4) throw new Error("ran out of input");
    }
  }
  return Uint8Array.from(out);
}
/** Builds an LZ77+Huffman chunk header from symbol → code length, for tests. */
const huffTable = (lens: Record<number, number>) => { const t = new Uint8Array(256); for (const [s, l] of Object.entries(lens)) t[+s >> 1] |= +s & 1 ? l << 4 : l; return hex(t); };

// ---- YARA subset: text/hex/regex strings with modifiers, and boolean conditions ----
type YStr = { id: string; re: RegExp };
type YRule = { name: string; tags: string[]; strings: YStr[]; cond: string };
const reQuote = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
function hexToRe(h: string) {
  return h.replace(/\s+/g, "").replace(/\[(\d*)(?:-(\d*))?\]|([0-9a-f?]{2})|[()|]/gi, (m, a, b, byte) => {
    if (byte) return byte === "??" ? "[\\s\\S]" : byte.includes("?") ? `[${Array.from({ length: 16 }, (_, k) => `\\x${byte.replace("?", k.toString(16))}`).join("")}]` : `\\x${byte}`;
    if (m.startsWith("[")) return `[\\s\\S]{${a || 0},${b === undefined ? a : b}}`;
    return m;
  });
}
function parseYara(src: string): YRule[] {
  const rules: YRule[] = [], clean = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const m of clean.matchAll(/rule\s+(\w+)\s*(?::\s*([\w\s]+?))?\s*\{([\s\S]*?)\bcondition\s*:\s*([\s\S]*?)\}\s*(?=rule\b|$)/g)) {
    const strings: YStr[] = [], body = m[3].split(/\bstrings\s*:/)[1] ?? "";
    for (const s of body.matchAll(/(\$\w*)\s*=\s*(?:"((?:\\.|[^"\\])*)"|\{([^}]*)\}|\/((?:\\.|[^/\\])*)\/([is]*))([^\n$]*)/g)) {
      const mods = s[6] ?? "", nocase = /\bnocase\b/.test(mods) || s[5]?.includes("i");
      let pat: string;
      if (s[2] !== undefined) {
        const lit = reQuote(unescapeText(s[2])), wide = lit.replace(/(\\x[0-9a-f]{2}|\\.|[^\\])/gi, "$1\\x00");
        pat = /\bwide\b/.test(mods) ? (/\bascii\b/.test(mods) ? `(?:${lit}|${wide})` : wide) : lit;
        if (/\bfullword\b/.test(mods)) pat = `(?<![A-Za-z0-9])${pat}(?![A-Za-z0-9])`;
      } else pat = s[3] !== undefined ? hexToRe(s[3]) : s[4];
      strings.push({ id: s[1], re: new RegExp(pat, `g${nocase ? "i" : ""}${s[5]?.includes("s") ? "s" : ""}`) });
    }
    rules.push({ name: m[1], tags: (m[2] ?? "").split(/\s+/).filter(Boolean), strings, cond: m[4].trim() });
  }
  return rules;
}
function evalCond(cond: string, hits: Map<string, number[]>, data: Uint8Array): boolean {
  const toks = cond.match(/\.\.|==|!=|<=|>=|[<>()(),]|0x[0-9a-f]+|\d+(?:KB|MB)?|[$#@!][\w*]*(?:\[\d+\])?|\w+/gi) ?? [];
  let p = 0;
  const peek = () => toks[p]?.toLowerCase(), eat = (t?: string) => { const v = toks[p++]; if (t && v?.toLowerCase() !== t) throw new Error(`expected ${t} in condition`); return v; };
  const ids = (pat: string) => [...hits.keys()].filter((k) => (pat.endsWith("*") ? k.startsWith(pat.slice(0, -1)) : k === pat));
  const setOf = () => { if (peek() === "them") return (eat(), [...hits.keys()]); eat("("); const out: string[] = []; while (peek() !== ")") { out.push(...ids(eat()!)); if (peek() === ",") eat(); } eat(")"); return out; };
  const num = (): number => {
    const t = eat()!, low = t.toLowerCase();
    if (low === "(") { const v = num(); eat(")"); return v; }
    if (/^0x/.test(low)) return parseInt(low, 16);
    if (/^\d/.test(low)) return parseInt(low) * (low.endsWith("kb") ? 1024 : low.endsWith("mb") ? 1048576 : 1);
    if (low === "filesize") return data.length;
    if (t[0] === "#") return hits.get("$" + t.slice(1))?.length ?? 0;
    if (t[0] === "@" || t[0] === "!") { const [, name, n = "1"] = /^[@!](\w*)(?:\[(\d+)\])?/.exec(t)!; return hits.get("$" + name)?.[+n - 1] ?? NaN; }
    const ints = /^(u?int)(8|16|32)(be)?$/.exec(low);
    if (ints) { eat("("); const at = num(); eat(")"); const d = new DataView(data.buffer, data.byteOffset, data.length), size = +ints[2] / 8; if (at + size > data.length) return NaN; const le = !ints[3]; return size === 1 ? (ints[1] === "int" ? d.getInt8(at) : d.getUint8(at)) : size === 2 ? (ints[1] === "int" ? d.getInt16(at, le) : d.getUint16(at, le)) : ints[1] === "int" ? d.getInt32(at, le) : d.getUint32(at, le); }
    throw new Error(`unexpected "${t}" in condition`);
  };
  const atom = (): boolean => {
    const t = peek();
    if (t === "not") return (eat(), !atom());
    if (t === "(") { const save = p; eat(); try { const v = or(); eat(")"); if (!/^(==|!=|<|>|<=|>=)$/.test(peek() ?? "")) return v; } catch { /* a parenthesised number */ } p = save; }
    if (t === "true" || t === "false") return eat() === "true";
    if (t === "any" || t === "all" || /^\d+$/.test(t ?? "")) {
      const save = p, q = eat()!;
      if (peek() === "of") { eat(); const set = setOf(), n = set.filter((k) => hits.get(k)!.length).length; return q === "any" ? n > 0 : q === "all" ? n === set.length : n >= +q; }
      p = save;
    }
    if (t?.startsWith("$")) {
      const off = hits.get(eat()!) ?? [];
      if (peek() === "at") { eat(); const at = num(); return off.includes(at); }
      if (peek() === "in") { eat(); eat("("); const a = num(); eat(".."); const b = num(); eat(")"); return off.some((o) => o >= a && o <= b); }
      return off.length > 0;
    }
    const a = num(), op = eat()!, b = num();
    return op === "==" ? a === b : op === "!=" ? a !== b : op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b : op === ">=" ? a >= b : (() => { throw new Error(`unknown operator ${op}`); })();
  };
  const and = (): boolean => { let v = atom(); while (peek() === "and") { eat(); const r = atom(); v = v && r; } return v; };
  const or = (): boolean => { let v = and(); while (peek() === "or") { eat(); const r = and(); v = v || r; } return v; };
  const v = or();
  if (p < toks.length) throw new Error(`unexpected "${toks[p]}" in condition`);
  return v;
}
function yara(rulesSrc: string, data: Uint8Array, showStrings: boolean) {
  const s = latin1(data), out: string[] = [];
  for (const r of parseYara(rulesSrc)) {
    const hits = new Map(r.strings.map((x) => [x.id, [...s.matchAll(x.re)].map((m) => m.index!)]));
    if (!evalCond(r.cond, hits, data)) continue;
    out.push(`${r.name}${r.tags.length ? ` [${r.tags.join(",")}]` : ""}`);
    if (showStrings) for (const x of r.strings) for (const m of s.matchAll(x.re)) out.push(`  0x${m.index!.toString(16)}:${x.id}: ${JSON.stringify(m[0]).slice(1, -1)}`);
  }
  return out.length ? out.join("\n") : "No rules matched";
}

const takeIn: Field[] = [...binIn("input", "UTF-8")];
const perLine = (i: Inputs, f: (b: Uint8Array) => Uint8Array) => (i.eachLine ? lines(str(read(i))).map((l) => str(f(utf8(l)))).join("\n") : emit(f(read(i)), i, "taken.bin"));

const PLAIN_LZ_ABC = "ffffff1f61626317000fff2601";

export const tools: Tool[] = [
  T({
    id: "random-port-generator", name: "Random Port Generator", summary: "Pick random unprivileged TCP/UDP port numbers.", group: "network",
    in: [{ name: "count", kind: "number", value: 1 }, { name: "min", kind: "number", value: 1024 }, { name: "max", kind: "number", value: 65535 }],
    run: (i) => { const lo = Math.max(0, Math.floor(+i.min)), hi = Math.min(65535, Math.floor(+i.max)); if (!(hi >= lo)) return "Error: max must be at least min"; return Array.from({ length: Math.max(1, Math.min(1000, +i.count || 1)) }, () => lo + pick(hi - lo + 1)).join("\n"); },
    tests: [[{}, (o) => /^\d+$/.test(String(o)) && +o >= 1024 && +o <= 65535], [{ count: 50, min: 8000, max: 8002 }, (o) => String(o).split("\n").length === 50 && String(o).split("\n").every((x) => +x >= 8000 && +x <= 8002)], [{ min: 10, max: 5 }, "Error: max must be at least min"]],
  }),
  T({
    id: "random-string", name: "Random String Generator", summary: "Make random strings from the character sets you choose (cryptographically random).", group: "dev",
    in: [{ name: "length", kind: "number", value: 16 }, { name: "count", kind: "number", value: 1 }, { name: "uppercase", kind: "bool", value: true }, { name: "lowercase", kind: "bool", value: true }, { name: "digits", kind: "bool", value: true }, { name: "symbols", kind: "bool", value: false }, { name: "custom", value: "", label: "Extra characters" }, { name: "excludeSimilar", kind: "bool", label: "Avoid look-alikes (0O1lI)" }],
    run: (i) => {
      let set = (i.uppercase ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "") + (i.lowercase ? "abcdefghijklmnopqrstuvwxyz" : "") + (i.digits ? "0123456789" : "") + (i.symbols ? "!@#$%^&*()-_=+[]{};:,.<>?/" : "") + String(i.custom ?? "");
      if (i.excludeSimilar) set = set.replace(/[0O1lI]/g, "");
      const cs = [...new Set(set)];
      if (!cs.length) return "Error: choose at least one character set";
      return Array.from({ length: Math.max(1, Math.min(1000, +i.count || 1)) }, () => Array.from({ length: Math.max(1, Math.min(10000, +i.length || 16)) }, () => cs[pick(cs.length)]).join("")).join("\n");
    },
    tests: [[{}, (o) => /^[A-Za-z0-9]{16}$/.test(String(o))], [{ length: 40, count: 3, uppercase: false, lowercase: false, digits: false, custom: "ab" }, (o) => /^([ab]{40}\n){2}[ab]{40}$/.test(String(o))], [{ uppercase: false, lowercase: false, digits: false }, "Error: choose at least one character set"]],
  }),
  ...([["raw-deflate", "Raw Deflate", "Compress data with raw DEFLATE (no header).", (b: Uint8Array, i: Inputs) => deflateSync(b, { level: Number(i.level) as 6 })], ["zlib-deflate", "Zlib Deflate", "Compress data with zlib (DEFLATE with header and Adler-32).", (b: Uint8Array, i: Inputs) => zlibSync(b, { level: Number(i.level) as 6 })]] as const).map(([id, name, summary, f]) => T({
    id, name, summary, group: "files", in: [...binIn("input"), { name: "level", kind: "number", value: 6, label: "Level (0–9)" }, outIn("Hex")],
    run: (i) => errOut(() => emit(f(read(i), { ...i, level: Math.max(0, Math.min(9, Math.round(+i.level))) }), i, id === "raw-deflate" ? "data.deflate" : "data.zlib")),
    tests: id === "raw-deflate"
      ? [[{ input: "hello hello hello", level: 9 }, (o) => str(inflateSync(unhex(String(o)))) === "hello hello hello"], [{ input: "" }, "0300"]]
      : [[{ input: "hello hello hello" }, (o) => String(o).startsWith("789c") && str(unzlibSync(unhex(String(o)))) === "hello hello hello"], [{ input: "a", level: 0 }, "7801010100feff6100620062"]],
  })),
  ...([["raw-inflate", "Raw Inflate", "Decompress raw DEFLATE data.", inflateSync], ["zlib-inflate", "Zlib Inflate", "Decompress zlib data.", unzlibSync]] as const).map(([id, name, summary, f]) => T({
    id, name, summary, group: "files", in: [...binIn("input", "Hex"), outIn("UTF-8")],
    run: (i) => errOut(() => emit(f(read(i)), i, "inflated.bin")),
    tests: id === "raw-inflate"
      ? [[{ input: "cb48cdc9c957c8409000" }, "hello hello hello"], [{ input: "ffff" }, (o) => String(o).startsWith("Error")]]
      : [[{ input: "789ccb48cdc9c957c84090003a2e067d" }, "hello hello hello"], [{ input: "eJzLSM3JyVcozy/KSQEAGgsEXQ==", inputFormat: "Base64" }, "hello world"]],
  })),
  T({
    id: "scan-for-embedded-files", name: "Scan For Embedded Files", summary: "Find files hidden inside data by their magic numbers (PNG, ZIP, PDF, ELF, PE and more).", group: "files",
    in: [...binIn("input", "Hex")], run: (i) => { const h = scanMagic(read(i)); return h.length ? h : "No embedded files found"; },
    tests: [
      [{ input: "00112233" + "89504e470d0a1a0a0000" + "aabb" + "504b0304" }, [{ offset: 4, hex: "0x4", type: "PNG image", extension: "png" }, { offset: 16, hex: "0x10", type: "ZIP archive (also DOCX/XLSX/JAR/APK)", extension: "zip" }]],
      [{ input: "68656c6c6f" }, "No embedded files found"],
      [{ input: "0000" + "52494646" + "24000000" + "57415645" }, [{ offset: 2, hex: "0x2", type: "WAV audio", extension: "wave" }]],
      // A PE only counts when e_lfanew (at 0x3c) points at "PE\0\0"; a bare "MZ" further on does not.
      [{ input: "4d5a" + "00".repeat(58) + "40000000" + "50450000" + "4d5a00" }, [{ offset: 0, hex: "0x0", type: "Windows executable (PE)", extension: "exe" }]],
    ],
  }),
  T({
    id: "sleep", name: "Sleep", summary: "Wait for a number of milliseconds, then pass the input through unchanged.", group: "dev",
    in: [{ name: "text", kind: "long" }, { name: "ms", kind: "number", value: 1000, label: "Milliseconds" }],
    run: async (i) => { const ms = Math.max(0, Math.min(60000, +i.ms || 0)), t0 = Date.now(); await new Promise((r) => setTimeout(r, ms)); return Date.now() - t0 >= ms - 1 ? String(i.text ?? "") : "Error: woke early"; },
    tests: [[{ text: "after a nap", ms: 20 }, "after a nap"], [{ text: "", ms: 0 }, ""]],
  }),
  S("standard-deviation--cyberchef", "Standard Deviation", "Standard deviation of a list of numbers (population or sample).", "number", (s, i) => {
    const xs = numList(s, i.delimiter).map(Number);
    if (!xs.length || xs.some(Number.isNaN)) return "Error: enter numbers";
    if (i.type === "Sample" && xs.length < 2) return "Error: a sample needs at least two numbers";
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    return +Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - (i.type === "Sample" ? 1 : 0))).toPrecision(15);
  }, [["2 4 4 4 5 5 7 9", 2], [{ text: "1,2,3,4", delimiter: "Comma", type: "Sample" }, 1.29099444873581], [{ text: "x" }, "Error: enter numbers"]], [delimIn("Space"), { name: "type", kind: "choice", options: ["Population", "Sample"], value: "Population" }]),
  S("sum", "Sum", "Add up a list of numbers exactly (0.1 + 0.2 = 0.3).", "number", (s, i) => { const v = numList(s, i.delimiter); return v.length ? decFold(v, add) : "0"; }, [["1 2 3.5", "6.5"], [{ text: "0.1\n0.2", delimiter: "Line feed" }, "0.3"], ["-1.25 1", "-0.25"]], [delimIn("Space")]),
  S("subtract", "Subtract", "Subtract every following number from the first, exactly.", "number", (s, i) => { const v = numList(s, i.delimiter); return v.length ? decFold(v, sub) : "0"; }, [["10 3 2", "5"], [{ text: "0.3,0.1", delimiter: "Comma" }, "0.2"]], [delimIn("Space")]),
  stripper("strip-ipv4-header", "Strip IPv4 Header", "Remove the IPv4 header (its length comes from IHL) and keep the payload.", (b) => { if (b[0] >> 4 !== 4) throw new Error("not an IPv4 packet"); return (b[0] & 15) * 4; }, [
    [{ input: "450000200000400040110000c0a80001c0a800c7" + "deadbeef" }, "deadbeef"], [{ input: "6000" }, "Error: not an IPv4 packet"],
  ]),
  stripper("strip-tcpheader", "Strip TCP Header", "Remove the TCP header (its length comes from the data offset) and keep the payload.", (b) => (b[12] >> 4) * 4, [
    [{ input: "0050c0de0000000100000000501820000000000048656c6c6f", outputFormat: "UTF-8" }, "Hello"], [{ input: "0050c0de000000010000000060182000000000000204ffff" + "aa" }, "aa"],
  ]),
  stripper("strip-udpheader", "Strip UDP Header", "Remove the 8-byte UDP header and keep the payload.", () => 8, [[{ input: "0035c3500010abcd" + "0102" }, "0102"], [{ input: "0035" }, "Error: data is shorter than its header"]]),
  S("subnet-calculator", "Subnet / CIDR Calculator", "Network, broadcast, mask, host range and size for an IPv4 or IPv6 CIDR block.", "network", (s) => errOut(() => subnet(s)), [
    ["192.168.1.10/24", { address: "192.168.1.10", cidr: "192.168.1.0/24", netmask: "255.255.255.0", wildcard: "0.0.0.255", network: "192.168.1.0", broadcast: "192.168.1.255", firstHost: "192.168.1.1", lastHost: "192.168.1.254", totalAddresses: 256, usableHosts: 254, class: "C", private: true, binaryMask: "11111111.11111111.11111111.00000000" }],
    ["10.1.2.3 255.255.240.0", (o) => (o as { cidr: string; usableHosts: number }).cidr === "10.1.0.0/20" && (o as { usableHosts: number }).usableHosts === 4094],
    ["2001:db8::1/64", { address: "2001:db8::1", network: "2001:db8::/64", firstAddress: "2001:db8::", lastAddress: "2001:db8::ffff:ffff:ffff:ffff", addresses: "18446744073709551616" }],
    ["300.1.1.1/8", "Error: expected an address like 192.168.1.10/24"],
  ]),
  T({
    id: "swap-endianness", name: "Swap Endianness", summary: "Reverse the byte order within each word of the data.", group: "data",
    in: [...binIn("input", "Hex"), { name: "wordLength", kind: "number", value: 4, label: "Word length (bytes)" }, { name: "pad", kind: "bool", value: true, label: "Pad incomplete words" }, outIn("Hex")],
    run: (i) => {
      const b = read(i), n = Math.max(1, Math.floor(+i.wordLength) || 4), parts: Uint8Array[] = [];
      for (let k = 0; k < b.length; k += n) { let w = b.slice(k, k + n); if (i.pad && w.length < n) w = concat(w, new Uint8Array(n - w.length)); parts.push(w.reverse()); }
      return emit(concat(...parts), i, "swapped.bin");
    },
    tests: [[{ input: "0102030405060708" }, "0403020108070605"], [{ input: "010203" }, "00030201"], [{ input: "010203", wordLength: 2, pad: false }, "020103"]],
  }),
  T({
    id: "take-bytes", name: "Take Bytes", summary: "Keep a slice of the data: a number of bytes from a start offset.", group: "data",
    in: [...takeIn, { name: "start", kind: "number", value: 0 }, { name: "length", kind: "number", value: 5 }, { name: "eachLine", kind: "bool", label: "Apply to each line" }, outIn("UTF-8")],
    run: (i) => perLine(i, (b) => b.slice(Math.max(0, +i.start || 0), Math.max(0, +i.start || 0) + Math.max(0, +i.length || 0))),
    tests: [[{ input: "Hello World", start: 6 }, "World"], [{ input: "abcd\nefgh", start: 1, length: 2, eachLine: true }, "bc\nfg"], [{ input: "00112233", inputFormat: "Hex", start: 3, outputFormat: "Hex" }, "33"]],
  }),
  T({
    id: "take-nth-bytes", name: "Take Nth Bytes", summary: "Keep every nth byte, starting from a given byte.", group: "data",
    in: [...takeIn, { name: "n", kind: "number", value: 4, label: "Take every" }, { name: "start", kind: "number", value: 0, label: "Starting at" }, { name: "eachLine", kind: "bool", label: "Apply to each line" }, outIn("UTF-8")],
    run: (i) => perLine(i, (b) => { const n = Math.max(1, Math.floor(+i.n) || 1); return b.filter((_, k) => k >= (+i.start || 0) && (k - (+i.start || 0)) % n === 0); }),
    tests: [[{ input: "0123456789", n: 3 }, "0369"], [{ input: "abcdef\nuvwxyz", n: 2, start: 1, eachLine: true }, "bdf\nvxz"]],
  }),
  T({
    id: "translate-date-time-format", name: "Translate Date Time Format", summary: "Reformat a date/time from one format and time zone into another (date-fns format tokens).", group: "time",
    in: [{ name: "input", label: "Date/time" }, { name: "inputFormat", value: "yyyy-MM-dd HH:mm:ss", label: "Input format" }, { name: "inputZone", value: "UTC", label: "Input time zone (UTC, +05:30 or Area/City)" }, { name: "outputFormat", value: "EEEE d MMMM yyyy, HH:mm:ss xxx", label: "Output format" }, { name: "outputZone", value: "UTC", label: "Output time zone" }],
    run: (i) =>
      errOut(() => {
        const d = parse(String(i.input ?? "").trim(), String(i.inputFormat), new Date(2000, 0, 1));
        if (!isValid(d)) throw new Error("the date does not match the input format");
        const wall = wallMs(d), utc = wall - tzOffset(i.inputZone, wall) * 60000, off = tzOffset(i.outputZone, utc);
        const fmt = String(i.outputFormat).replace(/X{1,5}|x{1,5}/g, (t) => { const a = Math.abs(off), hh = String(Math.floor(a / 60)).padStart(2, "0"), mm = String(a % 60).padStart(2, "0"), sign = off < 0 ? "-" : "+"; return `'${off === 0 && t[0] === "X" ? "Z" : t.length === 1 ? sign + hh + (a % 60 ? mm : "") : t.length === 2 || t.length === 4 ? sign + hh + mm : sign + hh + ":" + mm}'`; });
        return format(asLocal(utc + off * 60000), fmt);
      }),
    tests: [
      [{ input: "2024-03-10 14:30:00" }, "Sunday 10 March 2024, 14:30:00 +00:00"],
      [{ input: "10/03/2024 2:30 PM", inputFormat: "dd/MM/yyyy h:mm a", outputFormat: "yyyy-MM-dd'T'HH:mmxxx", outputZone: "+05:30" }, "2024-03-10T20:00+05:30"],
      [{ input: "2024-07-01 12:00:00", outputZone: "America/New_York", outputFormat: "HH:mm xxx" }, "08:00 -04:00"],
      [{ input: "not a date" }, "Error: the date does not match the input format"],
    ],
  }),
  T({
    id: "unixtimestamp-to-windows-filetime", name: "UNIX Timestamp To Windows Filetime", summary: "Convert a UNIX timestamp into a Windows FILETIME (100 ns ticks since 1601).", group: "time",
    in: [{ name: "timestamp" }, { name: "units", kind: "choice", options: Object.keys(UNIT), value: "Seconds" }, { name: "format", kind: "choice", options: ["Decimal", "Hex (big endian)", "Hex (little endian)"], value: "Decimal" }],
    run: (i) => errOut(() => {
      const ft = decToTicks(String(i.timestamp ?? ""), i.units) + EPOCH_DIFF * 10_000_000n;
      if (ft < 0n) throw new Error("before 1601");
      const h = ft.toString(16).padStart(16, "0");
      return i.format === "Decimal" ? ft.toString() : i.format === "Hex (big endian)" ? h : h.match(/../g)!.reverse().join("");
    }),
    tests: [[{ timestamp: "0" }, "116444736000000000"], [{ timestamp: "1606982400000", units: "Milliseconds", format: "Hex (big endian)" }, "01d6c94a4c5e0000"], [{ timestamp: "0", format: "Hex (little endian)" }, "00803ed5deb19d01"]],
  }),
  T({
    id: "windows-filetime-to-unixtimestamp", name: "Windows Filetime To UNIX Timestamp", summary: "Convert a Windows FILETIME (100 ns ticks since 1601) into a UNIX timestamp.", group: "time",
    in: [{ name: "filetime" }, { name: "format", kind: "choice", options: ["Decimal", "Hex (big endian)", "Hex (little endian)"], value: "Decimal", label: "Input format" }, { name: "units", kind: "choice", options: Object.keys(UNIT), value: "Seconds", label: "Output units" }],
    run: (i) => errOut(() => {
      let s = String(i.filetime ?? "").trim().replace(/^0x/i, "").replace(/\s/g, "");
      if (i.format === "Hex (little endian)") s = (s.match(/../g) ?? []).reverse().join("");
      if (!(i.format === "Decimal" ? /^\d+$/ : /^[0-9a-f]+$/i).test(s)) throw new Error("not a valid filetime");
      const ticks = BigInt(i.format === "Decimal" ? s : `0x${s}`) - EPOCH_DIFF * 10_000_000n, per = UNIT[i.units] ?? UNIT.Seconds, q = ticks / per, r = ticks % per;
      return r === 0n ? q.toString() : (Number(ticks) / Number(per)).toString();
    }),
    tests: [[{ filetime: "132514560000000000" }, "1606982400"], [{ filetime: "00803ed5deb19d01", format: "Hex (little endian)", units: "Milliseconds" }, "0"], [{ filetime: "116444736015000000" }, "1.5"]],
  }),
  T({
    id: "xkcdrandom-number", name: "XKCD Random Number", summary: "The xkcd #221 random number: chosen by fair dice roll, guaranteed to be random.", group: "number",
    in: [], run: () => 4, tests: [[{}, 4]],
  }),
  T({
    id: "xpressdecompress", name: "XPRESS Decompress", summary: "Decompress Microsoft XPRESS (plain LZ77, MS-XCA) data.", group: "files",
    in: [...binIn("input", "Hex"), outIn("UTF-8")], run: (i) => errOut(() => emit(xpress(read(i)), i, "decompressed.bin")),
    tests: [[{ input: "3f000000" + hex(utf8("abcdefghijklmnopqrstuvwxyz")) }, "abcdefghijklmnopqrstuvwxyz"], [{ input: PLAIN_LZ_ABC }, "abc".repeat(100)], [{ input: "000000801800" }, "Error: match points before the start of the data"]],
  }),
  T({
    id: "xpresshuffman-decompress", name: "XPRESS Huffman Decompress", summary: "Decompress Microsoft LZ77+Huffman (MS-XCA) data.", group: "files",
    in: [...binIn("input", "Hex"), outIn("UTF-8")], run: (i) => errOut(() => emit(xpressHuffman(read(i)), i, "decompressed.bin")),
    tests: [
      // a=0, b=10, EOF(256)=11 → bits 0 10 0 10 11, packed into little-endian 16-bit words.
      [{ input: huffTable({ 97: 1, 98: 2, 256: 2 }) + "004b0000" }, "abab"],
      // x=00 y=01 EOF=10 match(len 3, 1 offset bit)=11 + bit 0 → offset 2: "xy" + "xyx".
      [{ input: huffTable({ 120: 2, 121: 2, 256: 2, 272: 2 }) + "001d0000" }, "xyxyx"],
      [{ input: huffTable({ 97: 1 }) + "00ff0000" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "yararules", name: "YARA Rules", summary: "Match data against YARA rules (text, hex and regex strings; and/or/not, counts, offsets, 'of them', filesize, uintN).", group: "dev",
    in: [...binIn("input", "UTF-8"), { name: "rules", kind: "long", value: 'rule example {\n  strings:\n    $a = "secret" nocase\n  condition:\n    $a\n}' }, { name: "showStrings", kind: "bool", value: true, label: "Show matching strings" }],
    run: (i) => errOut(() => yara(String(i.rules), read(i), !!i.showStrings)),
    tests: [
      [{ input: "A Secret plan" }, "example\n  0x2:$a: Secret"],
      [{ input: "MZ\x01\0 This program cannot be run in DOS mode", rules: "rule pe : exe { strings: $mz = { 4D 5A ?? 00 } $s = \"program\" wide ascii $t = /DOS\\s+mode/ condition: $mz at 0 and #s == 1 and $t and filesize < 1KB and uint16(0) == 0x5a4d }\nrule nope { condition: false }", showStrings: false }, "pe [exe]"],
      [{ input: "aXbXc", rules: "rule two { strings: $x = \"X\" $y = \"Q\" condition: 2 of them or #x == 2 and not $y and @x[2] == 3 }" }, "two\n  0x1:$x: X\n  0x3:$x: X"],
      [{ input: "abc", rules: "rule r { strings: $a = { 61 [1] 63 } $b = { 6? 62 } condition: all of ($a, $b) and $a in (0..1) }", showStrings: false }, "r"],
      [{ input: "x", rules: "rule bad { condition: $a at }" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "streebog", name: "Streebog", summary: "Hash data with Streebog (GOST R 34.11-2012), 256 or 512 bits.", group: "crypto",
    in: [...binIn("input"), { name: "size", kind: "choice", options: ["256", "512"], value: "256", label: "Digest bits" }],
    run: (i) => hex(streebog(read(i), i.size === "512" ? 512 : 256)),
    tests: [
      [{ input: "012345678901234567890123456789012345678901234567890123456789012" }, "9d151eefd8590b89daa6ba6cb74af9275dd051026bb149a452fd84e5e57b5500"],
      [{ input: "012345678901234567890123456789012345678901234567890123456789012", size: "512" }, "1b54d01a4af5b9d5cc3d86d68d285462b19abc2475222f35c085122be4ba1ffa00ad30f8767b3a82384c6574f024c311e2a481332b08ef7f41797891c1646f48"],
    ],
  }),
];
