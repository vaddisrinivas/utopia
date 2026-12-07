import { scrypt } from "@noble/hashes/scrypt.js";
import { shake128, shake256 } from "@noble/hashes/sha3.js";
import { hex, utf8, type Field, type Inputs, type Tool } from "./kit";
import { binIn, bytesOf, emit, keyIn, outIn, read, S, T } from "./chef-q-z";

// Hashes, checksums, classical ciphers and rotor machines.

const rol = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;

// ---- SHA-0 (SHA-1 without the one-bit rotation in the message schedule) ----
function sha0(m: Uint8Array) {
  const len = m.length, padLen = ((len + 9 + 63) >> 6) << 6, b = new Uint8Array(padLen), d = new DataView(b.buffer);
  b.set(m);
  b[len] = 0x80;
  d.setUint32(padLen - 4, (len * 8) >>> 0);
  d.setUint32(padLen - 8, Math.floor((len * 8) / 2 ** 32));
  const H = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let o = 0; o < padLen; o += 64) {
    const W = Array.from({ length: 16 }, (_, i) => d.getUint32(o + i * 4));
    for (let t = 16; t < 80; t++) W[t] = (W[t - 3] ^ W[t - 8] ^ W[t - 14] ^ W[t - 16]) >>> 0;
    let [a, bb, c, dd, e] = H;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (bb & c) | (~bb & dd) : t < 40 || t >= 60 ? bb ^ c ^ dd : (bb & c) | (bb & dd) | (c & dd);
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      [a, bb, c, dd, e] = [(rol(a, 5) + f + e + k + W[t]) >>> 0, a, rol(bb, 30), c, dd];
    }
    [a, bb, c, dd, e].forEach((v, i) => (H[i] = (H[i] + v) >>> 0));
  }
  return H.map((h) => h.toString(16).padStart(8, "0")).join("");
}

// ---- Whirlpool (and Whirlpool-T), built from its 4-bit mini-boxes ----
const WE = [1, 11, 9, 12, 13, 6, 15, 3, 14, 8, 7, 4, 10, 2, 5, 0], WR = [7, 12, 11, 13, 14, 4, 9, 15, 6, 3, 8, 10, 2, 5, 1, 0];
const WEi = WE.map((_, i) => WE.indexOf(i));
const WS = Array.from({ length: 256 }, (_, u) => { const a = WE[u >> 4], b = WEi[u & 15], r = WR[a ^ b]; return (WE[a ^ r] << 4) | WEi[b ^ r]; });
const gm = (a: number, b: number) => { let r = 0; for (; b; b >>= 1, a = a & 0x80 ? ((a << 1) ^ 0x11d) & 255 : a << 1) if (b & 1) r ^= a; return r; };
function whirlpool(msg: Uint8Array, circ: number[]) {
  const round = (st: number[], key: number[]) => {
    const g = st.map((x) => WS[x]), p = g.map((_, n) => g[(((n >> 3) - (n & 7) + 8) & 7) * 8 + (n & 7)]);
    return p.map((_, n) => { const i = n >> 3, j = n & 7; let v = 0; for (let k = 0; k < 8; k++) v ^= gm(p[i * 8 + k], circ[(j - k + 8) & 7]); return v ^ key[n]; });
  };
  const len = msg.length, padLen = ((len + 33 + 63) >> 6) << 6, b = new Uint8Array(padLen);
  b.set(msg);
  b[len] = 0x80;
  for (let i = 0, bits = BigInt(len) * 8n; i < 32; i++, bits >>= 8n) b[padLen - 1 - i] = Number(bits & 255n);
  let H = new Array<number>(64).fill(0);
  for (let o = 0; o < padLen; o += 64) {
    const m = Array.from(b.subarray(o, o + 64));
    let K = H, st = m.map((x, n) => x ^ K[n]);
    for (let r = 1; r <= 10; r++) {
      K = round(K, Array.from({ length: 64 }, (_, n) => (n < 8 ? WS[8 * (r - 1) + n] : 0)));
      st = round(st, K);
    }
    H = H.map((h, n) => h ^ st[n] ^ m[n]);
  }
  return hex(Uint8Array.from(H));
}
const WHIRL: Record<string, number[]> = { Whirlpool: [1, 1, 4, 1, 8, 5, 2, 9], "Whirlpool-T": [1, 1, 3, 1, 5, 8, 9, 5] };

