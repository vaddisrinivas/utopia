import RisonEncode from "cyberchef/src/core/operations/RisonEncode.mjs";
import RisonDecode from "cyberchef/src/core/operations/RisonDecode.mjs";
import ShowBase64Offsets from "cyberchef/src/core/operations/ShowBase64Offsets.mjs";
import TextEncodingBruteForce from "cyberchef/src/core/operations/TextEncodingBruteForce.mjs";
import TextIntegerConverter from "cyberchef/src/core/operations/TextIntegerConverter.mjs";
import ToBase from "cyberchef/src/core/operations/ToBase.mjs";
import ToBase45 from "cyberchef/src/core/operations/ToBase45.mjs";
import ToBase58 from "cyberchef/src/core/operations/ToBase58.mjs";
import ToBase62 from "cyberchef/src/core/operations/ToBase62.mjs";
import ToBase85 from "cyberchef/src/core/operations/ToBase85.mjs";
import ToBase92 from "cyberchef/src/core/operations/ToBase92.mjs";
import ToBCD from "cyberchef/src/core/operations/ToBCD.mjs";
import ToBech32 from "cyberchef/src/core/operations/ToBech32.mjs";
import ToBinary from "cyberchef/src/core/operations/ToBinary.mjs";
import ToDecimal from "cyberchef/src/core/operations/ToDecimal.mjs";
import ToOctal from "cyberchef/src/core/operations/ToOctal.mjs";
import ToCharcode from "cyberchef/src/core/operations/ToCharcode.mjs";
import ToCOBS from "cyberchef/src/core/operations/ToCOBS.mjs";
import ToFloat from "cyberchef/src/core/operations/ToFloat.mjs";
import ToHexContent from "cyberchef/src/core/operations/ToHexContent.mjs";
import ToHTMLEntity from "cyberchef/src/core/operations/ToHTMLEntity.mjs";
import ToMessagePack from "cyberchef/src/core/operations/ToMessagePack.mjs";
import ToModhex from "cyberchef/src/core/operations/ToModhex.mjs";
import ToPunycode from "cyberchef/src/core/operations/ToPunycode.mjs";
import VarIntEncode from "cyberchef/src/core/operations/VarIntEncode.mjs";
import VarIntDecode from "cyberchef/src/core/operations/VarIntDecode.mjs";
import { chef } from "./cc";
import { hex, type Inputs, type Tool } from "./kit";
import { binIn, ch, opt, DELIMS, delimIn, emit, outIn, read, T } from "./chef-q-z";

// Encodings: CyberChef ops over the tool inputs. Bases, binary formats and text representations.

