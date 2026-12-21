import { UserError } from "@utopia/util/say";
import StripIPv4Header from "cyberchef/src/core/operations/StripIPv4Header.mjs";
import StripTCPHeader from "cyberchef/src/core/operations/StripTCPHeader.mjs";
import StripUDPHeader from "cyberchef/src/core/operations/StripUDPHeader.mjs";
import Sleep from "cyberchef/src/core/operations/Sleep.mjs";
import Sum from "cyberchef/src/core/operations/Sum.mjs";
import Subtract from "cyberchef/src/core/operations/Subtract.mjs";
import ScanForEmbeddedFiles from "cyberchef/src/core/operations/ScanForEmbeddedFiles.mjs";
import SwapEndianness from "cyberchef/src/core/operations/SwapEndianness.mjs";
import TakeBytes from "cyberchef/src/core/operations/TakeBytes.mjs";
import TakeNthBytes from "cyberchef/src/core/operations/TakeNthBytes.mjs";
import TranslateDateTimeFormat from "cyberchef/src/core/operations/TranslateDateTimeFormat.mjs";
import UNIXTimestampToWindowsFiletime from "cyberchef/src/core/operations/UNIXTimestampToWindowsFiletime.mjs";
import WindowsFiletimeToUNIXTimestamp from "cyberchef/src/core/operations/WindowsFiletimeToUNIXTimestamp.mjs";
import XPRESSDecompress from "cyberchef/src/core/operations/XPRESSDecompress.mjs";
import XPRESSHuffmanDecompress from "cyberchef/src/core/operations/XPRESSHuffmanDecompress.mjs";
import YARARules from "cyberchef/src/core/operations/YARARules.mjs";
import Streebog from "cyberchef/src/core/operations/Streebog.mjs";
import { deflateSync, inflateSync, unzlibSync, zlibSync } from "fflate";
import { chef } from "./cc";
import { hex, str, unhex, utf8, type Inputs, type Out, type Tool } from "./kit";
import { binIn, ch, DELIMS, delimIn, emit, outIn, read, S, T } from "./chef-q-z";

// Bytes, numbers, time, networking, compression and rule matching: CyberChef ops where one fits.

const errOut = async (f: () => Out | Promise<Out>): Promise<Out> => { try { return await f(); } catch (e) { return `Error: ${(e as Error).message}`; } };
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(n));
/** Uniform integer in [0, n) without modulo bias. */
const pick = (n: number) => { const lim = Math.floor(2 ** 32 / n) * n; for (;;) { const v = rnd(1)[0]; if (v < lim) return v % n; } };
const numList = (s: string, d: string) => String(s ?? "").split(d === "Line feed" ? /\r?\n/ : d === "Space" ? /\s+/ : DELIMS[d] ?? /\s+/).map((x) => x.trim()).filter(Boolean);
const CCDELIM = ["Line feed", "Space", "Comma", "Semi-colon", "Colon", "CRLF"];
const cd = (i: Inputs) => (CCDELIM.includes(i.delimiter) ? i.delimiter : "Space");
const bin = async (Op: unknown, i: Inputs, a?: Record<string, unknown>) => emit((await chef(Op as never, read(i), a)) as Uint8Array, i, "out.bin");
const UNITS: Record<string, string> = { Seconds: "Seconds (s)", Milliseconds: "Milliseconds (ms)", Microseconds: "Microseconds (μs)", "Nanoseconds (÷100)": "Nanoseconds (ns)" };
/** A packet-header stripper over one CyberChef op. */
const stripper = (id: string, name: string, summary: string, Op: unknown, tests: Tool["tests"]) =>
  T({ id, name, summary, group: "network", in: [...binIn("input", "Hex"), outIn("Hex")], run: (i) => errOut(() => bin(Op, i)), tests });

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
    if (ip === null || !(bits >= 0 && bits <= 128)) throw new UserError("expected an IPv6 address with /prefix");
    const host = (1n << BigInt(128 - bits)) - 1n, net = ip & ~host & ((1n << 128n) - 1n);
    return { address: v6s(ip), network: `${v6s(net)}/${bits}`, firstAddress: v6s(net), lastAddress: v6s(net | host), addresses: ((1n << BigInt(128 - bits))).toString() };
  }
  const ip = ipv4(addr);
  if (ip === null) throw new UserError("expected an address like 192.168.1.10/24");
  let bits = rest === "" ? 32 : /^\d+$/.test(rest) ? Number(rest) : NaN;
  if (Number.isNaN(bits)) { const m = ipv4(rest); if (m === null || !/^1*0*$/.test(m.toString(2).padStart(32, "0"))) throw new UserError("bad netmask"); bits = m.toString(2).replace(/0/g, "").length; }
  if (bits < 0 || bits > 32) throw new UserError("prefix must be 0–32");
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

