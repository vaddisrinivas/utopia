import { chacha20 } from "@noble/ciphers/chacha.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { b64, hex, type Tool } from "./kit";
import { decode, mk, modinv, modpow, parseBig, rand } from "./chef-g-p-lib";

// Number and sequence helpers: De Bruijn, distances, modular arithmetic, products, power sets, random bytes.

const nums = (s: unknown) => String(s ?? "").split(/[\s,;]+/).filter(Boolean);
const isInt = (t: string) => /^-?(\d+|0x[0-9a-f]+|0b[01]+|0o[0-7]+)$/i.test(t);

function deBruijn(k: number, n: number) {
  const a = new Array(k * n + 1).fill(0), out: number[] = [];
  const db = (t: number, p: number): void => {
    if (t > n) { if (n % p === 0) out.push(...a.slice(1, p + 1)); return; }
    a[t] = a[t - p]; db(t + 1, p);
    for (let j = a[t - p] + 1; j < k; j++) { a[t] = j; db(t + 1, t); }
  };
  db(1, 1);
  return out;
}

function levenshtein(a: string[], b: string[], ins: number, del: number, sub: number) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j * ins);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i * del];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + del, cur[j - 1] + ins, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : sub));
    prev = cur;
  }
  return prev[b.length];
}

const PHI = (1 + Math.sqrt(5)) / 2;
const r4 = (x: number) => +x.toFixed(4);