// ---- ssdeep / spamsum context-triggered piecewise hash ----
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function ssdeep(data: Uint8Array) {
  let bs = 3;
  while (bs * 64 < data.length) bs *= 2;
  for (;;) {
    let h1 = 0x28021967, h2 = 0x28021967, r1 = 0, r2 = 0, r3 = 0, n = 0, a = "", b = "";
    const win = new Array<number>(7).fill(0);
    for (const c of data) {
      h1 = (Math.imul(h1, 0x01000193) ^ c) >>> 0;
      h2 = (Math.imul(h2, 0x01000193) ^ c) >>> 0;
      r2 = (r2 - r1 + 7 * c) >>> 0;
      r1 = (r1 + c - win[n % 7]) >>> 0;
      win[n++ % 7] = c;
      r3 = ((r3 << 5) ^ c) >>> 0;
      const roll = (r1 + r2 + r3) >>> 0;
      if (roll % bs === bs - 1) { if (a.length < 63) (a += B64[h1 % 64]), (h1 = 0x28021967); }
      if (roll % (bs * 2) === bs * 2 - 1) { if (b.length < 31) (b += B64[h2 % 64]), (h2 = 0x28021967); }
    }
    const triggered = a.length;
    if (data.length) (a += B64[h1 % 64]), (b += B64[h2 % 64]);
    if (bs > 3 && triggered < 32) { bs /= 2; continue; }
    return `${bs}:${a}:${b}`;
  }
}

// ---- Classical ----
const rot = (s: string, n: number, lower: boolean, upper: boolean, nums: boolean) =>
  s.replace(/[a-zA-Z0-9]/g, (c) => {
    const k = c.charCodeAt(0);
    if (upper && k >= 65 && k <= 90) return String.fromCharCode(65 + ((((k - 65 + n) % 26) + 26) % 26));
    if (lower && k >= 97 && k <= 122) return String.fromCharCode(97 + ((((k - 97 + n) % 26) + 26) % 26));
    if (nums && k >= 48 && k <= 57) return String.fromCharCode(48 + ((((k - 48 + n) % 10) + 10) % 10));
    return c;
  });
const rot47 = (s: string, n: number) => s.replace(/[!-~]/g, (c) => String.fromCharCode(33 + ((((c.charCodeAt(0) - 33 + n) % 94) + 94) % 94)));
// ROT8000: rotate over every printable BMP code point (skipping spaces and surrogates) by half the set.
const R8K = (() => {
  const ranges: [number, number][] = [[33, 126], [161, 5759], [5761, 8191], [8203, 8231], [8234, 8238], [8240, 8286], [8288, 12287], [12289, 55295], [57344, 65535]], list: number[] = [];
  for (const [a, b] of ranges) for (let c = a; c <= b; c++) list.push(c);
  const map = new Map<number, number>(), half = list.length / 2;
  list.forEach((c, i) => map.set(c, list[(i + half) % list.length]));
  return map;
})();
const rot8000 = (s: string) => Array.from(s, (c) => { const m = R8K.get(c.codePointAt(0)!); return m === undefined ? c : String.fromCharCode(m); }).join("");
function railZig(len: number, rails: number, offset: number) {
  const cyc = 2 * (rails - 1);
  return Array.from({ length: len }, (_, p) => { const q = (p + offset) % cyc; return q < rails ? q : cyc - q; });
}
function railEncode(s: string, rails: number, offset: number) {
  if (rails < 2) return s;
  const cs = [...s], z = railZig(cs.length, rails, offset);
  return Array.from({ length: rails }, (_, r) => cs.filter((_, p) => z[p] === r).join("")).join("");
}
function railDecode(s: string, rails: number, offset: number) {
  if (rails < 2) return s;
  const cs = [...s], z = railZig(cs.length, rails, offset), out = new Array<string>(cs.length);
  let k = 0;
  for (let r = 0; r < rails; r++) z.forEach((zr, p) => zr === r && (out[p] = cs[k++]));
  return out.join("");
}
function rotateBits(b: Uint8Array, n: number, left: boolean, carry: boolean) {
  if (!carry) { const k = ((n % 8) + 8) % 8; return b.map((x) => (left ? (x << k) | (x >> (8 - k)) : (x >> k) | (x << (8 - k))) & 255); }
  const total = b.length * 8;
  if (!total) return b;
  const k = ((left ? n : -n) % total + total) % total, bit = (i: number) => (b[i >> 3] >> (7 - (i & 7))) & 1, out = new Uint8Array(b.length);
  for (let i = 0; i < total; i++) if (bit((i + k) % total)) out[i >> 3] |= 1 << (7 - (i & 7));
  return out;
}

