import { UserError } from "@utopia/util/say";
import { file, stem, tool, utf8, type Bytes, type Tool } from "./kit";

// Character sets: decoding is the platform TextDecoder (WHATWG labels); the single-byte tables for encoding are read back from it.
const HIGH = Uint8Array.from({ length: 128 }, (_, i) => 128 + i);
const table = (label: string) => new TextDecoder(label).decode(HIGH);
const SINGLE: Record<string, string> = { "ISO-8859-1": String.fromCharCode(...HIGH), "ISO-8859-15": table("iso-8859-15"), "WINDOWS-1252": table("windows-1252"), MACROMAN: table("macintosh"), "KOI8-R": table("koi8-r"), ASCII: "�".repeat(128) };
const CJK: Record<string, string> = { SHIFT_JIS: "shift_jis", GB18030: "gb18030", BIG5: "big5", "EUC-KR": "euc-kr", "EUC-JP": "euc-jp" };
export const ENCODINGS = ["UTF-8", "UTF-16", "UTF-16LE", "UTF-16BE", ...Object.keys(SINGLE)];

export function decode(b: Uint8Array, enc: string): string {
  const t = SINGLE[enc], bom = (x: number, y: number) => b[0] === x && b[1] === y, even = (x: Uint8Array) => x.subarray(0, x.length & ~1);
  if (t) return Array.from(b, (x) => (x < 128 ? String.fromCharCode(x) : t[x - 128])).join("");
  const label = enc === "UTF-16" ? (bom(0xff, 0xfe) ? "utf-16le" : "utf-16be") : enc === "UTF-8" ? "utf-8" : enc === "UTF-16LE" ? "utf-16le" : enc === "UTF-16BE" ? "utf-16be" : CJK[enc];
  if (!label) throw new UserError("Unknown encoding {a0}", { a0: enc });
  try { return new TextDecoder(label).decode(label.startsWith("utf-16") ? even(b) : b); } catch { throw new UserError("{a0} decoding isn't available on this device", { a0: enc }); }  // error-ok: the cause adds nothing for the reader, the fixed sentence is the message
}
/** Encodes text; characters the target can't hold become "?". */
export function encode(s: string, enc: string): { data: Uint8Array; lost: number } {
  const t = SINGLE[enc];
  if (t) {
    const rev = new Map([...t].map((c, i) => [c, 128 + i])), out: number[] = [];
    let lost = 0;
    for (const c of s) { const n = c.charCodeAt(0); const v = n < 128 && c.length === 1 ? n : rev.get(c); if (v === undefined || c === "�") (out.push(63), lost++); else out.push(v); }
    return { data: Uint8Array.from(out), lost };
  }
  if (enc === "UTF-8") return { data: utf8(s), lost: 0 };
  const le = enc === "UTF-16LE", bom = enc === "UTF-16", out = new Uint8Array(s.length * 2 + (bom ? 2 : 0));
  let k = 0;
  if (bom) (out[k++] = 0xfe), (out[k++] = 0xff);
  for (let i = 0; i < s.length; i++) { const n = s.charCodeAt(i); if (le) (out[k++] = n & 255), (out[k++] = n >> 8); else (out[k++] = n >> 8), (out[k++] = n & 255); }
  return { data: out, lost: 0 };
}

const valid = (b: Uint8Array, label: string) => { try { new TextDecoder(label, { fatal: true }).decode(b); return true; } catch { return false; } };
const cyrillicShare = (b: Uint8Array) => { let c = 0, h = 0; for (const x of b) if (x >= 0x80) (h++, x >= 0xc0 && c++); return h ? c / h : 0; };

