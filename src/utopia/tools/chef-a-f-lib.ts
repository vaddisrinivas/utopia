import { b64, hex, str, unb64, unhex, utf8, type Field, type Inputs, type Tool } from "./kit";
import { PI_HEX } from "./chef-a-f-pi";

// Shared bits for the chef-a-f tools: byte input/output formats, block cipher modes, Blowfish, DES, RC4.

export const FORMATS = ["UTF-8", "Hex", "Base64", "Latin-1"];
export const latin1 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
export const decode = (s: string, f = "UTF-8") =>
  f === "Hex" ? unhex(s) : f === "Base64" ? unb64(s) : f === "Latin-1" ? Uint8Array.from(s, (c) => c.charCodeAt(0) & 255) : utf8(s);
export const encode = (b: Uint8Array, f = "Hex") => (f === "Hex" ? hex(b) : f === "Base64" ? b64(b) : f === "Latin-1" ? latin1(b) : str(b));
/** A byte input: a text box plus its format. */
export const binIn = (name = "input", value = "UTF-8", label?: string): Field[] => [
  { name, kind: "long", label }, { name: `${name}Format`, label: `${label ?? "Input"} format`, kind: "choice", options: FORMATS, value },
];
export const bin = (i: Inputs, name = "input") => decode(String(i[name] ?? ""), i[`${name}Format`] ?? "UTF-8");
export const outIn = (value = "Hex"): Field => ({ name: "output", label: "Output format", kind: "choice", options: FORMATS, value });
export const out = (b: Uint8Array, i: Inputs) => encode(b, i.output ?? "Hex");
export const concat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) (o.set(x, p), (p += x.length)); return o; };
export const xor = (a: Uint8Array, b: Uint8Array) => a.map((x, i) => x ^ b[i % b.length]);
export const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const b64url = (b: Uint8Array) => b64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64url = (s: string) => unb64(s.replace(/-/g, "+").replace(/_/g, "/"));
export const fails = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

// Block cipher modes over any block function.
export const MODES = ["CBC", "ECB", "CFB", "OFB", "CTR"];
type Block = (b: Uint8Array) => Uint8Array;
export function blockMode(enc: Block, dec: Block, bs: number, mode: string, iv: Uint8Array, data: Uint8Array, encrypt: boolean, pad = true) {
  if (mode !== "ECB" && iv.length !== bs) throw new Error(`IV must be ${bs} bytes`);
  const o = new Uint8Array(encrypt && pad && (mode === "CBC" || mode === "ECB") ? (Math.floor(data.length / bs) + 1) * bs : data.length);
  if (mode === "CBC" || mode === "ECB") {
    let src = data;
    if (encrypt && pad) { src = new Uint8Array(o.length); src.set(data); src.fill(o.length - data.length, data.length); }
    if (src.length % bs) throw new Error(`Input must be a multiple of ${bs} bytes`);
    let prev = iv;
    for (let p = 0; p < src.length; p += bs) {
      const blk = src.subarray(p, p + bs);
      if (mode === "ECB") o.set(encrypt ? enc(blk) : dec(blk), p);
      else if (encrypt) o.set((prev = enc(xor(blk, prev))), p);
      else (o.set(xor(dec(blk), prev), p), (prev = blk));
    }
    if (!encrypt && pad && o.length) { const n = o[o.length - 1]; if (!n || n > bs || o.subarray(o.length - n).some((x) => x !== n)) throw new Error("Bad padding (wrong key or IV?)"); return o.slice(0, o.length - n); }
    return o;
  }
  let reg: Uint8Array = iv.slice();
  for (let p = 0; p < data.length; p += bs) {
    const ks = enc(reg), blk = data.subarray(p, p + bs), c = blk.map((x, k) => x ^ ks[k]);
    o.set(c, p);
    if (mode === "CFB") reg = encrypt ? padTo(c, bs, reg) : padTo(blk, bs, reg);
    else if (mode === "OFB") reg = ks;
    else for (let k = bs - 1; k >= 0 && ++reg[k] === 256; k--) reg[k] = 0;
  }
  return o;
}
const padTo = (b: Uint8Array, bs: number, prev: Uint8Array) => (b.length === bs ? b.slice() : concat(prev.subarray(b.length), b));