// ---- Rotor machines ----
const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", idx = (c: string) => A.indexOf(c);
type Rotor = { fw: number[]; bw: number[]; pos: number; size: number };
const mkRotor = (wiring: string, pos: number, reversed: boolean, size = 26): Rotor => {
  let fw = [...wiring].map((c) => (size === 26 ? idx(c) : +c));
  if (reversed) { const inv = fw.map((_, i) => fw.indexOf(i)); fw = fw.map((_, i) => (size - inv[(size - i) % size]) % size); }
  return { fw, bw: fw.map((_, i) => fw.indexOf(i)), pos: ((pos % size) + size) % size, size };
};
const through = (r: Rotor, c: number, back = false) => (((back ? r.bw : r.fw)[(c + r.pos) % r.size] - r.pos) % r.size + r.size) % r.size;

const SIG_CIPHER = ["YCHLQSUGBDIXNZKERPVJTAWFOM", "INPXBWETGUYSAOCHVLDMQKZJFR", "WNDRIOZPTAXHFJYQBMSVEKUCGL", "TZGHOBKRVUXLQDMPNFWCJYEIAS", "YWTAHRQJVLCEXUNGBIPZMSDFOK", "QSLRBTEKOGAICFWYVMHJNXZUDP", "CHJDQIGNBSAKVTUOXFWLEPRMZY", "CDFAJXTIMNBEQHSUGRYLWZKVPO", "XHFESZDNRBCGKQIJLTVMUOYAPW", "EZJQXMOGYTCSFRIUPVNADLHWBK"];
const SIG_INDEX = ["7591482630", "3810592764", "4086153297", "3980526174", "6497135280"];
// Control-bank outputs feeding the index bank (A–Z → 0–9), and index outputs pairing onto the five cipher rotors.
const SIG_GROUP = [...A].map((c) => (c === "A" ? 9 : c === "B" ? 1 : c === "C" ? 2 : "DE".includes(c) ? 3 : "FGH".includes(c) ? 4 : "IJK".includes(c) ? 5 : "LMNO".includes(c) ? 6 : "PQRST".includes(c) ? 7 : 8));
const SIG_OUT = [[0, 9], [1, 2], [3, 4], [5, 6], [7, 8]];
type SigSet = { wiring: string; pos: string; rev: boolean };
const parseBank = (s: string, n: number, def: string[], size = 26): SigSet[] => {
  const parts = String(s ?? "").trim().split(/\s+/).filter(Boolean);
  return Array.from({ length: n }, (_, k) => {
    const [w, pos, r = ""] = (parts[k] ?? "").split(":"), wire = w || String(k);
    return { wiring: /^\d$/.test(wire) ? def[+wire] : wire.toUpperCase(), pos: pos || (size === 26 ? "A" : "0"), rev: r.toUpperCase() === "R" };
  });
};
function sigaba(text: string, cipher: SigSet[], control: SigSet[], index: SigSet[], decrypt: boolean) {
  const C = cipher.map((r) => mkRotor(r.wiring, idx(r.pos.toUpperCase()), r.rev)), K = control.map((r) => mkRotor(r.wiring, idx(r.pos.toUpperCase()), r.rev)), I = index.map((r) => mkRotor(r.wiring, +r.pos, r.rev, 10));
  let out = "";
  for (const ch of text.toUpperCase()) {
    let c = ch === " " ? "Z" : ch === "Z" && !decrypt ? "X" : ch;
    if (idx(c) < 0) continue;
    let v = idx(c);
    if (decrypt) for (let k = 4; k >= 0; k--) v = through(C[k], v, true);
    else for (const r of C) v = through(r, v);
    c = A[v];
    out += decrypt && c === "Z" ? " " : c;
    // Which cipher rotors step: four live wires through the control bank, grouped, then through the index bank.
    const live = new Set<number>();
    for (const start of [5, 6, 7, 8]) { let x = start; for (let k = 4; k >= 0; k--) x = through(K[k], x); live.add(SIG_GROUP[x]); }
    const idxOut = new Set([...live].map((x) => I.reduce((y, r) => through(r, y), x)));
    SIG_OUT.forEach((pair, k) => pair.some((p) => idxOut.has(p)) && (C[k].pos = (C[k].pos + (cipher[k].rev ? 25 : 1)) % 26));
    // Control bank: centre rotor steps every letter, then odometer-style onto rotors 4 and 2.
    const step = (r: Rotor) => (r.pos = (r.pos + 1) % 26);
    step(K[2]);
    if (K[2].pos === idx("O")) { step(K[3]); if (K[3].pos === idx("O")) step(K[1]); }
  }
  return out;
}

