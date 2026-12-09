import ROR13 from "cyberchef/src/core/operations/ROR13.mjs";
import ROT13 from "cyberchef/src/core/operations/ROT13.mjs";
import ROT13BruteForce from "cyberchef/src/core/operations/ROT13BruteForce.mjs";
import ROT47 from "cyberchef/src/core/operations/ROT47.mjs";
import ROT47BruteForce from "cyberchef/src/core/operations/ROT47BruteForce.mjs";
import ROT8000 from "cyberchef/src/core/operations/ROT8000.mjs";
import RailFenceCipherDecode from "cyberchef/src/core/operations/RailFenceCipherDecode.mjs";
import RailFenceCipherEncode from "cyberchef/src/core/operations/RailFenceCipherEncode.mjs";
import RotateLeft from "cyberchef/src/core/operations/RotateLeft.mjs";
import RotateRight from "cyberchef/src/core/operations/RotateRight.mjs";
import SHA0 from "cyberchef/src/core/operations/SHA0.mjs";
import SIGABA from "cyberchef/src/core/operations/SIGABA.mjs";
import Whirlpool from "cyberchef/src/core/operations/Whirlpool.mjs";
import XORChecksum from "cyberchef/src/core/operations/XORChecksum.mjs";
import { scrypt } from "@noble/hashes/scrypt.js";
import { shake128, shake256 } from "@noble/hashes/sha3.js";
import { hex, utf8, type Field, type Inputs, type Tool } from "./kit";
import { binIn, bytesOf, ch, emit, keyIn, outIn, read, S, T } from "./chef-q-z";
import { chef } from "./cc";
import { ctph } from "./chef-a-f-fuzzy";
import TCPIPChecksum from "cyberchef/src/core/operations/TCPIPChecksum.mjs";

// Hashes, checksums, classical ciphers and rotor machines: CyberChef ops where one fits.

const lib = (Op: new () => { args: { value: { name: string; value: string }[] }[] }, k: number) => new Op().args[k].value;

const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const bruteIn: Field[] = [{ name: "sampleLength", kind: "number", value: 100 }, { name: "sampleOffset", kind: "number", value: 0 }, { name: "printableOnly", kind: "bool", value: true }, { name: "crib", value: "", label: "Known plaintext (crib)" }];
const brute = async (Op: unknown, i: Inputs, extra: Record<string, unknown> = {}) =>
  (await ch(Op, String(i.text ?? ""), { "Sample length": Number(i.sampleLength) || 100, "Sample offset": Math.max(0, Number(i.sampleOffset) || 0), "Crib (known plaintext string)": String(i.crib ?? ""), ...extra }))
    .split("\n")
    .filter((l) => !i.printableOnly || !/[^\x20-\x7e\t\r]/.test(l))
    .join("\n");
const rotIn: Field[] = [{ name: "lower", kind: "bool", value: true, label: "Rotate lower case" }, { name: "upper", kind: "bool", value: true, label: "Rotate upper case" }, { name: "numbers", kind: "bool", value: false, label: "Rotate numbers" }];
const rotArgs = (i: Inputs) => ({ "Rotate lower case chars": i.lower !== false, "Rotate upper case chars": i.upper !== false, "Rotate numbers": !!i.numbers });
const CAESAR = Array(5).fill("BCDEFGHIJKLMNOPQRSTUVWXYZA:A").join(" ");
const sigIn = (name: string, value: string, hint: string): Field => ({ name, kind: "long", value, hint });

// SIGABA: "wiring:position[:R]" per rotor (wiring = 0-9 for CyberChef's example rotors, or 26 letters); the op takes them by ordinal.
const ORD = ["1st (left-hand)", "2nd", "3rd (middle)", "4th", "5th (right-hand)"], ORD2 = ["1st", "2nd", "3rd", "4th", "5th"];
const bank = (s: unknown, n: number, list: { name: string; value: string }[], size: string) =>
  Array.from({ length: n }, (_, k) => {
    const [w, pos, r = ""] = (String(s ?? "").trim().split(/\s+/).filter(Boolean)[k] ?? "").split(":"), wire = w || String(k);
    return { wiring: /^\d$/.test(wire) ? list[+wire].value : wire.toUpperCase(), pos: pos || size[0], rev: r.toUpperCase() === "R" };
  });