export function detect(b: Uint8Array): { encoding: string; confidence: number; bom: boolean } {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { encoding: "UTF-8", confidence: 1, bom: true };
  if (b[0] === 0xff && b[1] === 0xfe) return { encoding: "UTF-16LE", confidence: 1, bom: true };
  if (b[0] === 0xfe && b[1] === 0xff) return { encoding: "UTF-16BE", confidence: 1, bom: true };
  const n = Math.min(b.length, 4096);
  let z0 = 0, z1 = 0, high = 0, c1 = 0, multi = 0;
  for (let i = 0; i < n; i++) { if (!b[i]) i % 2 ? z1++ : z0++; if (b[i] >= 0x80) high++; if (b[i] >= 0x80 && b[i] < 0xa0) c1++; if (b[i] >= 0xc2 && b[i] < 0xf5) multi++; }
  if (z1 > n / 4 && z0 < n / 20) return { encoding: "UTF-16LE", confidence: 0.9, bom: false };
  if (z0 > n / 4 && z1 < n / 20) return { encoding: "UTF-16BE", confidence: 0.9, bom: false };
  if (!high) return { encoding: "ASCII", confidence: 1, bom: false };
  if (valid(b, "utf-8")) return { encoding: "UTF-8", confidence: multi > 3 ? 0.99 : 0.9, bom: false };
  // Western text has few high bytes, mostly lone; CJK text is mostly valid pairs.
  const cjk = high / n > 0.3 && (["SHIFT_JIS", "GB18030", "BIG5"] as const).find((e) => valid(b, CJK[e]));
  if (cjk) return { encoding: cjk, confidence: 0.7, bom: false };
  if (cyrillicShare(b) > 0.9 && high / n > 0.3) return { encoding: "KOI8-R", confidence: 0.5, bom: false };
  return { encoding: c1 ? "WINDOWS-1252" : "ISO-8859-1", confidence: 0.6, bom: false };
}

const F = { name: "file", kind: "file" as const };
const asIs = (b: Bytes) => b.data;
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const crlfFile = (b: Bytes, fix: (s: string) => string) => file(b.name, latin1(fix(decode(asIs(b), "ISO-8859-1"))), b.mime || "text/plain");