/** Inputs every block cipher tool shares. */
export const cipherIn = (keyHint: string, ivHint: string, encrypt: boolean): Field[] => [
  { name: "key", hint: keyHint }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" },
  { name: "iv", label: "IV", hint: ivHint }, { name: "ivFormat", label: "IV format", kind: "choice", options: FORMATS, value: "Hex" },
  { name: "mode", kind: "choice", options: MODES, value: "CBC" },
  ...binIn("input", encrypt ? "UTF-8" : "Hex"), outIn(encrypt ? "Hex" : "UTF-8"),
];
export const keyOf = (i: Inputs, n = "key") => decode(String(i[n] ?? ""), i[`${n}Format`] ?? "Hex");

// ---- Blowfish: P-array and S-boxes are the hex digits of pi.
/** Pi's hex digits with BigInt (Machin's formula). Slow on Hermes, so the app uses PI_HEX (generated from this; a test checks they agree). */
export function piBig(n = 18 + 1024) {
  const B = BigInt(n * 32 + 64), one = 1n << B;
  const atan = (x: bigint) => { let t = one / x, s = t, k = 1n; const x2 = x * x; for (let sign = -1n; t; sign = -sign) { t /= x2; k += 2n; s += (sign * t) / k; } return s; };
  const frac = 16n * atan(5n) - 4n * atan(239n) - 3n * one;
  return Uint32Array.from({ length: n }, (_, i) => Number((frac >> (B - 32n * BigInt(i + 1))) & 0xffffffffn));
}
let PI: Uint32Array | undefined;
export const piWords = () => (PI ??= Uint32Array.from(PI_HEX.match(/.{8}/g)!, (h) => parseInt(h, 16)));
export class Blowfish {
  P: Uint32Array; S: Uint32Array[];
  constructor(key?: Uint8Array) {
    const w = piWords();
    this.P = w.slice(0, 18);
    this.S = [0, 1, 2, 3].map((k) => w.slice(18 + k * 256, 18 + (k + 1) * 256));
    if (key) this.expand(key);
  }
  f(x: number) { const S = this.S; return ((((S[0][x >>> 24] + S[1][(x >>> 16) & 255]) | 0) ^ S[2][(x >>> 8) & 255]) + S[3][x & 255]) >>> 0; }
  enc(l: number, r: number): [number, number] {
    for (let i = 0; i < 16; i += 2) { l = (l ^ this.P[i]) >>> 0; r = (r ^ this.f(l)) >>> 0; r = (r ^ this.P[i + 1]) >>> 0; l = (l ^ this.f(r)) >>> 0; }
    return [(r ^ this.P[17]) >>> 0, (l ^ this.P[16]) >>> 0];
  }
  dec(l: number, r: number): [number, number] {
    for (let i = 17; i > 1; i -= 2) { l = (l ^ this.P[i]) >>> 0; r = (r ^ this.f(l)) >>> 0; r = (r ^ this.P[i - 1]) >>> 0; l = (l ^ this.f(r)) >>> 0; }
    return [(r ^ this.P[0]) >>> 0, (l ^ this.P[1]) >>> 0];
  }
  /** Key schedule; with a salt this is bcrypt's ExpandKey. */
  expand(key: Uint8Array, salt?: Uint8Array) {
    const word = (b: Uint8Array, at: { p: number }) => { let v = 0; for (let k = 0; k < 4; k++) (v = (v << 8) | b[at.p]), (at.p = (at.p + 1) % b.length); return v >>> 0; };
    const kAt = { p: 0 }, sAt = { p: 0 };
    for (let i = 0; i < 18; i++) this.P[i] = (this.P[i] ^ word(key, kAt)) >>> 0;
    let l = 0, r = 0;
    const next = () => { if (salt) { l = (l ^ word(salt, sAt)) >>> 0; r = (r ^ word(salt, sAt)) >>> 0; } [l, r] = this.enc(l, r); };
    for (let i = 0; i < 18; i += 2) (next(), (this.P[i] = l), (this.P[i + 1] = r));
    for (const s of this.S) for (let i = 0; i < 256; i += 2) (next(), (s[i] = l), (s[i + 1] = r));
  }
  block(b: Uint8Array, decrypt = false) {
    const v = new DataView(b.buffer, b.byteOffset, 8), [l, r] = (decrypt ? this.dec : this.enc).call(this, v.getUint32(0), v.getUint32(4)), o = new Uint8Array(8), w = new DataView(o.buffer);
    w.setUint32(0, l); w.setUint32(4, r);
    return o;
  }
}