const idx = (c: string) => A.indexOf(c);
type Rotor = { fw: number[]; bw: number[]; pos: number; size: number };
const mkRotor = (wiring: string, pos: number, reversed: boolean, size = 26): Rotor => {
  let fw = [...wiring].map((c) => (size === 26 ? idx(c) : +c));
  if (reversed) { const inv = fw.map((_, i) => fw.indexOf(i)); fw = fw.map((_, i) => (size - inv[(size - i) % size]) % size); }
  return { fw, bw: fw.map((_, i) => fw.indexOf(i)), pos: ((pos % size) + size) % size, size };
};
const through = (r: Rotor, c: number, back = false) => (((back ? r.bw : r.fw)[(c + r.pos) % r.size] - r.pos) % r.size + r.size) % r.size;

const TYPEX_ROTORS: Record<string, [string, string]> = {
  // Example wirings: the real Typex rotor wirings were never published.
  "Example 1": ["MCYLPQUVRXGSAOWNBJEZDTFKHI", "BFJKLOSWZ"], "Example 2": ["KHWENRCBISXJQGOFMAPVYZDLTU", "BFJKLOSWZ"], "Example 3": ["BYPDZMGIKQCUSATREHOJNLFWXV", "BFJKLOSWZ"],
  "Example 4": ["ZANJCGDLVHIXOBRPMSWQUKFYET", "BFJKLOSWZ"], "Example 5": ["QXBGUTOVFCZPJIHSWERYNDAMLK", "BFJKLOSWZ"], "Example 6": ["ROJWNHLAXMUTBEZFSKGCVDYPQI", "BFJKLOSWZ"],
  "Example 7": ["HYFGXRWTZSMBQLVOAJNEKUCPID", "BFJKLOSWZ"], "Example 8": ["KZSRLBQNVJUWXFIEMDPGOHYATC", "BFJKLOSWZ"], "Straight-through": [A, "Z"],
};
// Typex stays our code: CyberChef's Typex (real rotor set, ring settings) does not give straight-through rotors as a plain reflector, which the tests pin.
const pairs = (s: string) => { const m = [...A].map((_, i) => i); for (const p of String(s ?? "").toUpperCase().split(/\s+/).filter((x) => /^[A-Z]{2}$/.test(x))) (m[idx(p[0])] = idx(p[1])), (m[idx(p[1])] = idx(p[0])); return m; };
type TxRotor = { name: string; pos: string; rev: boolean };
function typex(text: string, rotors: TxRotor[], reflector: string, plug: string) {
  const R = rotors.map((r) => { const [w, notch] = TYPEX_ROTORS[r.name] ?? TYPEX_ROTORS["Example 1"]; return { ...mkRotor(w, idx(r.pos), r.rev), notches: [...notch].map(idx) }; });
  const refl = pairs(reflector), pb = pairs(plug), at = (r: (typeof R)[number]) => r.pos;
  let out = "";
  for (const ch of text.toUpperCase()) {
    if (idx(ch) < 0) { out += ch; continue; }
    // Rotors 4 and 5 (index 2..4 move; 0 and 1 are stators). Fast = last, with Enigma-style double step of the middle.
    const [, , slow, mid, fast] = R, midAtNotch = mid.notches.includes(at(mid));
    if (fast.notches.includes(at(fast)) || midAtNotch) { if (midAtNotch) slow.pos = (slow.pos + 1) % 26; mid.pos = (mid.pos + 1) % 26; }
    fast.pos = (fast.pos + 1) % 26;
    let v = pb[idx(ch)];
    for (let k = 4; k >= 0; k--) v = through(R[k], v);
    v = refl[v];
    for (const r of R) v = through(r, v, true);
    out += A[pb[v]];
  }
  return out;
}
const TYPEX_REFLECTOR = "AR BD CO EJ FN GT HK IV LM PW QZ SX UY", ENIGMA_B = "AY BR CU DH EQ FS GL IP JX KN MO TZ VW";
const STRAIGHT = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`rotor${n}`, "Straight-through"]));
const sigaba = (text: string, c: ReturnType<typeof bank>, k: ReturnType<typeof bank>, x: ReturnType<typeof bank>, decrypt: boolean) =>
  ch(SIGABA, text, {
    ...Object.fromEntries([[c, "cipher"], [k, "control"]].flatMap(([b, n]) => (b as typeof c).flatMap((r, j) => [[`${ORD[j]} ${n} rotor`, r.wiring], [`${ORD2[j]} ${n} rotor reversed`, r.rev], [`${ORD2[j]} ${n} rotor initial value`, r.pos]]))),
    ...Object.fromEntries(x.flatMap((r, j) => [[`${ORD[j]} index rotor`, r.wiring], [`${ORD2[j]} index rotor initial value`, r.pos]])), "SIGABA mode": decrypt ? "Decrypt" : "Encrypt",
  });

