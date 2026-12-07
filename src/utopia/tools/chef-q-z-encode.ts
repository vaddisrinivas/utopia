import { b64, hex, str, utf8, type Inputs, type Out, type Tool } from "./kit";
import { binIn, concat, DELIMS, delimIn, emit, outIn, read, T } from "./chef-q-z";

// Encodings: bases, binary formats and text representations.

export const toBig = (b: Uint8Array) => b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
export const fromBig = (n: bigint) => { const o: number[] = []; while (n > 0n) (o.unshift(Number(n & 255n)), (n >>= 8n)); return Uint8Array.from(o); };
const inBase = (b: Uint8Array, alpha: string, zeros = true) => {
  let n = toBig(b), s = "";
  const r = BigInt(alpha.length);
  while (n > 0n) (s = alpha[Number(n % r)] + s), (n /= r);
  if (zeros) for (let i = 0; i < b.length && b[i] === 0; i++) s = alpha[0] + s;
  return s;
};

const B85: Record<string, string> = {
  "Standard (Ascii85)": Array.from({ length: 85 }, (_, i) => String.fromCharCode(33 + i)).join(""),
  Z85: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#",
  "IPv6 (RFC 1924)": "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~",
};
function base85(b: Uint8Array, alpha: string, zAbbrev: boolean) {
  let s = "";
  for (let i = 0; i < b.length; i += 4) {
    const n = Math.min(4, b.length - i), chunk = new Uint8Array(4);
    chunk.set(b.subarray(i, i + n));
    let v = new DataView(chunk.buffer).getUint32(0);
    if (zAbbrev && n === 4 && v === 0) { s += "z"; continue; }
    const g: string[] = [];
    for (let k = 0; k < 5; k++) (g.unshift(alpha[v % 85]), (v = Math.floor(v / 85)));
    s += g.slice(0, n + 1).join("");
  }
  return s;
}

const b92c = (x: number) => (x === 0 ? "!" : x < 62 ? String.fromCharCode(34 + x) : String.fromCharCode(97 + x - 62));
function base92(b: Uint8Array) {
  if (!b.length) return "~";
  let bits = Array.from(b, (x) => x.toString(2).padStart(8, "0")).join(""), s = "";
  for (; bits.length >= 13; bits = bits.slice(13)) { const v = parseInt(bits.slice(0, 13), 2); s += b92c(Math.floor(v / 91)) + b92c(v % 91); }
  if (bits.length) {
    if (bits.length < 7) s += b92c(parseInt(bits.padEnd(6, "0"), 2));
    else { const v = parseInt(bits.padEnd(13, "0"), 2); s += b92c(Math.floor(v / 91)) + b92c(v % 91); }
  }
  return s;
}

const B45 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
function base45(b: Uint8Array) {
  let s = "";
  for (let i = 0; i < b.length; i += 2) {
    let v = i + 1 < b.length ? b[i] * 256 + b[i + 1] : b[i];
    const n = i + 1 < b.length ? 3 : 2;
    for (let k = 0; k < n; k++) (s += B45[v % 45]), (v = Math.floor(v / 45));
  }
  return s;
}