export const tools: Tool[] = [
  mk({
    id: "generate-de-bruijn-sequence", name: "Generate De Bruijn Sequence", summary: "The shortest cyclic sequence containing every length-n string over k symbols exactly once.", group: "number",
    in: [{ name: "k", label: "Alphabet size (k)", kind: "number", value: 2 }, { name: "n", label: "Substring length (n)", kind: "number", value: 3 }, { name: "alphabet", label: "Alphabet (optional, overrides k)" }],
    run: (i) => {
      const al = i.alphabet ? [...String(i.alphabet)] : null, k = al ? al.length : Number(i.k), n = Number(i.n);
      if (!(k >= 2 && k <= 36) || !(n >= 1)) throw new Error("k must be 2–36 and n at least 1");
      if (k ** n > 100000) throw new Error("Too long: k^n must be at most 100,000");
      return deBruijn(k, n).map((d) => (al ? al[d] : d.toString(36))).join("");
    },
    tests: [[{ k: 2, n: 3 }, "00010111"], [{ k: 3, n: 2 }, "001021122"], [{ alphabet: "ab", n: 2 }, "aabb"]],
  }),
  mk({
    id: "golden-ratio", name: "Golden Ratio Calculator", summary: "Split or extend a length by the golden ratio φ ≈ 1.618 for layouts and type scales.", group: "design",
    in: [{ name: "value", kind: "number", value: 100 }],
    run: (i) => {
      const v = Number(i.value);
      return { phi: r4(PHI), larger: r4(v * PHI), smaller: r4(v / PHI), longPart: r4(v / PHI), shortPart: r4(v - v / PHI), scale: [-2, -1, 0, 1, 2, 3].map((e) => r4(v * PHI ** e)) };
    },
    tests: [[{ value: 100 }, { phi: 1.618, larger: 161.8034, smaller: 61.8034, longPart: 61.8034, shortPart: 38.1966, scale: [38.1966, 61.8034, 100, 161.8034, 261.8034, 423.6068] }], [{ value: 0 }, (o) => (o as { larger: number }).larger === 0]],
  }),
  mk({
    id: "hamming-distance", name: "Hamming Distance", summary: "Count the positions where two equal-length inputs differ, by byte or by bit.", group: "number",
    in: [{ name: "a", label: "First" }, { name: "b", label: "Second" }, { name: "unit", kind: "choice", options: ["Byte", "Bit"], value: "Byte" }, { name: "inputFormat", label: "Input format", kind: "choice", options: ["UTF-8", "Hex"], value: "UTF-8" }],
    run: (i) => {
      const a = decode(String(i.a ?? ""), String(i.inputFormat)), b = decode(String(i.b ?? ""), String(i.inputFormat));
      if (a.length !== b.length) throw new Error(`Inputs must be the same length (${a.length} vs ${b.length} bytes)`);
      let d = 0;
      for (let k = 0; k < a.length; k++) { let x = a[k] ^ b[k]; if (i.unit === "Bit") while (x) { d += x & 1; x >>= 1; } else if (x) d++; }
      return d;
    },
    tests: [[{ a: "karolin", b: "kathrin" }, 3], [{ a: "ff00", b: "0f01", unit: "Bit", inputFormat: "Hex" }, 5], [{ a: "", b: "" }, 0]],
  }),
  mk({
    id: "levenshtein-distance", name: "Levenshtein Distance", summary: "Minimum number of insertions, deletions and substitutions to turn one string into another, with optional custom costs.", group: "text",
    in: [{ name: "a", label: "First" }, { name: "b", label: "Second" }, { name: "insertCost", label: "Insertion cost", kind: "number", value: 1 }, { name: "deleteCost", label: "Deletion cost", kind: "number", value: 1 }, { name: "substituteCost", label: "Substitution cost", kind: "number", value: 1 }],
    run: (i) => levenshtein([...String(i.a ?? "")], [...String(i.b ?? "")], Number(i.insertCost), Number(i.deleteCost), Number(i.substituteCost)),
    tests: [[{ a: "kitten", b: "sitting" }, 3], [{ a: "kitten", b: "sitting", substituteCost: 3 }, 5], [{ a: "", b: "abc" }, 3]],
  }),
  mk({
    id: "mod", name: "MOD", summary: "Remainder of each number divided by a modulus (exact for big integers).", group: "number",
    in: [{ name: "numbers", label: "Numbers (space, comma or line separated)", kind: "long" }, { name: "modulus", value: "7" }, { name: "mode", kind: "choice", options: ["Always positive", "Sign of dividend"], value: "Always positive" }],
    run: (i) => {
      const m = String(i.modulus ?? "").trim(), pos = i.mode === "Always positive";
      return nums(i.numbers).map((t) => {
        if (isInt(t) && isInt(m)) { const M = parseBig(m); if (M === 0n) throw new Error("Modulus cannot be 0"); const r = parseBig(t) % M; return String(pos && r < 0n ? r + (M < 0n ? -M : M) : r); }
        const x = Number(t), M = Number(m);
        if (isNaN(x) || isNaN(M) || M === 0) throw new Error(`Cannot compute ${t} mod ${m}`);
        const r = x % M; return String(pos && r < 0 ? r + Math.abs(M) : r);
      }).join("\n");
    },
    tests: [[{ numbers: "10 -3 123456789012345678901234567890", modulus: "7" }, "3\n4\n0"], [{ numbers: "-3", mode: "Sign of dividend" }, "-3"], [{ numbers: "5.5", modulus: "2" }, "1.5"]],
  }),
  mk({
    id: "multiply", name: "Multiply", summary: "Multiply a list of numbers together (exact for integers of any size).", group: "number",
    in: [{ name: "numbers", label: "Numbers (space, comma or line separated)", kind: "long" }],
    run: (i) => {
      const n = nums(i.numbers);
      if (!n.length) return "";
      if (n.every(isInt)) return String(n.reduce((p, t) => p * parseBig(t), 1n));
      const r = n.reduce((p, t) => { const v = Number(t); if (isNaN(v)) throw new Error(`Not a number: ${t}`); return p * v; }, 1);
      return String(+r.toPrecision(15));
    },
    tests: [[{ numbers: "2 3 4" }, "24"], [{ numbers: "123456789012345678901234567890, 10" }, "1234567890123456789012345678900"], [{ numbers: "0.1\n3" }, "0.3"], [{ numbers: "0x10 -2" }, "-32"]],
  }),
  mk({
    id: "modular-exponentiation", name: "Modular Exponentiation", summary: "Compute base^exponent mod modulus for integers of any size.", group: "number",
    in: [{ name: "base", value: "4" }, { name: "exponent", value: "13" }, { name: "modulus", value: "497" }],
    run: (i) => {
      const b = parseBig(i.base), e = parseBig(i.exponent), m = parseBig(i.modulus);
      if (m <= 0n) throw new Error("Modulus must be positive");
      return String(e < 0n ? modpow(modinv(b, m), -e, m) : modpow(b, e, m));
    },
    tests: [[{}, "445"], [{ base: "2", exponent: "100", modulus: "1000000007" }, "976371285"], [{ base: "3", exponent: "-1", modulus: "11" }, "4"]],
  }),
  mk({
    id: "modular-inverse", name: "Modular Inverse", summary: "Find x with a·x ≡ 1 (mod m), if it exists.", group: "number",
    in: [{ name: "a", value: "3" }, { name: "modulus", value: "11" }],
    run: (i) => {
      const a = parseBig(i.a), m = parseBig(i.modulus);
      if (m <= 1n) throw new Error("Modulus must be greater than 1");
      return String(modinv(a, m));
    },
    tests: [[{}, "4"], [{ a: "17", modulus: "3120" }, "2753"], [{ a: "-3", modulus: "11" }, "7"]],
  }),
  mk({
    id: "power-set", name: "Power Set", summary: "List every subset of a set of items, smallest first.", group: "data",
    in: [{ name: "items", label: "Items" }, { name: "delimiter", value: "," }],
    run: (i) => {
      const d = String(i.delimiter || ","), items = String(i.items ?? "").split(d).map((x) => x.trim()).filter(Boolean);
      if (items.length > 16) throw new Error("At most 16 items (65,536 subsets)");
      const subs = Array.from({ length: 2 ** items.length }, (_, n) => items.filter((_, b) => (n >> b) & 1));
      return subs.sort((x, y) => x.length - y.length).map((s) => `{${s.join(d)}}`).join("\n");
    },
    tests: [[{ items: "a,b,c" }, "{}\n{a}\n{b}\n{c}\n{a,b}\n{a,c}\n{b,c}\n{a,b,c}"], [{ items: "" }, "{}"]],
  }),
  mk({
    id: "pseudo-random-number-generator", name: "Random Bytes Generator", summary: "Cryptographically secure random bytes, or a reproducible stream from a seed (ChaCha20).", group: "crypto",
    in: [{ name: "bytes", label: "Number of bytes", kind: "number", value: 32 }, { name: "output", kind: "choice", options: ["Hex", "Base64", "Integer", "Byte array"], value: "Hex" }, { name: "seed", label: "Seed (optional, makes output repeatable)" }],
    run: (i) => {
      const n = Math.max(0, Math.min(1 << 20, Number(i.bytes) | 0));
      const b = i.seed ? chacha20(sha256(new TextEncoder().encode(String(i.seed))), new Uint8Array(12), new Uint8Array(n)) : rand(n);
      return i.output === "Base64" ? b64(b) : i.output === "Integer" ? (n ? BigInt("0x" + hex(b)).toString() : "0") : i.output === "Byte array" ? `[${b.join(",")}]` : hex(b);
    },
    tests: [[{ seed: "utopia", bytes: 16 }, "c7be5c376dddc2eb1367892baf4038c8"], [{}, (o) => /^[0-9a-f]{64}$/.test(String(o))], [{ seed: "utopia", bytes: 2, output: "Integer" }, String(0xc7be)]],
  }),
];