export const toBig = (b: Uint8Array) => b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
export const fromBig = (n: bigint) => { const o: number[] = []; while (n > 0n) (o.unshift(Number(n & 255n)), (n >>= 8n)); return Uint8Array.from(o); };
export const B85: Record<string, string> = {
  "Standard (Ascii85)": Array.from({ length: 85 }, (_, i) => String.fromCharCode(33 + i)).join(""),
  Z85: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#",
  "IPv6 (RFC 1924)": "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~",
};
export const B45 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
export const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
export const polymod = (v: number[]) => {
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

/** A tool whose input is read as bytes and whose output is one CyberChef op's text. */
const enc = (id: string, name: string, summary: string, Op: unknown, args: (i: Inputs) => Record<string, unknown>, tests: Tool["tests"], extra: Tool["in"] = [], group: Tool["group"] = "encode", format = "UTF-8") =>
  T({ id, name, summary, group, in: [...binIn("input", format), ...extra], run: (i) => ch(Op, read(i), args(i)), tests });
const delim = (i: Inputs, k = "delimiter") => (DELIMS[i[k]] !== undefined ? i[k] : "Space");

const BCD: Record<string, string> = { "8421": "8 4 2 1", "7421": "7 4 2 1", "Aiken (2421)": "2 4 2 1", "Excess-3": "Excess-3", "4221": "4 2 2 1" };
const risonIn: Tool["in"] = [{ name: "variant", kind: "choice", options: ["Rison", "O-Rison (object)", "A-Rison (array)"], value: "Rison" }];
const risonOpt = (v: unknown) => (String(v).startsWith("O") ? " Object" : String(v).startsWith("A") ? " Array" : "");
const zig = (n: string) => { const v = BigInt(n); return String(v < 0n ? -2n * v - 1n : 2n * v); };
const bin = (Op: unknown, i: Inputs, args?: Record<string, unknown>) => chef(Op as never, read(i), args) as Promise<Uint8Array>;

export const tools: Tool[] = [
  T({
    id: "rison-encode", name: "Rison Encode", summary: "Turn JSON into Rison, the compact URL-friendly JSON form.", group: "encode",
    in: [{ name: "json", kind: "long", label: "JSON" }, ...risonIn],
    run: (i) => ch(RisonEncode, String(i.json || "null"), { "Encode Option": `Encode${risonOpt(i.variant)}` }),
    tests: [
      [{ json: '{"b":"foo","a":0,"c":"23skidoo","d":"can\'t","e":[1,true,null,""]}' }, "(a:0,b:foo,c:'23skidoo',d:'can!'t',e:!(1,!t,!n,''))"],
      [{ json: '{"a":1,"b":"x y"}', variant: "O-Rison (object)" }, "a:1,b:'x y'"],
    ],
  }),
  T({
    id: "rison-decode", name: "Rison Decode", summary: "Turn Rison back into JSON.", group: "encode",
    in: [{ name: "rison", kind: "long" }, ...risonIn],
    run: async (i) => { try { return await ch(RisonDecode, String(i.rison ?? "").trim(), { "Decode Option": `Decode${risonOpt(i.variant)}` }); } catch (e) { return `Error: ${(e as Error).message}`; } },
    tests: [
      [{ rison: "(a:0,b:foo,c:'23skidoo',d:'can!'t',e:!(1.5,!t,!n,''),f:-2e3)" }, (o) => JSON.stringify(JSON.parse(String(o))) === '{"a":0,"b":"foo","c":"23skidoo","d":"can\'t","e":[1.5,true,null,""],"f":-2000}'],
      [{ rison: "1,two", variant: "A-Rison (array)" }, (o) => JSON.stringify(JSON.parse(String(o))) === '[1,"two"]'],
      [{ rison: "(a:" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  enc("show-base64-offsets", "Show Base64 Offsets", "Show how data looks in Base64 at each of the three byte offsets, for searching inside encoded blobs.", ShowBase64Offsets, () => ({ "Input format": "Raw" }), [[{ input: "Hello" }, (o) => String(o).includes("Offset 0: SGVsbG8=")]]),
  T({
    id: "text-encoding-brute-force", name: "Text Encoding Brute Force", summary: "Decode bytes with every common character encoding (or encode text with each) to spot the right one.", group: "encode",
    in: [{ name: "input", kind: "long" }, { name: "mode", kind: "choice", options: ["Decode", "Encode"], value: "Decode" }, { name: "inputFormat", kind: "choice", options: ["Hex", "Base64", "Latin-1"], value: "Hex", label: "Input format (decode)" }],
    run: (i) => ch(TextEncodingBruteForce, i.mode === "Encode" ? String(i.input ?? "") : read(i), { Mode: i.mode === "Encode" ? "Encode" : "Decode" }),
    tests: [[{ input: "c3a9" }, (o) => String(o).includes("UTF-8") && String(o).includes("é")], [{ input: "é€", mode: "Encode" }, (o) => String(o).includes("UTF-8 (65001)") && String(o).includes("é€")]],
  }),
  T({
    id: "text-integer-converter", name: "Text Integer Converter", summary: "Read text's bytes as one big integer, or turn an integer back into text.", group: "encode",
    in: [{ name: "input", kind: "long" }, { name: "mode", kind: "choice", options: ["Text to integer", "Integer to text"], value: "Text to integer" }],
    run: (i) => ch(TextIntegerConverter, String(i.input ?? ""), { "Output format": i.mode === "Integer to text" ? "String" : "Decimal" }),
    tests: [[{ input: "Hi" }, "18537"], [{ input: "18537", mode: "Integer to text" }, "Hi"]],
  }),
  T({
    id: "to-base", name: "To Base", summary: "Write a decimal number in another base (2–36).", group: "number",
    in: [{ name: "number" }, { name: "radix", kind: "number", value: 16 }],
    run: (i) => ch(ToBase, String(i.number ?? "").trim(), { Radix: Number(i.radix) }),
    tests: [[{ number: "255" }, "ff"], [{ number: "-10", radix: 2 }, "-1010"], [{ number: "123456789012345678901234567890", radix: 36 }, "byw97um9s91dlz68tsi"]],
  }),
  enc("to-base45", "To Base45", "Encode data as Base45 (RFC 9285, used in QR codes).", ToBase45, () => ({}), [[{ input: "AB" }, "BB8"], [{ input: "Hello!!" }, "%69 VD92EX0"], [{ input: "base-45" }, "UJCLQE7W581"]]),
  enc("to-base58", "To Base58", "Encode data as Base58 (Bitcoin or Ripple alphabet).", ToBase58, (i) => ({ Alphabet: opt(ToBase58, 0, i.alphabet) }), [
    [{ input: "Hello World!" }, "2NEpo7TZRRrLZSi2U"], [{ input: "0000ff", inputFormat: "Hex" }, "115Q"], [{ input: "Hello World!", alphabet: "Ripple" }, "p4NFofTZRRiLZS5p7"],
  ], [{ name: "alphabet", kind: "choice", options: ["Bitcoin", "Ripple"], value: "Bitcoin" }]),
  enc("to-base62", "To Base62", "Encode data as a Base62 number (0-9, A-Z, a-z).", ToBase62, (i) => ({ Alphabet: i.alphabet }), [
    [{ input: "ff", inputFormat: "Hex" }, "47"], [{ input: "0100", inputFormat: "Hex" }, "48"], [{ input: "Hello" }, "5TP3P3v"],
  ], [{ name: "alphabet", value: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz" }]),
  enc("to-base85", "To Base85", "Encode data as Base85 (Ascii85, Z85 or RFC 1924).", ToBase85, (i) => ({ Alphabet: opt(ToBase85, 0, String(i.alphabet).startsWith("Standard") ? "Standard" : String(i.alphabet).startsWith("Z85") ? "Z85 (ZeroMQ)" : "IPv6"), "Include delimiter": !!i.delimiters }), [
    [{ input: "Man sure." }, "9jqo^F*2M7/c"], [{ input: "864FD26FB559F75B", inputFormat: "Hex", alphabet: "Z85" }, "HelloWorld"], [{ input: "0000000001", inputFormat: "Hex", delimiters: true }, "<~z!<~>"],
  ], [{ name: "alphabet", kind: "choice", options: Object.keys(B85), value: "Standard (Ascii85)" }, { name: "delimiters", kind: "bool", label: "Wrap in <~ ~>" }]),
  enc("to-base92", "To Base92", "Encode data as Base92.", ToBase92, () => ({}), [[{ input: "a" }, "D,"], [{ input: "" }, ""], [{ input: "hello world" }, "Fc_$aOTdKnsM*k"]]),
  T({
    id: "to-bcd", name: "To BCD", summary: "Encode a decimal number as binary-coded decimal (8421, 7421, Aiken, Excess-3, 4221).", group: "number",
    in: [{ name: "number" }, { name: "scheme", kind: "choice", options: Object.keys(BCD), value: "8421" }, { name: "packed", kind: "bool", value: true, label: "Packed (two digits per byte)" }, { name: "signed", kind: "bool", label: "Add sign nibble" }, { name: "output", kind: "choice", options: ["Nibbles", "Bytes", "Raw", "Hex"], value: "Nibbles" }],
    run: async (i) => { const r = await ch(ToBCD, String(i.number ?? "").trim(), { Scheme: BCD[i.scheme] ?? "8 4 2 1", Packed: !!i.packed, Signed: !!i.signed, "Output format": i.output === "Hex" ? "Nibbles" : i.output }); return i.output === "Hex" && !String(r).startsWith("Error") ? String(r).split(" ").map((n) => parseInt(n, 2).toString(16)).join("").replace(/(..)(?!$)/g, "$1 ") : r; },
    tests: [[{ number: "1234" }, "0001 0010 0011 0100"], [{ number: "-12", signed: true, output: "Bytes" }, "00000001 00101101"], [{ number: "59", scheme: "Excess-3", packed: false, output: "Bytes" }, "00001000 00001100"]],
  }),
  T({
    id: "to-bech32", name: "To Bech32", summary: "Encode data as a Bech32 or Bech32m string with a human-readable prefix (optionally a SegWit address).", group: "encode",
    in: [...binIn("input", "Hex"), { name: "prefix", value: "bc", label: "Human-readable part" }, { name: "encoding", kind: "choice", options: ["Bech32", "Bech32m"], value: "Bech32" }, { name: "witnessVersion", kind: "choice", options: ["None", ...Array.from({ length: 17 }, (_, n) => String(n))], value: "None", label: "SegWit version" }],
    run: (i) => {
      const sw = i.witnessVersion !== "None" && i.witnessVersion !== undefined;
      return ch(ToBech32, hex(read(i)), { "Human-Readable Part (HRP)": String(i.prefix ?? ""), Encoding: i.encoding, "Input Format": "Hex", Mode: sw ? "Bitcoin SegWit" : "Generic", "Witness Version": sw ? Number(i.witnessVersion) : 0 });
    },
    tests: [
      [{ input: "", prefix: "a" }, "a12uel5l"], [{ input: "", prefix: "a", encoding: "Bech32m" }, "a1lqfn3a"],
      [{ input: "751e76e8199196d454941c45d1b3a323f1433bd6", witnessVersion: "0" }, "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"],
    ],
  }),
  enc("to-binary", "To Binary", "Write each byte as binary digits.", ToBinary, (i) => ({ Delimiter: delim(i), "Byte Length": Number(i.byteLength) || 8 }), [
    [{ input: "Hi" }, "01001000 01101001"], [{ input: "0a", inputFormat: "Hex", delimiter: "Comma", byteLength: 4 }, "1010"],
  ], [delimIn(), { name: "byteLength", kind: "number", value: 8, label: "Pad to bits" }]),
  enc("to-decimal", "To Decimal", "Write each byte as a decimal number.", ToDecimal, (i) => ({ Delimiter: delim(i), "Support signed values": !!i.signed }), [
    [{ input: "Hi" }, "72 105"], [{ input: "ff01", inputFormat: "Hex", signed: true, delimiter: "Comma" }, "-1,1"],
  ], [delimIn(), { name: "signed", kind: "bool", label: "Signed bytes" }]),
  enc("to-octal", "To Octal", "Write each byte as an octal number.", ToOctal, (i) => ({ Delimiter: delim(i) }), [[{ input: "Hi!" }, "110 151 41"], [{ input: "ff00", inputFormat: "Hex", delimiter: "Comma" }, "377,0"]], [delimIn()]),
  T({
    id: "to-charcode", name: "To Charcode", summary: "Write each character's Unicode code in a chosen base.", group: "encode",
    in: [{ name: "text", kind: "long" }, delimIn(), { name: "base", kind: "number", value: 16 }],
    run: (i) => ch(ToCharcode, String(i.text ?? ""), { Delimiter: delim(i), Base: Number(i.base) || 16 }),
    tests: [[{ text: "Hi😀" }, "48 69 01f600"], [{ text: "AB", base: 10, delimiter: "Comma" }, "65,66"]],
  }),
  T({
    id: "to-cobs", name: "To COBS", summary: "Encode data with Consistent Overhead Byte Stuffing so it contains no zero bytes.", group: "encode",
    in: [...binIn("input", "Hex"), outIn("Hex")],
    run: async (i) => emit(await bin(ToCOBS, i), i, "cobs.bin"),
    tests: [[{ input: "00" }, "0101"], [{ input: "11220033" }, "0311220233"], [{ input: "11002200" }, "0211022201"]],
  }),
  enc("to-float", "To Float", "Read bytes as IEEE 754 floating-point numbers (32- or 64-bit, either byte order).", ToFloat, (i) => ({ Endianness: i.endianness, Size: i.size, Delimiter: delim(i) }), [
    [{ input: "3f800000 40490fdb" }, "1 3.1415927410125732"], [{ input: "000000000000f03f", size: "Double (8 bytes)", endianness: "Little Endian" }, "1"],
  ], [{ name: "endianness", kind: "choice", options: ["Big Endian", "Little Endian"], value: "Big Endian" }, { name: "size", kind: "choice", options: ["Float (4 bytes)", "Double (8 bytes)"], value: "Float (4 bytes)" }, delimIn()], "number", "Hex"),
  enc("to-hex-content", "To Hex Content", "Write data as Snort-style content: printable text with |hex| for the other bytes.", ToHexContent, (i) => ({ Convert: i.convert, "Print spaces between bytes": !!i.spaces }), [
    [{ input: "foo\0\x01bar" }, "foo|0001|bar"], [{ input: "a b", convert: "All chars", spaces: true }, "|61 20 62|"], [{ input: "a b|", convert: "Only special chars including spaces" }, "a|20|b|7c|"],
  ], [{ name: "convert", kind: "choice", options: ["Only special chars", "Only special chars including spaces", "All chars"], value: "Only special chars" }, { name: "spaces", kind: "bool", label: "Spaces between bytes" }]),
  T({
    id: "to-htmlentity", name: "To HTML Entity", summary: "Escape characters as HTML entities (named, decimal or hex).", group: "encode",
    in: [{ name: "text", kind: "long" }, { name: "all", kind: "bool", label: "Convert all characters" }, { name: "format", kind: "choice", options: ["Named entities", "Numeric entities", "Hex entities"], value: "Named entities" }],
    run: (i) => ch(ToHTMLEntity, String(i.text ?? ""), { "Convert all characters": !!i.all, "Convert to": i.format }),
    tests: [[{ text: `<a href="x">Café © 😀</a>` }, "&lt;a href&equals;&quot;x&quot;&gt;Caf&eacute; &copy; &#128512;&lt;&sol;a&gt;"], [{ text: "A<", all: true, format: "Hex entities" }, "&#x41;&#x3c;"]],
  }),
  T({
    id: "to-message-pack", name: "To MessagePack", summary: "Encode JSON as MessagePack binary.", group: "encode",
    in: [{ name: "json", kind: "long", label: "JSON" }, outIn("Hex")],
    run: async (i) => { try { return emit((await chef(ToMessagePack as never, String(i.json))) as Uint8Array, i, "data.msgpack"); } catch (e) { return `Error: ${(e as Error).message}`; } },
    tests: [
      [{ json: '{"a":1}' }, "81a16101"], [{ json: '[1,-1,"x",true,null,1.5,300,-200,70000]' }, "9901ffa178c3c0cb3ff8000000000000cd012cd1ff38ce00011170"],
      [{ json: '"' + "x".repeat(40) + '"' }, "d928" + "78".repeat(40)],
    ],
  }),
  enc("to-modhex", "To Modhex", "Encode data as YubiKey modhex (cbdefghijklnrtuv).", ToModhex, (i) => ({ Delimiter: i.delimiter === "Space" ? "Space" : "None" }), [
    [{ input: "test" }, "ifhgieif"], [{ input: "00ff", inputFormat: "Hex", delimiter: "Space" }, "cc vv"],
  ], [delimIn("None")]),
  T({
    id: "to-punycode", name: "To Punycode", summary: "Encode Unicode text or domain names as Punycode (xn--…).", group: "encode",
    in: [{ name: "text" }, { name: "idn", kind: "bool", value: true, label: "Internationalised domain name (xn-- per label)" }],
    run: (i) => ch(ToPunycode, String(i.text ?? ""), { "Internationalised domain name": !!i.idn }),
    tests: [[{ text: "münchen", idn: false }, "mnchen-3ya"], [{ text: "bücher.example" }, "xn--bcher-kva.example"], [{ text: "例え.jp" }, "xn--r8jz45g.jp"]],
  }),
  T({
    id: "var-int-encode", name: "VarInt Encode", summary: "Encode whole numbers as variable-length integers (LEB128 / protobuf varint).", group: "encode",
    in: [{ name: "numbers", hint: "one or more, separated by spaces" }, { name: "zigzag", kind: "bool", label: "ZigZag (signed)" }, outIn("Hex")],
    run: async (i) => emit(Uint8Array.from((await Promise.all(String(i.numbers ?? "").split(/[\s,;]+/).filter(Boolean).map((n) => chef(VarIntEncode as never, i.zigzag ? zig(n) : n) as Promise<Uint8Array>))).flatMap((b) => [...b])), i, "varint.bin"),
    tests: [[{ numbers: "300" }, "ac02"], [{ numbers: "1 18446744073709551615" }, "01ffffffffffffffffff01"]],
  }),
  T({
    id: "var-int-decode", name: "VarInt Decode", summary: "Decode variable-length integers (LEB128 / protobuf varint) back to numbers.", group: "encode",
    in: [...binIn("input", "Hex"), { name: "zigzag", kind: "bool", label: "ZigZag (signed)" }],
    run: async (i) => { const n = BigInt(await ch(VarIntDecode, read(i))); return String(i.zigzag ? (n & 1n ? -(n >> 1n) - 1n : n >> 1n) : n); },
    tests: [[{ input: "ac02" }, "300"], [{ input: "ffffffffffffffffff01" }, "18446744073709551615"]],
  }),
];