// Bech32 / Bech32m (BIP-173 / BIP-350).
const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const polymod = (v: number[]) => {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let c = 1;
  for (const x of v) { const top = c >>> 25; c = ((c & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((top >>> i) & 1) c ^= G[i]; }
  return c >>> 0;
};
export const regroup = (data: ArrayLike<number>, from: number, to: number, pad: boolean) => {
  let acc = 0, bits = 0;
  const out: number[] = [], max = (1 << to) - 1;
  for (const v of Array.from(data)) { acc = (acc << from) | v; bits += from; while (bits >= to) (bits -= to), out.push((acc >> bits) & max); }
  if (pad && bits) out.push((acc << (to - bits)) & max);
  return out;
};
function bech32(hrp: string, data: number[], m: boolean) {
  const h = hrp.toLowerCase(), exp = [...[...h].map((c) => c.charCodeAt(0) >> 5), 0, ...[...h].map((c) => c.charCodeAt(0) & 31)];
  const pm = polymod([...exp, ...data, 0, 0, 0, 0, 0, 0]) ^ (m ? 0x2bc830a3 : 1);
  return `${h}1${[...data, ...Array.from({ length: 6 }, (_, i) => (pm >>> (5 * (5 - i))) & 31)].map((x) => BECH[x]).join("")}`;
}

const BCD: Record<string, number[]> = {
  "8421": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], "7421": [0, 1, 2, 3, 4, 5, 6, 8, 9, 10], "Aiken (2421)": [0, 1, 2, 3, 4, 11, 12, 13, 14, 15], "Excess-3": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "4221": [0, 1, 2, 3, 8, 7, 12, 13, 14, 15],
};

// MessagePack encoder.
function msgpack(v: unknown): Uint8Array {
  const out: number[] = [], u = (n: number | bigint, bytes: number) => { for (let i = bytes - 1; i >= 0; i--) out.push(Number((BigInt(n) >> BigInt(i * 8)) & 255n)); };
  const len = (n: number, fix: number, fixMax: number, c16: number, c32: number) => (n < fixMax ? out.push(fix | n) : n < 0x10000 ? (out.push(c16), u(n, 2)) : (out.push(c32), u(n, 4)));
  const go = (x: unknown): void => {
    if (x === null || x === undefined) out.push(0xc0);
    else if (typeof x === "boolean") out.push(x ? 0xc3 : 0xc2);
    else if (typeof x === "number") {
      if (Number.isInteger(x) && Math.abs(x) <= Number.MAX_SAFE_INTEGER) {
        if (x >= 0) x < 128 ? out.push(x) : x < 256 ? (out.push(0xcc), u(x, 1)) : x < 65536 ? (out.push(0xcd), u(x, 2)) : x < 2 ** 32 ? (out.push(0xce), u(x, 4)) : (out.push(0xcf), u(x, 8));
        else x >= -32 ? out.push(x & 0xff) : x >= -128 ? (out.push(0xd0), u(x & 0xff, 1)) : x >= -32768 ? (out.push(0xd1), u(x & 0xffff, 2)) : x >= -(2 ** 31) ? (out.push(0xd2), u(x >>> 0, 4)) : (out.push(0xd3), u(BigInt.asUintN(64, BigInt(x)), 8));
      } else { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, x); out.push(0xcb, ...new Uint8Array(d.buffer)); }
    } else if (typeof x === "string") { const b = utf8(x); b.length < 32 ? out.push(0xa0 | b.length) : b.length < 256 ? (out.push(0xd9), u(b.length, 1)) : b.length < 65536 ? (out.push(0xda), u(b.length, 2)) : (out.push(0xdb), u(b.length, 4)); out.push(...b); }
    else if (Array.isArray(x)) (len(x.length, 0x90, 16, 0xdc, 0xdd), x.forEach(go));
    else { const e = Object.entries(x as object); len(e.length, 0x80, 16, 0xde, 0xdf); for (const [k, val] of e) (go(k), go(val)); }
  };
  go(v);
  return Uint8Array.from(out);
}

// Punycode (RFC 3492).
function punyEncode(input: string) {
  const cs = [...input].map((c) => c.codePointAt(0)!), adapt = (d: number, n: number, first: boolean) => { d = first ? Math.floor(d / 700) : d >> 1; d += Math.floor(d / n); let k = 0; for (; d > 455; k += 36) d = Math.floor(d / 35); return k + Math.floor((36 * d) / (d + 38)); };
  const digit = (d: number) => String.fromCharCode(d + 22 + 75 * +(d < 26));
  let out = cs.filter((c) => c < 128).map((c) => String.fromCharCode(c)).join(""), n = 128, delta = 0, bias = 72, h = out.length;
  const b = h;
  if (b) out += "-";
  while (h < cs.length) {
    const m = Math.min(...cs.filter((c) => c >= n));
    delta += (m - n) * (h + 1);
    n = m;
    for (const c of cs) {
      if (c < n) delta++;
      if (c === n) {
        let q = delta;
        for (let k = 36; ; k += 36) { const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias; if (q < t) break; out += digit(t + ((q - t) % (36 - t))); q = Math.floor((q - t) / (36 - t)); }
        out += digit(q);
        bias = adapt(delta, h + 1, h === b);
        delta = 0;
        h++;
      }
    }
    delta++;
    n++;
  }
  return out;
}