// ---- DES (bit arrays: clear and fast enough for phone-sized inputs).
const T = (s: string) => s.split(/\s+/).map(Number);
const IP = T("58 50 42 34 26 18 10 2 60 52 44 36 28 20 12 4 62 54 46 38 30 22 14 6 64 56 48 40 32 24 16 8 57 49 41 33 25 17 9 1 59 51 43 35 27 19 11 3 61 53 45 37 29 21 13 5 63 55 47 39 31 23 15 7");
const FP = IP.map((_, i) => IP.indexOf(i + 1) + 1);
const E = T("32 1 2 3 4 5 4 5 6 7 8 9 8 9 10 11 12 13 12 13 14 15 16 17 16 17 18 19 20 21 20 21 22 23 24 25 24 25 26 27 28 29 28 29 30 31 32 1");
const P = T("16 7 20 21 29 12 28 17 1 15 23 26 5 18 31 10 2 8 24 14 32 27 3 9 19 13 30 6 22 11 4 25");
const PC1 = T("57 49 41 33 25 17 9 1 58 50 42 34 26 18 10 2 59 51 43 35 27 19 11 3 60 52 44 36 63 55 47 39 31 23 15 7 62 54 46 38 30 22 14 6 61 53 45 37 29 21 13 5 28 20 12 4");
const PC2 = T("14 17 11 24 1 5 3 28 15 6 21 10 23 19 12 4 26 8 16 7 27 20 13 2 41 52 31 37 47 55 30 40 51 45 33 48 44 49 39 56 34 53 46 42 50 36 29 32");
const SHIFTS = T("1 1 2 2 2 2 2 2 1 2 2 2 2 2 2 1");
const SB = [
  "14 4 13 1 2 15 11 8 3 10 6 12 5 9 0 7 0 15 7 4 14 2 13 1 10 6 12 11 9 5 3 8 4 1 14 8 13 6 2 11 15 12 9 7 3 10 5 0 15 12 8 2 4 9 1 7 5 11 3 14 10 0 6 13",
  "15 1 8 14 6 11 3 4 9 7 2 13 12 0 5 10 3 13 4 7 15 2 8 14 12 0 1 10 6 9 11 5 0 14 7 11 10 4 13 1 5 8 12 6 9 3 2 15 13 8 10 1 3 15 4 2 11 6 7 12 0 5 14 9",
  "10 0 9 14 6 3 15 5 1 13 12 7 11 4 2 8 13 7 0 9 3 4 6 10 2 8 5 14 12 11 15 1 13 6 4 9 8 15 3 0 11 1 2 12 5 10 14 7 1 10 13 0 6 9 8 7 4 15 14 3 11 5 2 12",
  "7 13 14 3 0 6 9 10 1 2 8 5 11 12 4 15 13 8 11 5 6 15 0 3 4 7 2 12 1 10 14 9 10 6 9 0 12 11 7 13 15 1 3 14 5 2 8 4 3 15 0 6 10 1 13 8 9 4 5 11 12 7 2 14",
  "2 12 4 1 7 10 11 6 8 5 3 15 13 0 14 9 14 11 2 12 4 7 13 1 5 0 15 10 3 9 8 6 4 2 1 11 10 13 7 8 15 9 12 5 6 3 0 14 11 8 12 7 1 14 2 13 6 15 0 9 10 4 5 3",
  "12 1 10 15 9 2 6 8 0 13 3 4 14 7 5 11 10 15 4 2 7 12 9 5 6 1 13 14 0 11 3 8 9 14 15 5 2 8 12 3 7 0 4 10 1 13 11 6 4 3 2 12 9 5 15 10 11 14 1 7 6 0 8 13",
  "4 11 2 14 15 0 8 13 3 12 9 7 5 10 6 1 13 0 11 7 4 9 1 10 14 3 5 12 2 15 8 6 1 4 11 13 12 3 7 14 10 15 6 8 0 5 9 2 6 11 13 8 1 4 10 7 9 5 0 15 14 2 3 12",
  "13 2 8 4 6 15 11 1 10 9 3 14 5 0 12 7 1 15 13 8 10 3 7 4 12 5 6 11 0 14 9 2 7 11 4 1 9 12 14 2 0 6 10 13 15 3 5 8 2 1 14 7 4 10 8 13 15 12 9 0 3 5 6 11",
].map(T);
const bits = (b: Uint8Array) => Array.from({ length: b.length * 8 }, (_, i) => (b[i >> 3] >> (7 - (i & 7))) & 1);
const unbits = (a: number[]) => Uint8Array.from({ length: a.length / 8 }, (_, i) => a.slice(i * 8, i * 8 + 8).reduce((v, x) => (v << 1) | x, 0));
const perm = (a: number[], t: number[]) => t.map((i) => a[i - 1]);
export function desKeys(key: Uint8Array) {
  if (key.length !== 8) throw new Error("DES key must be 8 bytes");
  let cd = perm(bits(key), PC1);
  return SHIFTS.map((s) => {
    const c = cd.slice(0, 28), d = cd.slice(28);
    cd = [...c.slice(s), ...c.slice(0, s), ...d.slice(s), ...d.slice(0, s)];
    return perm(cd, PC2);
  });
}
export function desBlock(keys: number[][], block: Uint8Array, decrypt = false) {
  const x = perm(bits(block), IP);
  let l = x.slice(0, 32), r = x.slice(32);
  for (let n = 0; n < 16; n++) {
    const k = keys[decrypt ? 15 - n : n], e = perm(r, E).map((b, i) => b ^ k[i]), s: number[] = [];
    for (let j = 0; j < 8; j++) {
      const g = e.slice(j * 6, j * 6 + 6), v = SB[j][((g[0] << 1) | g[5]) * 16 + ((g[1] << 3) | (g[2] << 2) | (g[3] << 1) | g[4])];
      s.push((v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, v & 1);
    }
    [l, r] = [r, perm(s, P).map((b, i) => b ^ l[i])];
  }
  return unbits(perm([...r, ...l], FP));
}

/** RC4 keystream applied to data; `rounds` repeats the key schedule (CipherSaber-2). */
export function rc4(key: Uint8Array, data: Uint8Array, rounds = 1) {
  const S = Uint8Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let r = 0; r < rounds; r++) for (let i = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; [S[i], S[j]] = [S[j], S[i]]; }
  let a = 0; j = 0;
  return data.map((x) => { a = (a + 1) & 255; j = (j + S[a]) & 255; [S[a], S[j]] = [S[j], S[a]]; return x ^ S[(S[a] + S[j]) & 255]; });
}

/** Fill in each input's default value (the app's form does this; direct calls don't). */
export const withDefaults = (t: Tool): Tool => ({
  ...t,
  run: (i) => { const o: Inputs = {}; for (const f of t.in) if (f.value !== undefined) o[f.name] = f.value; for (const k in i) if (i[k] !== undefined) o[k] = i[k]; return t.run(o); },
});