const huffTable = (lens: Record<number, number>) => { const t = new Uint8Array(256); for (const [s, l] of Object.entries(lens)) t[+s >> 1] |= +s & 1 ? l << 4 : l; return hex(t); };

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
    in: [...binIn("input", "Hex")], run: (i) => ch(ScanForEmbeddedFiles, read(i), { Miscellaneous: true }),
    tests: [
      [{ input: "00112233" + "89504e470d0a1a0a0000" + "aabb" + "504b0304" }, (o) => String(o).includes("Portable Network Graphics") && String(o).includes("PKZIP archive")],
      [{ input: "68656c6c6f" }, (o) => String(o).includes("No embedded files were found")],
    ],
  }),
  T({
    id: "sleep", name: "Sleep", summary: "Wait for a number of milliseconds, then pass the input through unchanged.", group: "dev",
    in: [{ name: "text", kind: "long" }, { name: "ms", kind: "number", value: 1000, label: "Milliseconds" }],
    run: (i) => ch(Sleep, String(i.text ?? ""), { "Time (ms)": Math.max(0, Math.min(60000, +i.ms || 0)) }),
    tests: [[{ text: "after a nap", ms: 20 }, "after a nap"], [{ text: "", ms: 0 }, ""]],
  }),
  S("standard-deviation--cyberchef", "Standard Deviation", "Standard deviation of a list of numbers (population or sample).", "number", (s, i) => {
    const xs = numList(s, i.delimiter).map(Number);
    if (!xs.length || xs.some(Number.isNaN)) return "Error: enter numbers";
    if (i.type === "Sample" && xs.length < 2) return "Error: a sample needs at least two numbers";
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    return +Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - (i.type === "Sample" ? 1 : 0))).toPrecision(15);
  }, [["2 4 4 4 5 5 7 9", 2], [{ text: "1,2,3,4", delimiter: "Comma", type: "Sample" }, 1.29099444873581], [{ text: "x" }, "Error: enter numbers"]], [delimIn("Space"), { name: "type", kind: "choice", options: ["Population", "Sample"], value: "Population" }]),
  S("sum", "Sum", "Add up a list of numbers exactly (0.1 + 0.2 = 0.3).", "number", (s, i) => ch(Sum, s, { Delimiter: cd(i) }), [["1 2 3.5", "6.5"], [{ text: "0.1\n0.2", delimiter: "Line feed" }, "0.3"], ["-1.25 1", "-0.25"]], [delimIn("Space")]),
  S("subtract", "Subtract", "Subtract every following number from the first, exactly.", "number", (s, i) => ch(Subtract, s, { Delimiter: cd(i) }), [["10 3 2", "5"], [{ text: "0.3,0.1", delimiter: "Comma" }, "0.2"]], [delimIn("Space")]),
  stripper("strip-ipv4-header", "Strip IPv4 Header", "Remove the IPv4 header (its length comes from IHL) and keep the payload.", StripIPv4Header, [
    [{ input: "450000200000400040110000c0a80001c0a800c7" + "deadbeef" }, "deadbeef"],
  ]),
  stripper("strip-tcpheader", "Strip TCP Header", "Remove the TCP header (its length comes from the data offset) and keep the payload.", StripTCPHeader, [
    [{ input: "0050c0de0000000100000000501820000000000048656c6c6f", outputFormat: "UTF-8" }, "Hello"], [{ input: "0050c0de000000010000000060182000000000000204ffff" + "aa" }, "aa"],
  ]),
  stripper("strip-udpheader", "Strip UDP Header", "Remove the 8-byte UDP header and keep the payload.", StripUDPHeader, [[{ input: "0035c3500010abcd" + "0102" }, "0102"]]),
  S("subnet-calculator", "Subnet / CIDR Calculator", "Network, broadcast, mask, host range and size for an IPv4 or IPv6 CIDR block.", "network", (s) => errOut(() => subnet(s)), [
    ["192.168.1.10/24", { address: "192.168.1.10", cidr: "192.168.1.0/24", netmask: "255.255.255.0", wildcard: "0.0.0.255", network: "192.168.1.0", broadcast: "192.168.1.255", firstHost: "192.168.1.1", lastHost: "192.168.1.254", totalAddresses: 256, usableHosts: 254, class: "C", private: true, binaryMask: "11111111.11111111.11111111.00000000" }],
    ["10.1.2.3 255.255.240.0", (o) => (o as { cidr: string; usableHosts: number }).cidr === "10.1.0.0/20" && (o as { usableHosts: number }).usableHosts === 4094],
    ["2001:db8::1/64", { address: "2001:db8::1", network: "2001:db8::/64", firstAddress: "2001:db8::", lastAddress: "2001:db8::ffff:ffff:ffff:ffff", addresses: "18446744073709551616" }],
    ["300.1.1.1/8", "Error: expected an address like 192.168.1.10/24"],
  ]),
  T({
    id: "swap-endianness", name: "Swap Endianness", summary: "Reverse the byte order within each word of the data.", group: "data",
    in: [...binIn("input", "Hex"), { name: "wordLength", kind: "number", value: 4, label: "Word length (bytes)" }, { name: "pad", kind: "bool", value: true, label: "Pad incomplete words" }, outIn("Hex")],
    run: async (i) => emit(unhex(await ch(SwapEndianness, hex(read(i)), { "Data format": "Hex", "Word length (bytes)": Math.max(1, Math.floor(+i.wordLength) || 4), "Pad incomplete words": !!i.pad })), i, "swapped.bin"),
    tests: [[{ input: "0102030405060708" }, "0403020108070605"], [{ input: "010203" }, "00030201"], [{ input: "010203", wordLength: 2, pad: false }, "020103"]],
  }),
  T({
    id: "take-bytes", name: "Take Bytes", summary: "Keep a slice of the data: a number of bytes from a start offset.", group: "data",
    in: [...binIn("input", "UTF-8"), { name: "start", kind: "number", value: 0 }, { name: "length", kind: "number", value: 5 }, { name: "eachLine", kind: "bool", label: "Apply to each line" }, outIn("UTF-8")],
    run: (i) => bin(TakeBytes, i, { Start: Math.max(0, +i.start || 0), Length: Math.max(0, +i.length || 0), "Apply to each line": !!i.eachLine }),
    tests: [[{ input: "Hello World", start: 6 }, "World"], [{ input: "abcd\nefgh", start: 1, length: 2, eachLine: true }, "bc\nfg"], [{ input: "00112233", inputFormat: "Hex", start: 3, outputFormat: "Hex" }, "33"]],
  }),
  T({
    id: "take-nth-bytes", name: "Take Nth Bytes", summary: "Keep every nth byte, starting from a given byte.", group: "data",
    in: [...binIn("input", "UTF-8"), { name: "n", kind: "number", value: 4, label: "Take every" }, { name: "start", kind: "number", value: 0, label: "Starting at" }, { name: "eachLine", kind: "bool", label: "Apply to each line" }, outIn("UTF-8")],
    run: (i) => bin(TakeNthBytes, i, { "Take every": Math.max(1, Math.floor(+i.n) || 1), "Starting at": Math.max(0, +i.start || 0), "Apply to each line": !!i.eachLine }),
    tests: [[{ input: "0123456789", n: 3 }, "0369"], [{ input: "abcdef\nuvwxyz", n: 2, start: 1, eachLine: true }, "bdf\nvxz"]],
  }),
  T({
    id: "translate-date-time-format", name: "Translate Date Time Format", summary: "Reformat a date/time from one format and time zone into another (Moment.js format tokens).", group: "time",
    in: [{ name: "input", label: "Date/time" }, { name: "inputFormat", value: "YYYY-MM-DD HH:mm:ss", label: "Input format" }, { name: "inputZone", value: "UTC", label: "Input time zone (UTC or Area/City)" }, { name: "outputFormat", value: "dddd D MMMM YYYY, HH:mm:ss Z", label: "Output format" }, { name: "outputZone", value: "UTC", label: "Output time zone" }],
    run: (i) => errOut(() => ch(TranslateDateTimeFormat, String(i.input ?? "").trim(), { "Input format string": String(i.inputFormat), "Input timezone": String(i.inputZone), "Output format string": String(i.outputFormat), "Output timezone": String(i.outputZone) })),
    tests: [
      [{ input: "2024-03-10 14:30:00" }, "Sunday 10 March 2024, 14:30:00 +00:00"],
      [{ input: "10/03/2024 2:30 PM", inputFormat: "DD/MM/YYYY h:mm A", outputFormat: "YYYY-MM-DD[T]HH:mmZ", outputZone: "Asia/Kolkata" }, "2024-03-10T20:00+05:30"],
      [{ input: "2024-07-01 12:00:00", outputZone: "America/New_York", outputFormat: "HH:mm Z" }, "08:00 -04:00"],
    ],
  }),
  T({
    id: "unixtimestamp-to-windows-filetime", name: "UNIX Timestamp To Windows Filetime", summary: "Convert a UNIX timestamp into a Windows FILETIME (100 ns ticks since 1601).", group: "time",
    in: [{ name: "timestamp" }, { name: "units", kind: "choice", options: Object.keys(UNITS), value: "Seconds" }, { name: "format", kind: "choice", options: ["Decimal", "Hex (big endian)", "Hex (little endian)"], value: "Decimal" }],
    run: (i) => errOut(() => ch(UNIXTimestampToWindowsFiletime, String(i.timestamp ?? "").trim(), { "Input units": UNITS[i.units] ?? UNITS.Seconds, "Output format": i.format })),
    tests: [[{ timestamp: "0" }, "116444736000000000"], [{ timestamp: "1606982400000", units: "Milliseconds", format: "Hex (big endian)" }, "1d6c94a4c5e0000"], [{ timestamp: "0", format: "Hex (little endian)" }, "00803ed5deb19d01"]],
  }),
  T({
    id: "windows-filetime-to-unixtimestamp", name: "Windows Filetime To UNIX Timestamp", summary: "Convert a Windows FILETIME (100 ns ticks since 1601) into a UNIX timestamp.", group: "time",
    in: [{ name: "filetime" }, { name: "format", kind: "choice", options: ["Decimal", "Hex (big endian)", "Hex (little endian)"], value: "Decimal", label: "Input format" }, { name: "units", kind: "choice", options: Object.keys(UNITS), value: "Seconds", label: "Output units" }],
    run: (i) => errOut(() => ch(WindowsFiletimeToUNIXTimestamp, String(i.filetime ?? "").trim(), { "Output units": UNITS[i.units] ?? UNITS.Seconds, "Input format": i.format })),
    tests: [[{ filetime: "132514560000000000" }, "1606982400"], [{ filetime: "00803ed5deb19d01", format: "Hex (little endian)", units: "Milliseconds" }, "0"], [{ filetime: "116444736015000000" }, "1.5"]],
  }),
  T({
    id: "xkcdrandom-number", name: "XKCD Random Number", summary: "The xkcd #221 random number: chosen by fair dice roll, guaranteed to be random.", group: "number",
    in: [], run: () => 4, tests: [[{}, 4]],
  }),
  T({
    id: "xpressdecompress", name: "XPRESS Decompress", summary: "Decompress Microsoft XPRESS (plain LZ77, MS-XCA) data.", group: "files",
    in: [...binIn("input", "Hex"), outIn("UTF-8")], run: (i) => errOut(() => bin(XPRESSDecompress, i)),
    tests: [[{ input: "3f000000" + hex(utf8("abcdefghijklmnopqrstuvwxyz")) }, "abcdefghijklmnopqrstuvwxyz"], [{ input: "ffffff1f61626317000fff2601" }, "abc".repeat(100)]],
  }),
  T({
    id: "xpresshuffman-decompress", name: "XPRESS Huffman Decompress", summary: "Decompress Microsoft LZ77+Huffman (MS-XCA) data.", group: "files",
    in: [...binIn("input", "Hex"), { name: "size", kind: "number", value: 4096, label: "Decompressed size" }, outIn("UTF-8")], run: (i) => errOut(() => bin(XPRESSHuffmanDecompress, i, { "Decompressed size": Math.max(1, Math.floor(+i.size) || 4096) })),
    tests: [[{ input: huffTable({ 97: 1, 98: 2, 256: 2 }) + "004b0000", size: 4 }, "abab"]],
  }),
  T({
    id: "yararules", name: "YARA Rules", summary: "Match data against YARA rules (text, hex and regex strings; and/or/not, counts, offsets, 'of them', filesize, uintN).", group: "dev",
    in: [...binIn("input", "UTF-8"), { name: "rules", kind: "long", value: 'rule example {\n  strings:\n    $a = "secret" nocase\n  condition:\n    $a\n}' }, { name: "showStrings", kind: "bool", value: true, label: "Show matching strings" }],
    run: (i) => errOut(() => ch(YARARules, read(i), { Rules: String(i.rules), "Show strings": !!i.showStrings })),
    tests: [
      [{ input: "A Secret plan" }, (o) => String(o).includes("example") && String(o).includes("Secret")],
      [{ input: "x", rules: "rule none { condition: false }" }, (o) => !String(o).includes("none")],
    ],
  }),
  T({
    id: "streebog", name: "Streebog", summary: "Hash data with Streebog (GOST R 34.11-2012), 256 or 512 bits.", group: "crypto",
    in: [...binIn("input"), { name: "size", kind: "choice", options: ["256", "512"], value: "256", label: "Digest bits" }],
    run: (i) => ch(Streebog, read(i), { "Digest length": i.size === "512" ? "512" : "256" }),
    tests: [
      [{ input: "012345678901234567890123456789012345678901234567890123456789012" }, "9d151eefd8590b89daa6ba6cb74af9275dd051026bb149a452fd84e5e57b5500"],
      [{ input: "012345678901234567890123456789012345678901234567890123456789012", size: "512" }, "1b54d01a4af5b9d5cc3d86d68d285462b19abc2475222f35c085122be4ba1ffa00ad30f8767b3a82384c6574f024c311e2a481332b08ef7f41797891c1646f48"],
    ],
  }),
];