// Rison: compact URI-friendly JSON.
const NOT_ID = " '!:(),*@$", isId = (s: string) => s !== "" && ![...s].some((c) => NOT_ID.includes(c) || /\s/.test(c)) && !/^[-\d]/.test(s);
export function risonEncode(v: unknown): string {
  if (v === null || v === undefined) return "!n";
  if (v === true) return "!t";
  if (v === false) return "!f";
  if (typeof v === "number") return String(v).replace("e+", "e");
  if (typeof v === "string") return isId(v) ? v : `'${v.replace(/[!']/g, "!$&")}'`;
  if (Array.isArray(v)) return `!(${v.map(risonEncode).join(",")})`;
  return `(${Object.keys(v as object).sort().map((k) => `${risonEncode(k)}:${risonEncode((v as Record<string, unknown>)[k])}`).join(",")})`;
}
export function risonDecode(s: string): unknown {
  let i = 0;
  const fail = (m: string) => { throw new Error(`${m} at ${i}`); };
  const value = (): unknown => {
    const c = s[i];
    if (c === "(") {
      i++;
      const o: Record<string, unknown> = {};
      while (s[i] !== ")") { if (i >= s.length) fail("unclosed object"); const k = String(value()); if (s[i++] !== ":") fail("expected :"); o[k] = value(); if (s[i] === ",") i++; }
      i++;
      return o;
    }
    if (c === "!") {
      const n = s[i + 1];
      i += 2;
      if (n === "t") return true;
      if (n === "f") return false;
      if (n === "n") return null;
      if (n === "(") { const a: unknown[] = []; while (s[i] !== ")") { if (i >= s.length) fail("unclosed array"); a.push(value()); if (s[i] === ",") i++; } i++; return a; }
      fail("bad ! escape");
    }
    if (c === "'") {
      let o = "";
      for (i++; s[i] !== "'"; i++) { if (i >= s.length) fail("unclosed string"); if (s[i] === "!") i++; o += s[i]; }
      i++;
      return o;
    }
    const m = /^-?\d+(?:\.\d+)?(?:e-?\d+)?/.exec(s.slice(i));
    if (m) return (i += m[0].length), Number(m[0].replace("e", "e+").replace("e+-", "e-"));
    let j = i;
    while (j < s.length && !NOT_ID.includes(s[j])) j++;
    if (j === i) fail("unexpected character");
    return s.slice(i, (i = j));
  };
  const v = value();
  if (i < s.length) fail("trailing characters");
  return v;
}

// Single-byte code pages: characters for bytes 0x80–0xFF (0x00–0x7F are ASCII).
const L1 = Array.from({ length: 128 }, (_, i) => String.fromCharCode(128 + i)).join("");
const PAGES: Record<string, string> = {
  "ISO-8859-1": L1,
  "Windows-1252": "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ" + L1.slice(32),
  "ISO-8859-15": [...L1].map((c, i) => ({ 36: "€", 38: "Š", 40: "š", 52: "Ž", 56: "ž", 60: "Œ", 61: "œ", 62: "Ÿ" })[i] ?? c).join(""),
  "Windows-1251": "ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\x98™љ›њќћџ\xa0ЎўЈ¤Ґ¦§Ё©Є«¬\xad®Ї°±Ііґµ¶·ё№є»јЅѕї" + Array.from({ length: 64 }, (_, i) => String.fromCharCode(0x410 + i)).join(""),
  "KOI8-R": "─│┌┐└┘├┤┬┴┼▀▄█▌▐░▒▓⌠■∙√≈≤≥\xa0⌡°²·÷═║╒ё╓╔╕╖╗╘╙╚╛╜╝╞╟╠╡Ё╢╣╤╥╦╧╨╩╪╫╬©юабцдефгхийклмнопярстужвьызшэщчъЮАБЦДЕФГХИЙКЛМНОПЯРСТУЖВЬЫЗШЭЩЧЪ",
  "CP437": "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\xa0",
};
const units = (b: Uint8Array, size: 2 | 4, le: boolean) => { const d = new DataView(b.buffer, b.byteOffset, b.length - (b.length % size)), o: number[] = []; for (let i = 0; i + size <= d.byteLength; i += size) o.push(size === 2 ? d.getUint16(i, le) : d.getUint32(i, le)); return o; };
const DECODERS: Record<string, (b: Uint8Array) => string> = {
  "UTF-8": (b) => new TextDecoder().decode(b),
  "UTF-16LE": (b) => String.fromCharCode(...units(b, 2, true)),
  "UTF-16BE": (b) => String.fromCharCode(...units(b, 2, false)),
  "UTF-32LE": (b) => units(b, 4, true).map((c) => (c < 0x110000 ? String.fromCodePoint(c) : "�")).join(""),
  "UTF-32BE": (b) => units(b, 4, false).map((c) => (c < 0x110000 ? String.fromCodePoint(c) : "�")).join(""),
  ...Object.fromEntries(Object.entries(PAGES).map(([k, p]) => [k, (b: Uint8Array) => Array.from(b, (x) => (x < 128 ? String.fromCharCode(x) : p[x - 128])).join("")])),
};
const ENCODERS: Record<string, (s: string) => Uint8Array> = {
  "UTF-8": utf8,
  "UTF-16LE": (s) => Uint8Array.from(Array.from(s, (c) => c.charCodeAt(0)).flatMap((u) => [u & 255, u >> 8])),
  "UTF-16BE": (s) => Uint8Array.from(Array.from(s, (c) => c.charCodeAt(0)).flatMap((u) => [u >> 8, u & 255])),
  "UTF-32LE": (s) => Uint8Array.from([...s].flatMap((c) => { const n = c.codePointAt(0)!; return [n & 255, (n >> 8) & 255, (n >> 16) & 255, 0]; })),
  "UTF-32BE": (s) => Uint8Array.from([...s].flatMap((c) => { const n = c.codePointAt(0)!; return [0, (n >> 16) & 255, (n >> 8) & 255, n & 255]; })),
  ...Object.fromEntries(Object.entries(PAGES).map(([k, p]) => [k, (s: string) => Uint8Array.from([...s], (c) => (c.charCodeAt(0) < 128 ? c.charCodeAt(0) : p.includes(c) ? 128 + p.indexOf(c) : 63))])),
};