export const tools: Tool[] = [
  tool({
    id: "text.convert-charset", name: "Convert Character Encoding", summary: "Re-encode a text file, e.g. Windows-1252 or Mac Roman to UTF-8.", group: "text",
    in: [F, { name: "from", kind: "choice", options: ["auto", ...ENCODINGS, ...Object.keys(CJK)], value: "auto" }, { name: "to", kind: "choice", options: ENCODINGS, value: "UTF-8" }],
    run: (i) => {
      const b = i.file as Bytes, from = i.from === "auto" || !i.from ? detect(b.data).encoding : String(i.from), to = String(i.to ?? "UTF-8");
      const { data, lost } = encode(decode(b.data, from), to);
      if (lost) throw new UserError("{a0} character(s) can't be written in {a1}", { a0: lost, a1: to });
      return file(`${stem(b.name)}.${to.toLowerCase()}.txt`, data, "text/plain");
    },
    tests: [
      [{ file: file("a.txt", latin1("caf\xe9 \x80"), "text/plain"), from: "WINDOWS-1252", to: "UTF-8" }, file("a.utf-8.txt", "café €", "text/plain")],
      [{ file: file("r.txt", Uint8Array.of(0xf0, 0xd2, 0xc9, 0xd7, 0xc5, 0xd4)), from: "KOI8-R", to: "UTF-16" }, file("r.utf-16.txt", Uint8Array.of(0xfe, 0xff, 4, 0x1f, 4, 0x40, 4, 0x38, 4, 0x32, 4, 0x35, 4, 0x42), "text/plain")],
      [{ file: file("m.txt", "été"), from: "UTF-8", to: "MACROMAN" }, file("m.macroman.txt", Uint8Array.of(0x8e, 0x74, 0x8e), "text/plain")],
      [{ file: file("x.txt", "€"), from: "UTF-8", to: "ISO-8859-15" }, file("x.iso-8859-15.txt", Uint8Array.of(0xa4), "text/plain")],
    ],
  }),
  tool({
    id: "text.detect-charset", name: "Guess Text Charset", summary: "Guess which character encoding a text file uses.", group: "text", in: [F],
    run: (i) => detect((i.file as Bytes).data).encoding,
    tests: [[{ file: file("a", "héllo") }, "UTF-8"], [{ file: file("b", latin1("caf\xe9")) }, "ISO-8859-1"], [{ file: file("c", latin1("\x93quoted\x94 caf\xe9")) }, "WINDOWS-1252"], [{ file: file("d", "plain") }, "ASCII"]],
  }),
  tool({
    id: "text.detect-encoding", name: "Detect Text Encoding", summary: "Detect a file's character set, with confidence, BOM and a preview.", group: "text", in: [F],
    run: (i) => { const b = (i.file as Bytes).data, d = detect(b); let preview = ""; try { preview = decode(b.subarray(0, 200), d.encoding === "ASCII" ? "UTF-8" : d.encoding).replace(/^\ufeff/, "").slice(0, 80); } catch { /* no decoder on this platform */ } return { ...d, bytes: b.length, preview }; },
    tests: [
      [{ file: file("a", Uint8Array.of(0xff, 0xfe, 0x68, 0, 0x69, 0)) }, { encoding: "UTF-16LE", confidence: 1, bom: true, bytes: 6, preview: "hi" }],
      [{ file: file("b", Uint8Array.of(0x68, 0, 0x65, 0, 0x6c, 0, 0x6c, 0, 0x6f, 0)) }, { encoding: "UTF-16LE", confidence: 0.9, bom: false, bytes: 10, preview: "hello" }],
      [{ file: file("s", Uint8Array.of(0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd)) }, (o) => (o as { encoding: string }).encoding === "SHIFT_JIS"],
    ],
  }),
  tool({
    id: "text.dos2unix", name: "CRLF to LF", summary: "Convert Windows line endings (CRLF) to Unix (LF).", group: "text", in: [F],
    run: (i) => crlfFile(i.file, (s) => s.replace(/\r\n/g, "\n")),
    tests: [[{ file: file("a.txt", "a\r\nb\r\n", "text/plain") }, file("a.txt", "a\nb\n", "text/plain")], [{ file: file("b.txt", "x\ny\r", "text/plain") }, file("b.txt", "x\ny\r", "text/plain")]],
  }),
  tool({
    id: "text.unix2dos", name: "LF to CRLF", summary: "Convert Unix line endings (LF) to Windows (CRLF).", group: "text", in: [F],
    run: (i) => crlfFile(i.file, (s) => s.replace(/\r?\n/g, "\r\n")),
    tests: [[{ file: file("a.txt", "a\nb\n", "text/plain") }, file("a.txt", "a\r\nb\r\n", "text/plain")], [{ file: file("b.txt", "x\r\ny", "text/plain") }, file("b.txt", "x\r\ny", "text/plain")]],
  }),
  tool({
    id: "text.strings", name: "Printable Strings", summary: "Pull readable text runs out of any binary file.", group: "files",
    in: [F, { name: "min", label: "Minimum length", kind: "number", value: 4 }],
    run: (i) => { const min = Math.max(1, Number(i.min ?? 4)); return (decode((i.file as Bytes).data, "ISO-8859-1").match(/[\x20-\x7e\t]+/g) ?? []).filter((s) => s.length >= min).join("\n"); },
    tests: [[{ file: file("bin", Uint8Array.of(0, 1, 72, 101, 108, 108, 111, 0, 97, 98, 255, 87, 111, 114, 108, 100, 33)), min: 4 }, "Hello\nWorld!"], [{ file: file("e", Uint8Array.of(0, 1)), min: 2 }, ""]],
  }),
];

export const cp1252 = { decode: (b: Uint8Array) => decode(b, "WINDOWS-1252"), encode: (s: string) => encode(s, "WINDOWS-1252").data };