const TYPEX_ROTORS: Record<string, [string, string]> = {
  // Example wirings: the real Typex rotor wirings were never published.
  "Example 1": ["MCYLPQUVRXGSAOWNBJEZDTFKHI", "BFJKLOSWZ"], "Example 2": ["KHWENRCBISXJQGOFMAPVYZDLTU", "BFJKLOSWZ"], "Example 3": ["BYPDZMGIKQCUSATREHOJNLFWXV", "BFJKLOSWZ"],
  "Example 4": ["ZANJCGDLVHIXOBRPMSWQUKFYET", "BFJKLOSWZ"], "Example 5": ["QXBGUTOVFCZPJIHSWERYNDAMLK", "BFJKLOSWZ"], "Example 6": ["ROJWNHLAXMUTBEZFSKGCVDYPQI", "BFJKLOSWZ"],
  "Example 7": ["HYFGXRWTZSMBQLVOAJNEKUCPID", "BFJKLOSWZ"], "Example 8": ["KZSRLBQNVJUWXFIEMDPGOHYATC", "BFJKLOSWZ"], "Straight-through": [A, "Z"],
};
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

const bruteIn: Field[] = [{ name: "sampleLength", kind: "number", value: 100 }, { name: "sampleOffset", kind: "number", value: 0 }, { name: "printableOnly", kind: "bool", value: true }, { name: "crib", value: "", label: "Known plaintext (crib)" }];
const brute = (i: Inputs, amounts: number[], f: (s: string, n: number) => string) => {
  const off = Math.max(0, Number(i.sampleOffset) || 0), s = String(i.text ?? "").slice(off, off + (Number(i.sampleLength) || 100)), crib = String(i.crib ?? "").toLowerCase();
  return amounts.map((n) => [n, f(s, n)] as const).filter(([, t]) => (!crib || t.toLowerCase().includes(crib)) && (!i.printableOnly || !/[^\x20-\x7e\t\r\n]/.test(t))).map(([n, t]) => `Amount = ${n}: ${t}`).join("\n");
};
const rotIn: Field[] = [{ name: "lower", kind: "bool", value: true, label: "Rotate lower case" }, { name: "upper", kind: "bool", value: true, label: "Rotate upper case" }, { name: "numbers", kind: "bool", value: false, label: "Rotate numbers" }];
const CAESAR = Array(5).fill("BCDEFGHIJKLMNOPQRSTUVWXYZA:A").join(" ");
const sigIn = (name: string, value: string, hint: string): Field => ({ name, kind: "long", value, hint });