const nums = (s: string) => String(s ?? "").split(/[\s,;]+/).filter(Boolean);
const shortFloat = (x: number) => { for (let p = 1; p < 10; p++) { const t = Number(x.toPrecision(p)); if (Math.fround(t) === x) return String(t); } return String(x); };
const ENTITY: Record<number, string> = { 34: "quot", 38: "amp", 39: "apos", 60: "lt", 62: "gt", 8364: "euro", 8230: "hellip", 8211: "ndash", 8212: "mdash", 8216: "lsquo", 8217: "rsquo", 8218: "sbquo", 8220: "ldquo", 8221: "rdquo", 8226: "bull", 8482: "trade", 8224: "dagger", 8240: "permil" };
"nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml"
  .split(" ").forEach((n, i) => (ENTITY[160 + i] = n));

const bytesTool = (id: string, name: string, summary: string, fn: (b: Uint8Array, i: Inputs) => Out, tests: Tool["tests"], extra: Tool["in"] = []) =>
  T({ id, name, summary, group: "encode", in: [...binIn("input", "UTF-8"), ...extra], run: (i) => fn(read(i), i), tests });
const dl = (i: Inputs, k = "delimiter") => DELIMS[i[k]] ?? " ";

export const tools: Tool[] = [
  T({
    id: "rison-encode", name: "Rison Encode", summary: "Turn JSON into Rison, the compact URL-friendly JSON form.", group: "encode",
    in: [{ name: "json", kind: "long", label: "JSON" }, { name: "variant", kind: "choice", options: ["Rison", "O-Rison (object)", "A-Rison (array)"], value: "Rison" }],
    run: (i) => { const v = JSON.parse(String(i.json || "null")), r = risonEncode(v); return i.variant?.startsWith("O") && r.startsWith("(") ? r.slice(1, -1) : i.variant?.startsWith("A") && r.startsWith("!(") ? r.slice(2, -1) : r; },
    tests: [
      [{ json: '{"b":"foo","a":0,"c":"23skidoo","d":"can\'t","e":[1,true,null,""]}' }, "(a:0,b:foo,c:'23skidoo',d:'can!'t',e:!(1,!t,!n,''))"],
      [{ json: '{"a":1,"b":"x y"}', variant: "O-Rison (object)" }, "a:1,b:'x y'"],
    ],
  }),
  T({
    id: "rison-decode", name: "Rison Decode", summary: "Turn Rison back into JSON.", group: "encode",
    in: [{ name: "rison", kind: "long" }, { name: "variant", kind: "choice", options: ["Rison", "O-Rison (object)", "A-Rison (array)"], value: "Rison" }],
    run: (i) => { const s = String(i.rison ?? "").trim(); try { return JSON.stringify(risonDecode(i.variant?.startsWith("O") ? `(${s})` : i.variant?.startsWith("A") ? `!(${s})` : s)); } catch (e) { return `Error: ${(e as Error).message}`; } },
    tests: [
      [{ rison: "(a:0,b:foo,c:'23skidoo',d:'can!'t',e:!(1.5,!t,!n,''),f:-2e3)" }, '{"a":0,"b":"foo","c":"23skidoo","d":"can\'t","e":[1.5,true,null,""],"f":-2000}'],
      [{ rison: "1,two", variant: "A-Rison (array)" }, '[1,"two"]'],
      [{ rison: "(a:" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  bytesTool("show-base64-offsets", "Show Base64 Offsets", "Show how data looks in Base64 at each of the three byte offsets, for searching inside encoded blobs.", (b) => {
    if (!b.length) return "";
    return [0, 1, 2].map((o) => { const e = b64(concat(new Uint8Array(o), b)); return `Offset ${o}: ${e.slice(Math.ceil((o * 8) / 6), Math.floor(((o + b.length) * 8) / 6))}`; }).join("\n");
  }, [[{ input: "Hello" }, "Offset 0: SGVsbG\nOffset 1: hlbGxv\nOffset 2: IZWxsb"], [{ input: "" }, ""]]),
  T({
    id: "text-encoding-brute-force", name: "Text Encoding Brute Force", summary: "Decode bytes with every common character encoding (or encode text with each) to spot the right one.", group: "encode",
    in: [{ name: "input", kind: "long" }, { name: "mode", kind: "choice", options: ["Decode", "Encode"], value: "Decode" }, { name: "inputFormat", kind: "choice", options: ["Hex", "Base64", "Latin-1"], value: "Hex", label: "Input format (decode)" }],
    run: (i) => {
      if (i.mode === "Encode") return Object.fromEntries(Object.entries(ENCODERS).map(([k, f]) => [k, hex(f(String(i.input ?? "")))]));
      const b = read(i);
      return Object.fromEntries(Object.entries(DECODERS).map(([k, f]) => [k, f(b)]));
    },
    tests: [
      [{ input: "c3a9" }, { "UTF-8": "é", "UTF-16LE": "꧃", "UTF-16BE": "쎩", "UTF-32LE": "", "UTF-32BE": "", "ISO-8859-1": "Ã©", "Windows-1252": "Ã©", "ISO-8859-15": "Ã©", "Windows-1251": "Г©", "KOI8-R": "ц╘", CP437: "├⌐" }],
      [{ input: "é€", mode: "Encode" }, { "UTF-8": "c3a9e282ac", "UTF-16LE": "e900ac20", "UTF-16BE": "00e920ac", "UTF-32LE": "e9000000ac200000", "UTF-32BE": "000000e9000020ac", "ISO-8859-1": "e93f", "Windows-1252": "e980", "ISO-8859-15": "e9a4", "Windows-1251": "3f88", "KOI8-R": "3f3f", CP437: "823f" }],
      // Every code page maps all 128 high bytes to distinct characters, so decoding then encoding round-trips.
      [{ input: hex(Uint8Array.from({ length: 128 }, (_, k) => 128 + k)) }, (o) => Object.entries(PAGES).every(([k, p]) => p.length === 128 && new Set(p).size === 128 && (o as Record<string, string>)[k] === p && hex(ENCODERS[k](p)) === hex(Uint8Array.from({ length: 128 }, (_, n) => 128 + n)))],
    ],
  }),
  T({
    id: "text-integer-converter", name: "Text Integer Converter", summary: "Read text's bytes as one big integer, or turn an integer back into text.", group: "encode",
    in: [{ name: "input", kind: "long" }, { name: "mode", kind: "choice", options: ["Text to integer", "Integer to text"], value: "Text to integer" }],
    run: (i) => { try { return i.mode === "Integer to text" ? str(fromBig(BigInt(String(i.input ?? "0").trim()))) : toBig(utf8(String(i.input ?? ""))).toString(); } catch { return "Error: not a whole number"; } },
    tests: [[{ input: "Hi" }, "18537"], [{ input: "18537", mode: "Integer to text" }, "Hi"], [{ input: "1.5", mode: "Integer to text" }, "Error: not a whole number"]],
  }),
  T({
    id: "to-base", name: "To Base", summary: "Write a decimal number in another base (2–36).", group: "number",
    in: [{ name: "number" }, { name: "radix", kind: "number", value: 16 }],
    run: (i) => {
      const r = Number(i.radix), s = String(i.number ?? "").trim();
      if (!(r >= 2 && r <= 36)) return "Error: radix must be 2–36";
      if (/^-?\d+$/.test(s)) return BigInt(s).toString(r);
      const n = Number(s);
      return Number.isFinite(n) ? n.toString(r) : "Error: not a number";
    },
    tests: [[{ number: "255" }, "ff"], [{ number: "-10", radix: 2 }, "-1010"], [{ number: "123456789012345678901234567890", radix: 36 }, "byw97um9s91dlz68tsi"], [{ number: "0.5", radix: 2 }, "0.1"]],
  }),
  bytesTool("to-base45", "To Base45", "Encode data as Base45 (RFC 9285, used in QR codes).", (b) => base45(b), [[{ input: "AB" }, "BB8"], [{ input: "Hello!!" }, "%69 VD92EX0"], [{ input: "base-45" }, "UJCLQE7W581"]]),
  bytesTool("to-base58", "To Base58", "Encode data as Base58 (Bitcoin or Ripple alphabet).", (b, i) => inBase(b, i.alphabet === "Ripple" ? "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz" : "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"), [
    [{ input: "Hello World!" }, "2NEpo7TZRRrLZSi2U"], [{ input: "0000ff", inputFormat: "Hex" }, "115Q"], [{ input: "Hello World!", alphabet: "Ripple" }, "p4NFofTZRRiLZS5p7"],
  ], [{ name: "alphabet", kind: "choice", options: ["Bitcoin", "Ripple"], value: "Bitcoin" }]),
  bytesTool("to-base62", "To Base62", "Encode data as a Base62 number (0-9, A-Z, a-z).", (b, i) => inBase(b, String(i.alphabet), false) || "0", [
    [{ input: "ff", inputFormat: "Hex" }, "47"], [{ input: "0100", inputFormat: "Hex" }, "48"], [{ input: "Hello" }, "5TP3P3v"],
  ], [{ name: "alphabet", value: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz" }]),
  bytesTool("to-base85", "To Base85", "Encode data as Base85 (Ascii85, Z85 or RFC 1924).", (b, i) => {
    const std = !i.alphabet || i.alphabet.startsWith("Standard"), s = base85(b, B85[i.alphabet] ?? B85["Standard (Ascii85)"], std);
    return std && i.delimiters ? `<~${s}~>` : s;
  }, [
    [{ input: "Man sure." }, "9jqo^F*2M7/c"], [{ input: "864FD26FB559F75B", inputFormat: "Hex", alphabet: "Z85" }, "HelloWorld"], [{ input: "0000000001", inputFormat: "Hex", delimiters: true }, "<~z!<~>"],
  ], [{ name: "alphabet", kind: "choice", options: Object.keys(B85), value: "Standard (Ascii85)" }, { name: "delimiters", kind: "bool", label: "Wrap in <~ ~>" }]),
  bytesTool("to-base92", "To Base92", "Encode data as Base92.", (b) => base92(b), [[{ input: "a" }, "D,"], [{ input: "" }, "~"], [{ input: "hello world" }, "Fc_$aOTdKnsM*k"]]),
  T({
    id: "to-bcd", name: "To BCD", summary: "Encode a decimal number as binary-coded decimal (8421, 7421, Aiken, Excess-3, 4221).", group: "number",
    in: [{ name: "number" }, { name: "scheme", kind: "choice", options: Object.keys(BCD), value: "8421" }, { name: "packed", kind: "bool", value: true, label: "Packed (two digits per byte)" }, { name: "signed", kind: "bool", label: "Add sign nibble" }, { name: "output", kind: "choice", options: ["Nibbles", "Bytes", "Hex"], value: "Nibbles" }],
    run: (i) => {
      const s = String(i.number ?? "").trim();
      if (!/^[+-]?\d+$/.test(s)) return "Error: enter a whole decimal number";
      const nib = [...s.replace(/^[+-]/, "")].map((d) => BCD[i.scheme]?.[+d] ?? +d);
      if (i.signed) nib.push(s.startsWith("-") ? 0xd : 0xc);
      const all = i.packed ? (nib.length % 2 ? [0, ...nib] : nib) : nib.flatMap((n) => [0, n]);
      if (i.output === "Hex") return all.map((n) => n.toString(16)).join("").replace(/(..)(?!$)/g, "$1 ");
      const bits = all.map((n) => n.toString(2).padStart(4, "0"));
      return i.output === "Bytes" ? bits.join("").replace(/(.{8})(?!$)/g, "$1 ") : bits.join(" ");
    },
    tests: [
      [{ number: "1234" }, "0001 0010 0011 0100"], [{ number: "-12", signed: true, output: "Hex" }, "01 2d"], [{ number: "59", scheme: "Excess-3", packed: false, output: "Bytes" }, "00001000 00001100"], [{ number: "1.5" }, "Error: enter a whole decimal number"],
    ],
  }),
  T({
    id: "to-bech32", name: "To Bech32", summary: "Encode data as a Bech32 or Bech32m string with a human-readable prefix (optionally a SegWit address).", group: "encode",
    in: [...binIn("input", "Hex"), { name: "prefix", value: "bc", label: "Human-readable part" }, { name: "encoding", kind: "choice", options: ["Bech32", "Bech32m"], value: "Bech32" }, { name: "witnessVersion", kind: "choice", options: ["None", ...Array.from({ length: 17 }, (_, n) => String(n))], value: "None", label: "SegWit version" }],
    run: (i) => {
      const hrp = String(i.prefix ?? "");
      if (!/^[\x21-\x7e]{1,83}$/.test(hrp)) return "Error: prefix must be 1–83 printable ASCII characters";
      const data = regroup(read(i), 8, 5, true);
      if (i.witnessVersion !== "None" && i.witnessVersion !== undefined) data.unshift(+i.witnessVersion);
      return bech32(hrp, data, i.encoding === "Bech32m");
    },
    tests: [
      [{ input: "", prefix: "a" }, "a12uel5l"], [{ input: "", prefix: "a", encoding: "Bech32m" }, "a1lqfn3a"],
      [{ input: "751e76e8199196d454941c45d1b3a323f1433bd6", witnessVersion: "0" }, "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"],
    ],
  }),
  bytesTool("to-binary", "To Binary", "Write each byte as binary digits.", (b, i) => Array.from(b, (x) => x.toString(2).padStart(Number(i.byteLength) || 8, "0")).join(dl(i)), [
    [{ input: "Hi" }, "01001000 01101001"], [{ input: "0a", inputFormat: "Hex", delimiter: "Comma", byteLength: 4 }, "1010"],
  ], [delimIn(), { name: "byteLength", kind: "number", value: 8, label: "Pad to bits" }]),
  bytesTool("to-decimal", "To Decimal", "Write each byte as a decimal number.", (b, i) => Array.from(b, (x) => (i.signed && x > 127 ? x - 256 : x)).join(dl(i)), [
    [{ input: "Hi" }, "72 105"], [{ input: "ff01", inputFormat: "Hex", signed: true, delimiter: "Comma" }, "-1,1"],
  ], [delimIn(), { name: "signed", kind: "bool", label: "Signed bytes" }]),
  bytesTool("to-octal", "To Octal", "Write each byte as an octal number.", (b, i) => Array.from(b, (x) => x.toString(8)).join(dl(i)), [[{ input: "Hi!" }, "110 151 41"], [{ input: "ff00", inputFormat: "Hex", delimiter: "Comma" }, "377,0"]], [delimIn()]),
  T({
    id: "to-charcode", name: "To Charcode", summary: "Write each character's Unicode code in a chosen base.", group: "encode",
    in: [{ name: "text", kind: "long" }, delimIn(), { name: "base", kind: "number", value: 16 }],
    run: (i) => [...String(i.text ?? "")].map((c) => c.codePointAt(0)!.toString(Number(i.base) || 16)).join(dl(i)),
    tests: [[{ text: "Hi😀" }, "48 69 1f600"], [{ text: "AB", base: 10, delimiter: "Comma" }, "65,66"]],
  }),
  T({
    id: "to-cobs", name: "To COBS", summary: "Encode data with Consistent Overhead Byte Stuffing so it contains no zero bytes.", group: "encode",
    in: [...binIn("input", "Hex"), outIn("Hex")],
    run: (i) => {
      const b = read(i), out: number[] = [0];
      let code = 1, at = 0;
      for (const x of b) {
        if (x) (out.push(x), code++);
        if (!x || code === 0xff) (out[at] = code), (code = 1), (at = out.length), out.push(0);
      }
      out[at] = code;
      return emit(Uint8Array.from(out), i, "cobs.bin");
    },
    tests: [[{ input: "00" }, "0101"], [{ input: "11220033" }, "0311220233"], [{ input: "" }, "01"], [{ input: "11002200" }, "0211022201"]],
  }),
  T({
    id: "to-float", name: "To Float", summary: "Read bytes as IEEE 754 floating-point numbers (32- or 64-bit, either byte order).", group: "number",
    in: [...binIn("input", "Hex"), { name: "endianness", kind: "choice", options: ["Big Endian", "Little Endian"], value: "Big Endian" }, { name: "size", kind: "choice", options: ["Float (4 bytes)", "Double (8 bytes)"], value: "Float (4 bytes)" }, delimIn()],
    run: (i) => {
      const b = read(i), n = i.size?.startsWith("Double") ? 8 : 4, le = i.endianness === "Little Endian";
      if (b.length % n) return `Error: need a multiple of ${n} bytes`;
      const d = new DataView(b.buffer, b.byteOffset, b.length);
      return Array.from({ length: b.length / n }, (_, k) => (n === 4 ? shortFloat(d.getFloat32(k * 4, le)) : String(d.getFloat64(k * 8, le)))).join(dl(i));
    },
    tests: [[{ input: "3f800000 40490fdb" }, "1 3.1415927"], [{ input: "000000000000f03f", size: "Double (8 bytes)", endianness: "Little Endian" }, "1"], [{ input: "0001" }, "Error: need a multiple of 4 bytes"]],
  }),
  bytesTool("to-hex-content", "To Hex Content", "Write data as Snort-style content: printable text with |hex| for the other bytes.", (b, i) => {
    let out = "", run: number[] = [];
    const flush = () => { if (run.length) out += `|${run.map((x) => x.toString(16).padStart(2, "0")).join(i.spaces ? " " : "")}|`; run = []; };
    for (const x of b) {
      const special = i.convert === "All chars" || x < 0x20 || x > 0x7e || x === 0x7c || (i.convert === "Only special chars including spaces" && x === 0x20);
      if (special) run.push(x); else (flush(), (out += String.fromCharCode(x)));
    }
    flush();
    return out;
  }, [
    [{ input: "foo\0\x01bar" }, "foo|0001|bar"], [{ input: "a b", convert: "All chars", spaces: true }, "|61 20 62|"], [{ input: "a b|", convert: "Only special chars including spaces" }, "a|20|b|7c|"],
  ], [{ name: "convert", kind: "choice", options: ["Only special chars", "Only special chars including spaces", "All chars"], value: "Only special chars" }, { name: "spaces", kind: "bool", label: "Spaces between bytes" }]),
  T({
    id: "to-htmlentity", name: "To HTML Entity", summary: "Escape characters as HTML entities (named, decimal or hex).", group: "encode",
    in: [{ name: "text", kind: "long" }, { name: "all", kind: "bool", label: "Convert all characters" }, { name: "format", kind: "choice", options: ["Named entities", "Numeric entities", "Hex entities"], value: "Named entities" }],
    run: (i) => [...String(i.text ?? "")].map((c) => {
      const n = c.codePointAt(0)!;
      if (!i.all && n < 128 && !`&<>"'`.includes(c)) return c;
      return i.format === "Named entities" && ENTITY[n] ? `&${ENTITY[n]};` : i.format === "Hex entities" ? `&#x${n.toString(16)};` : `&#${n};`;
    }).join(""),
    tests: [[{ text: `<a href="x">Café © 😀</a>` }, "&lt;a href=&quot;x&quot;&gt;Caf&eacute; &copy; &#128512;&lt;/a&gt;"], [{ text: "A<", all: true, format: "Hex entities" }, "&#x41;&#x3c;"]],
  }),
  T({
    id: "to-message-pack", name: "To MessagePack", summary: "Encode JSON as MessagePack binary.", group: "encode",
    in: [{ name: "json", kind: "long", label: "JSON" }, outIn("Hex")],
    run: (i) => { try { return emit(msgpack(JSON.parse(String(i.json))), i, "data.msgpack"); } catch (e) { return `Error: ${(e as Error).message}`; } },
    tests: [
      [{ json: '{"a":1}' }, "81a16101"], [{ json: '[1,-1,"x",true,null,1.5,300,-200,70000]' }, "9901ffa178c3c0cb3ff8000000000000cd012cd1ff38ce00011170"],
      [{ json: '"' + "x".repeat(40) + '"' }, "d928" + "78".repeat(40)],
    ],
  }),
  bytesTool("to-modhex", "To Modhex", "Encode data as YubiKey modhex (cbdefghijklnrtuv).", (b, i) => Array.from(b, (x) => "cbdefghijklnrtuv"[x >> 4] + "cbdefghijklnrtuv"[x & 15]).join(dl(i)), [
    [{ input: "test" }, "ifhgieif"], [{ input: "00ff", inputFormat: "Hex", delimiter: "Space" }, "cc vv"],
  ], [delimIn("None")]),
  T({
    id: "to-punycode", name: "To Punycode", summary: "Encode Unicode text or domain names as Punycode (xn--…).", group: "encode",
    in: [{ name: "text" }, { name: "idn", kind: "bool", value: true, label: "Internationalised domain name (xn-- per label)" }],
    run: (i) => { const s = String(i.text ?? ""); return i.idn ? s.split(".").map((l) => (/[^\x00-\x7f]/.test(l) ? `xn--${punyEncode(l.toLowerCase())}` : l)).join(".") : punyEncode(s); },
    tests: [[{ text: "münchen", idn: false }, "mnchen-3ya"], [{ text: "bücher.example" }, "xn--bcher-kva.example"], [{ text: "例え.jp" }, "xn--r8jz45g.jp"], [{ text: "abc", idn: false }, "abc-"]],
  }),
  T({
    id: "var-int-encode", name: "VarInt Encode", summary: "Encode whole numbers as variable-length integers (LEB128 / protobuf varint).", group: "encode",
    in: [{ name: "numbers", hint: "one or more, separated by spaces" }, { name: "zigzag", kind: "bool", label: "ZigZag (signed)" }, outIn("Hex")],
    run: (i) => {
      try {
        const out: number[] = [];
        for (const t of nums(i.numbers)) {
          let n = BigInt(t);
          if (i.zigzag) n = n < 0n ? -2n * n - 1n : 2n * n;
          if (n < 0n) return "Error: negative numbers need ZigZag";
          do { const b = Number(n & 127n); n >>= 7n; out.push(n ? b | 128 : b); } while (n);
        }
        return emit(Uint8Array.from(out), i, "varint.bin");
      } catch { return "Error: whole numbers only"; }
    },
    tests: [[{ numbers: "300" }, "ac02"], [{ numbers: "1 18446744073709551615" }, "01ffffffffffffffffff01"], [{ numbers: "-1 1", zigzag: true }, "0102"], [{ numbers: "-5" }, "Error: negative numbers need ZigZag"]],
  }),
  T({
    id: "var-int-decode", name: "VarInt Decode", summary: "Decode variable-length integers (LEB128 / protobuf varint) back to numbers.", group: "encode",
    in: [...binIn("input", "Hex"), { name: "zigzag", kind: "bool", label: "ZigZag (signed)" }],
    run: (i) => {
      const out: string[] = [];
      let n = 0n, shift = 0n, open = false;
      for (const b of read(i)) {
        n |= BigInt(b & 127) << shift;
        shift += 7n;
        open = !!(b & 128);
        if (!open) (out.push(String(i.zigzag ? (n & 1n ? -(n >> 1n) - 1n : n >> 1n) : n)), (n = 0n), (shift = 0n));
      }
      return open ? "Error: last varint is cut short" : out.join("\n");
    },
    tests: [[{ input: "ac02 01" }, "300\n1"], [{ input: "ffffffffffffffffff01" }, "18446744073709551615"], [{ input: "0102", zigzag: true }, "-1\n1"], [{ input: "ac" }, "Error: last varint is cut short"]],
  }),
];