export const tools: Tool[] = [
  S("rot13", "ROT13", "Shift letters (and optionally digits) along the alphabet, 13 places by default.", "crypto", (s, i) => ch(ROT13, s, { ...rotArgs(i), Amount: Number(i.amount) }), [
    ["Hello, World!", "Uryyb, Jbeyq!"], [{ text: "abc XYZ 129", amount: 3, numbers: true }, "def ABC 452"], [{ text: "abc", amount: -1, upper: false }, "zab"],
  ], [...rotIn, { name: "amount", kind: "number", value: 13 }]),
  S("rot13-brute-force", "ROT13 Brute Force", "Try every alphabet shift and list the results (optionally only those containing a crib).", "crypto", (_, i) => brute(ROT13BruteForce, i, { ...rotArgs(i), "Print amount": true }), [
    [{ text: "Uryyb", crib: "hello" }, "Amount = 13: Hello"], [{ text: "a" }, (o) => String(o).split("\n").length === 25 && String(o).endsWith("Amount = 25: z")],
  ], [...rotIn, ...bruteIn]),
  S("rot47", "ROT47", "Shift every printable ASCII character 47 places (letters, digits and symbols).", "crypto", (s, i) => ch(ROT47, s, { Amount: Number(i.amount) }), [
    ["Hello, World!", "w6==@[ (@C=5P"], [{ text: "w6==@", amount: 47 }, "Hello"], [{ text: "a b", amount: 1 }, "b c"],
  ], [{ name: "amount", kind: "number", value: 47 }]),
  S("rot47-brute-force", "ROT47 Brute Force", "Try every ROT47-style shift (1–93) and list the results.", "crypto", (_, i) => brute(ROT47BruteForce, i), [
    [{ text: "w6==@", crib: "Hello" }, "Amount = 47: Hello"], [{ text: "!" }, (o) => String(o).split("\n").length === 93],
  ], bruteIn),
  S("rot8000", "ROT8000", "Rotate text across the whole Unicode basic plane, turning it into CJK-looking characters (and back).", "crypto", (s) => ch(ROT8000, s), [
    ["Hello", "籑籮籵籵籸"], ["籑籮籵籵籸", "Hello"], ["The quick", "籝籱籮 籺籾籲籬籴"],
  ]),
  ...(["left", "right"] as const).map((dir) => T({
    id: `rotate-${dir}`, name: `Rotate ${dir === "left" ? "Left" : "Right"}`, summary: `Rotate the bits of each byte ${dir}, or of the whole data with carry-through.`, group: "data",
    in: [...binIn("input", "Hex"), { name: "amount", kind: "number", value: 1, label: "Bits" }, { name: "carry", kind: "bool", label: "Carry through (rotate all data as one)" }, outIn("Hex")],
    run: async (i) => emit((await chef(dir === "left" ? RotateLeft : RotateRight, read(i), { Amount: Number(i.amount) || 0, "Carry through": !!i.carry })) as Uint8Array, i, "rotated.bin"),
    tests: dir === "left"
      ? [[{ input: "8001" }, "0102"], [{ input: "8001", carry: true }, "0003"], [{ input: "f0", amount: 4 }, "0f"]]
      : [[{ input: "0102" }, "8001"], [{ input: "0003", carry: true }, "8001"], [{ input: "01", amount: 9 }, "80"]],
  })),
  ...(["encode", "decode"] as const).map((dir) => S(`rail-fence-cipher-${dir}`, `Rail Fence Cipher ${dir === "encode" ? "Encode" : "Decode"}`, `${dir === "encode" ? "Write text in a zigzag across rails and read it off row by row" : "Undo a rail fence (zigzag) transposition"}.`, "crypto",
    (s, i) => (Number(i.rails) < 2 ? s : ch(dir === "encode" ? RailFenceCipherEncode : RailFenceCipherDecode, s, { Key: Number(i.rails), Offset: Math.max(0, Number(i.offset) || 0) })),
    dir === "encode"
      ? [[{ text: "WEAREDISCOVEREDFLEEATONCE", rails: 3 }, "WECRLTEERDSOEEFEAOCAIVDEN"], [{ text: "abcdef", rails: 2, offset: 1 }, "bdface"], [{ text: "hi", rails: 1 }, "hi"]]
      : [[{ text: "WECRLTEERDSOEEFEAOCAIVDEN", rails: 3 }, "WEAREDISCOVEREDFLEEATONCE"], [{ text: "bdface", rails: 2, offset: 1 }, "abcdef"]],
    [{ name: "rails", kind: "number", value: 2, label: "Key (rails)" }, { name: "offset", kind: "number", value: 0 }])),
  T({
    id: "ror13", name: "ROR13", summary: "Compute the ROR-13 additive hash used to look up API names in shellcode.", group: "crypto",
    in: [{ name: "text", hint: "e.g. LoadLibraryA" }, { name: "encoding", kind: "choice", options: ["ASCII", "UTF-16LE"], value: "ASCII" }, { name: "uppercase", kind: "bool", label: "Uppercase first" }, { name: "nullTerminate", kind: "bool", label: "Include terminating null" }],
    run: async (i) => {
      let s = String(i.text ?? "");
      if (i.uppercase) s = s.toUpperCase();
      if (i.nullTerminate) s += "\0";
      const b = i.encoding === "UTF-16LE" ? Uint8Array.from(Array.from(s).flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])) : utf8(s);
      return String(await chef(ROR13, b)).toLowerCase();
    },
    tests: [[{ text: "LoadLibraryA" }, "0xec0e4e8e"], [{ text: "a" }, "0x00000061"]],
  }),
  T({
    id: "sha0", name: "SHA0", summary: "Hash data with SHA-0, the withdrawn 1993 predecessor of SHA-1.", group: "crypto",
    in: binIn("input"), run: (i) => ch(SHA0, read(i)),
    tests: [[{ input: "abc" }, "0164b8a914cd2a5e74c4f7ff082c4d97f1edf880"], [{ input: "" }, "f96cea198ad1dd5617ac084a3d92c6107708c0ef"]],
  }),
  T({
    id: "shake", name: "SHAKE", summary: "Hash data with SHAKE128 or SHAKE256 (SHA-3 family) to any output length.", group: "crypto",
    in: [...binIn("input"), { name: "capacity", kind: "choice", options: ["256", "128"], value: "256", label: "Variant (SHAKE…)" }, { name: "size", kind: "number", value: 512, label: "Output bits" }],
    run: (i) => { const bits = Math.max(8, Math.floor(Number(i.size) || 512)), f = i.capacity === "128" ? shake128 : shake256; return hex(f(read(i), { dkLen: Math.ceil(bits / 8) })); },
    tests: [
      [{ input: "", capacity: "128", size: 256 }, "7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26"],
      [{ input: "abc" }, "483366601360a8771c6863080cc4114d8db44530f8f1e1ee4f94ea37e78b5739d5a15bef186a5386c75744c0527e1faa9f8726e462a12a4feb06bd8801e751e4"],
    ],
  }),
  T({
    id: "scrypt", name: "Scrypt", summary: "Derive a key from a password with scrypt (memory-hard KDF).", group: "crypto",
    in: [{ name: "password", kind: "secret" }, ...keyIn("salt", "UTF-8"), { name: "N", kind: "number", value: 16384, label: "Iterations (N)" }, { name: "r", kind: "number", value: 8, label: "Memory factor (r)" }, { name: "p", kind: "number", value: 1, label: "Parallelization (p)" }, { name: "length", kind: "number", value: 64, label: "Key length (bytes)" }],
    run: (i) => {
      const N = Number(i.N);
      if (!(N > 1 && (N & (N - 1)) === 0)) return "Error: N must be a power of two greater than 1";
      return hex(scrypt(utf8(String(i.password ?? "")), bytesOf(i.salt, i.saltFormat), { N, r: Number(i.r) || 8, p: Number(i.p) || 1, dkLen: Number(i.length) || 64 }));
    },
    tests: [
      [{ password: "", salt: "", N: 16, r: 1, p: 1 }, "77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906"],
      [{ password: "password", salt: "NaCl", N: 1024, r: 8, p: 16 }, "fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640"],
      [{ password: "x", salt: "y", N: 100 }, "Error: N must be a power of two greater than 1"],
    ],
  }),
  T({
    id: "whirlpool", name: "Whirlpool", summary: "Hash data with the 512-bit Whirlpool hash (final version or Whirlpool-T).", group: "crypto",
    in: [...binIn("input"), { name: "variant", kind: "choice", options: ["Whirlpool", "Whirlpool-T"], value: "Whirlpool" }],
    run: (i) => ch(Whirlpool, read(i), { Variant: i.variant ?? "Whirlpool" }),
    tests: [
      [{ input: "" }, "19fa61d75522a4669b44e39c1d2e1726c530232130d407f89afee0964997f7a73e83be698b288febcf88e3e03c4f0757ea8964e59b63d93708b138cc42a66eb3"],
      [{ input: "abc" }, "4e2448a4c6f486bb16b6562c73b4020bf3043e3a731bce721ae1b303d97e6d4c7181eebdb6c57e277d0e34957114cbd6c797fc9d95d8b582d225292076d4eef5"],
      [{ input: "The quick brown fox jumps over the lazy dog", variant: "Whirlpool-T" }, "3ccf8252d8bbb258460d9aa999c06ee38e67cb546cffcf48e91f700f6fc7c183ac8cc3d3096dd30a35b01f4620a1e3a20d79cd5168544d9e1b7cdf49970e87f1"],
    ],
  }),
  T({
    id: "ssdeep", name: "SSDEEP", summary: "Compute an ssdeep fuzzy hash (context-triggered piecewise hash) for similarity matching.", group: "crypto",
    in: binIn("input"), run: (i) => ctph(new Uint8Array(read(i))), // our CTPH: ssdeep.js needs Node's Buffer
    tests: [[{ input: "The quick brown fox jumps over the lazy dog" }, "3:FJKKIUKact:FHIGi"], [{ input: "" }, "3::"]],
  }),
  T({
    id: "tcpipchecksum", name: "TCP/IP Checksum", summary: "Compute the 16-bit ones'-complement Internet checksum (RFC 1071).", group: "network",
    in: binIn("input", "Hex"),
    run: async (i) => (await ch(TCPIPChecksum, read(i))).padStart(4, "0"),
    tests: [[{ input: "4500 0073 0000 4000 4011 0000 c0a8 0001 c0a8 00c7" }, "b861"], [{ input: "45000073000040004011b861c0a80001c0a800c7" }, "0000"], [{ input: "01" }, "feff"]],
  }),
  T({
    id: "xorchecksum", name: "XOR Checksum", summary: "XOR all blocks of the data together into a checksum of the chosen block size.", group: "data",
    in: [...binIn("input", "Hex"), { name: "blockSize", kind: "number", value: 4 }],
    run: (i) => ch(XORChecksum, read(i), { Blocksize: Math.max(1, Number(i.blockSize) || 4) }),
    tests: [[{ input: "0102030405060708" }, "0404040c"], [{ input: "abc", inputFormat: "UTF-8", blockSize: 1 }, "60"], [{ input: "010203" }, "01020300"]],
  }),
  T({
    id: "sigaba", name: "SIGABA", group: "crypto",
    summary: "Simulate the US SIGABA (ECM Mark II) rotor cipher machine: cipher, control and index rotor banks.",
    in: [{ name: "text", kind: "long" }, { name: "mode", kind: "choice", options: ["Encrypt", "Decrypt"], value: "Encrypt" },
      sigIn("cipherRotors", "0:A 1:A 2:A 3:A 4:A", "5 rotors, each wiring:position[:R] (wiring = 0–9 for the standard set or 26 letters)"),
      sigIn("controlRotors", "5:A 6:A 7:A 8:A 9:A", "5 rotors, each wiring:position[:R]"),
      sigIn("indexRotors", "0:0 1:0 2:0 3:0 4:0", "5 rotors, each wiring:position (0–9)")],
    run: (i) => {
      const cr = lib(SIGABA, 0), ir = lib(SIGABA, 30), rotors = [...bank(i.cipherRotors, 5, cr, A), ...bank(i.controlRotors, 5, cr, A)];
      if (rotors.some((r) => [...r.wiring].sort().join("") !== A || A.indexOf(r.pos.toUpperCase()) < 0)) return "Error: each rotor needs a 26-letter wiring and a letter position";
      const index = bank(i.indexRotors, 5, ir, "0123456789");
      if (index.some((r) => [...r.wiring].sort().join("") !== "0123456789" || !/^\d$/.test(r.pos))) return "Error: index rotors need a 10-digit wiring and a digit position";
      return sigaba(String(i.text ?? ""), rotors.slice(0, 5).map((r) => ({ ...r, pos: r.pos.toUpperCase() })), rotors.slice(5).map((r) => ({ ...r, pos: r.pos.toUpperCase() })), index, i.mode === "Decrypt");
    },
    tests: [
      [{ text: "ATTACK AT DAWN" }, "PZYMQCAUHLKCFS"],
      [{ text: "PZYMQCAUHLKCFS", mode: "Decrypt" }, "ATTACK AT DAWN"],
      // Five Caesar +1 rotors move every letter on by 5 whatever their positions; space travels as Z.
      [{ text: "AA A", cipherRotors: CAESAR }, "FFEF"],
      [{ text: "FEFF", mode: "Decrypt", cipherRotors: CAESAR }, "A AA"],
      [{ text: "x", cipherRotors: "ABC:A" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "typex", name: "Typex", summary: "Simulate a British Typex rotor machine (Enigma-like, two stators, three moving rotors, reflector, plugboard).", group: "crypto",
    in: [{ name: "text", kind: "long" },
      ...[1, 2, 3, 4, 5].flatMap((n): Field[] => [{ name: `rotor${n}`, kind: "choice", options: Object.keys(TYPEX_ROTORS), value: `Example ${n}` }, { name: `position${n}`, value: "A" }, { name: `reversed${n}`, kind: "bool" }]),
      { name: "reflector", value: TYPEX_REFLECTOR, label: "Reflector (13 letter pairs)" }, { name: "plugboard", value: "", label: "Plugboard pairs (e.g. AB CD)" }],
    run: (i) => {
      if (pairs(i.reflector).some((v, k) => v === k)) return "Error: the reflector must pair all 26 letters";
      return typex(String(i.text ?? ""), [1, 2, 3, 4, 5].map((n) => ({ name: i[`rotor${n}`], pos: String(i[`position${n}`] || "A").toUpperCase()[0], rev: !!i[`reversed${n}`] })), i.reflector, i.plugboard);
    },
    tests: [
      [{ text: "HELLO WORLD" }, (o) => typeof o === "string" && o.length === 11 && o[5] === " " && [...o].every((c, k) => c === " " || c !== "HELLO WORLD"[k])],
      [{ text: "QWERTYUIOPASDFGHJKL", position4: "Q" }, (o) => typex(String(o), [1, 2, 3, 4, 5].map((n) => ({ name: `Example ${n}`, pos: n === 4 ? "Q" : "A", rev: false })), TYPEX_REFLECTOR, "") === "QWERTYUIOPASDFGHJKL"],
      // Straight-through rotors leave only plugboard and reflector: H→D E→Q L→G O→M, and H↔Z on the plugboard sends H→Z→T.
      [{ text: "HELLO", reflector: ENIGMA_B, ...STRAIGHT }, "DQGGM"], [{ text: "H", reflector: ENIGMA_B, plugboard: "HZ", ...STRAIGHT }, "T"],
      [{ text: "A", reflector: "AB" }, "Error: the reflector must pair all 26 letters"],
    ],
  }),
];