export const tools: Tool[] = [
  S("rot13", "ROT13", "Shift letters (and optionally digits) along the alphabet, 13 places by default.", "crypto", (s, i) => rot(s, Number(i.amount), i.lower !== false, i.upper !== false, !!i.numbers), [
    ["Hello, World!", "Uryyb, Jbeyq!"], [{ text: "abc XYZ 129", amount: 3, numbers: true }, "def ABC 452"], [{ text: "abc", amount: -1, upper: false }, "zab"],
  ], [...rotIn, { name: "amount", kind: "number", value: 13 }]),
  S("rot13-brute-force", "ROT13 Brute Force", "Try every alphabet shift and list the results (optionally only those containing a crib).", "crypto", (_, i) => brute(i, Array.from({ length: 25 }, (_, n) => n + 1), (s, n) => rot(s, n, i.lower !== false, i.upper !== false, !!i.numbers)), [
    [{ text: "Uryyb", crib: "hello" }, "Amount = 13: Hello"], [{ text: "a" }, (o) => String(o).split("\n").length === 25 && String(o).endsWith("Amount = 25: z")],
  ], [...rotIn, ...bruteIn]),
  S("rot47", "ROT47", "Shift every printable ASCII character 47 places (letters, digits and symbols).", "crypto", (s, i) => rot47(s, Number(i.amount)), [
    ["Hello, World!", "w6==@[ (@C=5P"], [{ text: "w6==@", amount: 47 }, "Hello"], [{ text: "a b", amount: 1 }, "b c"],
  ], [{ name: "amount", kind: "number", value: 47 }]),
  S("rot47-brute-force", "ROT47 Brute Force", "Try every ROT47-style shift (1–93) and list the results.", "crypto", (_, i) => brute(i, Array.from({ length: 93 }, (_, n) => n + 1), rot47), [
    [{ text: "w6==@", crib: "Hello" }, "Amount = 47: Hello"], [{ text: "!" }, (o) => String(o).split("\n").length === 93],
  ], bruteIn),
  S("rot8000", "ROT8000", "Rotate text across the whole Unicode basic plane, turning it into CJK-looking characters (and back).", "crypto", rot8000, [
    ["Hello", "籑籮籵籵籸"], ["籑籮籵籵籸", "Hello"], ["The quick", "籝籱籮 籺籾籲籬籴"],
  ]),
  ...(["left", "right"] as const).map((dir) => T({
    id: `rotate-${dir}`, name: `Rotate ${dir === "left" ? "Left" : "Right"}`, summary: `Rotate the bits of each byte ${dir}, or of the whole data with carry-through.`, group: "data",
    in: [...binIn("input", "Hex"), { name: "amount", kind: "number", value: 1, label: "Bits" }, { name: "carry", kind: "bool", label: "Carry through (rotate all data as one)" }, outIn("Hex")],
    run: (i) => emit(rotateBits(read(i), Number(i.amount) || 0, dir === "left", !!i.carry), i, "rotated.bin"),
    tests: dir === "left"
      ? [[{ input: "8001" }, "0102"], [{ input: "8001", carry: true }, "0003"], [{ input: "f0", amount: 4 }, "0f"]]
      : [[{ input: "0102" }, "8001"], [{ input: "0003", carry: true }, "8001"], [{ input: "01", amount: 9 }, "80"]],
  })),
  ...(["encode", "decode"] as const).map((dir) => S(`rail-fence-cipher-${dir}`, `Rail Fence Cipher ${dir === "encode" ? "Encode" : "Decode"}`, `${dir === "encode" ? "Write text in a zigzag across rails and read it off row by row" : "Undo a rail fence (zigzag) transposition"}.`, "crypto",
    (s, i) => (dir === "encode" ? railEncode : railDecode)(s, Math.max(1, Number(i.rails) || 2), Math.max(0, Number(i.offset) || 0)),
    dir === "encode"
      ? [[{ text: "WEAREDISCOVEREDFLEEATONCE", rails: 3 }, "WECRLTEERDSOEEFEAOCAIVDEN"], [{ text: "abcdef", rails: 2, offset: 1 }, "bdface"], [{ text: "hi", rails: 1 }, "hi"]]
      : [[{ text: "WECRLTEERDSOEEFEAOCAIVDEN", rails: 3 }, "WEAREDISCOVEREDFLEEATONCE"], [{ text: "bdface", rails: 2, offset: 1 }, "abcdef"]],
    [{ name: "rails", kind: "number", value: 2, label: "Key (rails)" }, { name: "offset", kind: "number", value: 0 }])),
  T({
    id: "ror13", name: "ROR13", summary: "Compute the ROR-13 additive hash used to look up API names in shellcode.", group: "crypto",
    in: [{ name: "text", hint: "e.g. LoadLibraryA" }, { name: "encoding", kind: "choice", options: ["ASCII", "UTF-16LE"], value: "ASCII" }, { name: "uppercase", kind: "bool", label: "Uppercase first" }, { name: "nullTerminate", kind: "bool", label: "Include terminating null" }],
    run: (i) => {
      let s = String(i.text ?? "");
      if (i.uppercase) s = s.toUpperCase();
      if (i.nullTerminate) s += "\0";
      const b = i.encoding === "UTF-16LE" ? Array.from(s).flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8]) : Array.from(utf8(s));
      return "0x" + b.reduce((h, c) => (((h >>> 13) | (h << 19)) + c) >>> 0, 0).toString(16).padStart(8, "0");
    },
    tests: [[{ text: "LoadLibraryA" }, "0xec0e4e8e"], [{ text: "a" }, "0x00000061"]],
  }),
  T({
    id: "sha0", name: "SHA0", summary: "Hash data with SHA-0, the withdrawn 1993 predecessor of SHA-1.", group: "crypto",
    in: binIn("input"), run: (i) => sha0(read(i)),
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
    in: [...binIn("input"), { name: "variant", kind: "choice", options: Object.keys(WHIRL), value: "Whirlpool" }],
    run: (i) => whirlpool(read(i), WHIRL[i.variant] ?? WHIRL.Whirlpool),
    tests: [
      [{ input: "" }, "19fa61d75522a4669b44e39c1d2e1726c530232130d407f89afee0964997f7a73e83be698b288febcf88e3e03c4f0757ea8964e59b63d93708b138cc42a66eb3"],
      [{ input: "abc" }, "4e2448a4c6f486bb16b6562c73b4020bf3043e3a731bce721ae1b303d97e6d4c7181eebdb6c57e277d0e34957114cbd6c797fc9d95d8b582d225292076d4eef5"],
      [{ input: "The quick brown fox jumps over the lazy dog", variant: "Whirlpool-T" }, "3ccf8252d8bbb258460d9aa999c06ee38e67cb546cffcf48e91f700f6fc7c183ac8cc3d3096dd30a35b01f4620a1e3a20d79cd5168544d9e1b7cdf49970e87f1"],
    ],
  }),
  T({
    id: "ssdeep", name: "SSDEEP", summary: "Compute an ssdeep fuzzy hash (context-triggered piecewise hash) for similarity matching.", group: "crypto",
    in: binIn("input"), run: (i) => ssdeep(read(i)),
    tests: [[{ input: "The quick brown fox jumps over the lazy dog" }, "3:FJKKIUKact:FHIGi"], [{ input: "" }, "3::"]],
  }),
  T({
    id: "tcpipchecksum", name: "TCP/IP Checksum", summary: "Compute the 16-bit ones'-complement Internet checksum (RFC 1071).", group: "network",
    in: binIn("input", "Hex"),
    run: (i) => {
      const b = read(i);
      let sum = 0;
      for (let k = 0; k < b.length; k += 2) sum += (b[k] << 8) | (b[k + 1] ?? 0);
      while (sum >> 16) sum = (sum & 0xffff) + (sum >> 16);
      return (~sum & 0xffff).toString(16).padStart(4, "0");
    },
    tests: [[{ input: "4500 0073 0000 4000 4011 0000 c0a8 0001 c0a8 00c7" }, "b861"], [{ input: "45000073000040004011b861c0a80001c0a800c7" }, "0000"], [{ input: "01" }, "feff"]],
  }),
  T({
    id: "xorchecksum", name: "XOR Checksum", summary: "XOR all blocks of the data together into a checksum of the chosen block size.", group: "data",
    in: [...binIn("input", "Hex"), { name: "blockSize", kind: "number", value: 4 }],
    run: (i) => { const n = Math.max(1, Number(i.blockSize) || 4), out = new Uint8Array(n); read(i).forEach((x, k) => (out[k % n] ^= x)); return hex(out); },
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
      const rotors = [...parseBank(i.cipherRotors, 5, SIG_CIPHER), ...parseBank(i.controlRotors, 5, SIG_CIPHER)];
      if (rotors.some((r) => [...r.wiring].sort().join("") !== A || idx(r.pos.toUpperCase()) < 0)) return "Error: each rotor needs a 26-letter wiring and a letter position";
      const index = parseBank(i.indexRotors, 5, SIG_INDEX, 10);
      if (index.some((r) => [...r.wiring].sort().join("") !== "0123456789" || !/^\d$/.test(r.pos))) return "Error: index rotors need a 10-digit wiring and a digit position";
      return sigaba(String(i.text ?? ""), rotors.slice(0, 5), rotors.slice(5), index, i.mode === "Decrypt");
    },
    tests: [
      [{ text: "ATTACK AT DAWN" }, (o) => typeof o === "string" && /^[A-Z]{14}$/.test(o) && sigaba(o, parseBank("", 5, SIG_CIPHER), parseBank("5 6 7 8 9", 5, SIG_CIPHER), parseBank("", 5, SIG_INDEX, 10), true) === "ATTACK AT DAWN"],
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
