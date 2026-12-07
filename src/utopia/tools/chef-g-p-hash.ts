import { blake2b, blake2s } from "@noble/hashes/blake2.js";
import { md5, ripemd160, sha1 } from "@noble/hashes/legacy.js";
import { sha224, sha256, sha384, sha512, sha512_224, sha512_256 } from "@noble/hashes/sha2.js";
import { keccak_224, keccak_256, keccak_384, keccak_512, sha3_224, sha3_256, sha3_384, sha3_512, shake128, shake256 } from "@noble/hashes/sha3.js";
import { b64, hex, utf8, type Tool } from "./kit";
import { concat, dataIn, inBytes, latin1, mk, rotl } from "./chef-g-p-lib";
import { gost94, streebog } from "./chef-g-p-gost";

// ---------- MD2 (RFC 1319) ----------
const MD2S = [41, 46, 67, 201, 162, 216, 124, 1, 61, 54, 84, 161, 236, 240, 6, 19, 98, 167, 5, 243, 192, 199, 115, 140, 152, 147, 43, 217, 188, 76, 130, 202, 30, 155, 87, 60, 253, 212, 224, 22, 103, 66, 111, 24, 138, 23, 229, 18, 190, 78, 196, 214, 218, 158, 222, 73, 160, 251, 245, 142, 187, 47, 238, 122, 169, 104, 121, 145, 21, 178, 7, 63, 148, 194, 16, 137, 11, 34, 95, 33, 128, 127, 93, 154, 90, 144, 50, 39, 53, 62, 204, 231, 191, 247, 151, 3, 255, 25, 48, 179, 72, 165, 181, 209, 215, 94, 146, 42, 172, 86, 170, 198, 79, 184, 56, 210, 150, 164, 125, 182, 118, 252, 107, 226, 156, 116, 4, 241, 69, 157, 112, 89, 100, 113, 135, 32, 134, 91, 207, 101, 230, 45, 168, 2, 27, 96, 37, 173, 174, 176, 185, 246, 28, 70, 97, 105, 52, 64, 126, 15, 85, 71, 163, 35, 221, 81, 175, 58, 195, 92, 249, 206, 186, 197, 234, 38, 44, 83, 13, 110, 133, 40, 132, 9, 211, 223, 205, 244, 65, 129, 77, 82, 106, 220, 55, 200, 108, 193, 171, 250, 36, 225, 123, 8, 12, 189, 177, 74, 120, 136, 149, 139, 227, 99, 232, 109, 233, 203, 213, 254, 59, 0, 29, 57, 242, 239, 183, 14, 102, 88, 208, 228, 166, 119, 114, 248, 235, 117, 75, 10, 49, 68, 80, 180, 143, 237, 31, 26, 219, 153, 141, 51, 159, 17, 131, 20];
export function md2(msg: Uint8Array, rounds = 18) {
  const pad = 16 - (msg.length % 16), m = concat(msg, new Uint8Array(pad).fill(pad));
  const c = new Uint8Array(16);
  for (let i = 0, l = 0; i < m.length; i += 16) for (let j = 0; j < 16; j++) l = c[j] ^= MD2S[m[i + j] ^ l];
  const all = concat(m, c), x = new Uint8Array(48);
  for (let i = 0; i < all.length; i += 16) {
    for (let j = 0; j < 16; j++) (x[16 + j] = all[i + j]), (x[32 + j] = x[16 + j] ^ x[j]);
    for (let r = 0, t = 0; r < rounds; r++) { for (let k = 0; k < 48; k++) t = x[k] ^= MD2S[t]; t = (t + r) & 255; }
  }
  return x.slice(0, 16);
}

// ---------- MD4 (RFC 1320) ----------
export function md4(msg: Uint8Array) {
  const n = msg.length, m = new Uint8Array(((n + 8) >> 6) * 64 + 64);
  m.set(msg); m[n] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(m.length - 8, (n * 8) >>> 0, true); dv.setUint32(m.length - 4, Math.floor(n / 0x20000000), true);
  let [a, b, c, d] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  const F = (x: number, y: number, z: number) => (x & y) | (~x & z), G = (x: number, y: number, z: number) => (x & y) | (x & z) | (y & z), H = (x: number, y: number, z: number) => x ^ y ^ z;
  for (let o = 0; o < m.length; o += 64) {
    const X = Array.from({ length: 16 }, (_, i) => dv.getUint32(o + i * 4, true));
    const [aa, bb, cc, dd] = [a, b, c, d];
    const step = (f: typeof F, k: number, s: number, add: number) => { const t = rotl((a + f(b, c, d) + X[k] + add) >>> 0, s); [a, b, c, d] = [d, t, b, c]; };
    for (let i = 0; i < 16; i++) step(F, i, [3, 7, 11, 19][i % 4], 0);
    for (let i = 0; i < 16; i++) step(G, (i % 4) * 4 + (i >> 2), [3, 5, 9, 13][i % 4], 0x5a827999);
    for (let i = 0; i < 16; i++) step(H, [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15][i], [3, 9, 11, 15][i % 4], 0x6ed9eba1);
    [a, b, c, d] = [(a + aa) >>> 0, (b + bb) >>> 0, (c + cc) >>> 0, (d + dd) >>> 0];
  }
  const out = new DataView(new ArrayBuffer(16));
  [a, b, c, d].forEach((v, i) => out.setUint32(i * 4, v, true));
  return new Uint8Array(out.buffer);
}

// ---------- HAS-160 (Korean TTAS.KO-12.0011/R2) ----------
const HAS_L = [[18, 0, 1, 2, 3, 19, 4, 5, 6, 7, 16, 8, 9, 10, 11, 17, 12, 13, 14, 15], [18, 3, 6, 9, 12, 19, 15, 2, 5, 8, 16, 11, 14, 1, 4, 17, 7, 10, 13, 0], [18, 12, 5, 14, 7, 19, 0, 9, 2, 11, 16, 4, 13, 6, 15, 17, 8, 1, 10, 3], [18, 7, 2, 13, 8, 19, 3, 14, 9, 4, 16, 15, 10, 5, 0, 17, 11, 6, 1, 12]];
const HAS_X = [[[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15]], [[3, 6, 9, 12], [15, 2, 5, 8], [11, 14, 1, 4], [7, 10, 13, 0]], [[12, 5, 14, 7], [0, 9, 2, 11], [4, 13, 6, 15], [8, 1, 10, 3]], [[7, 2, 13, 8], [3, 14, 9, 4], [15, 10, 5, 0], [11, 6, 1, 12]]];
const HAS_S1 = [5, 11, 7, 15, 6, 13, 8, 14, 7, 12, 9, 11, 8, 15, 6, 12, 9, 14, 5, 13], HAS_S2 = [10, 17, 25, 30], HAS_K = [0, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc];
export function has160(msg: Uint8Array) {
  const n = msg.length, m = new Uint8Array(((n + 8) >> 6) * 64 + 64);
  m.set(msg); m[n] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(m.length - 8, (n * 8) >>> 0, true); dv.setUint32(m.length - 4, Math.floor(n / 0x20000000), true);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const F = [(x: number, y: number, z: number) => (x & y) | (~x & z), (x: number, y: number, z: number) => x ^ y ^ z, (x: number, y: number, z: number) => y ^ (x | ~z), (x: number, y: number, z: number) => x ^ y ^ z];
  for (let o = 0; o < m.length; o += 64) {
    const X = Array.from({ length: 20 }, (_, i) => (i < 16 ? dv.getUint32(o + i * 4, true) : 0));
    let [a, b, c, d, e] = h;
    for (let r = 0; r < 4; r++) {
      HAS_X[r].forEach((ix, k) => (X[16 + k] = ix.reduce((s, j) => s ^ X[j], 0)));
      for (let j = 0; j < 20; j++) {
        const t = (rotl(a, HAS_S1[j]) + F[r](b, c, d) + e + X[HAS_L[r][j]] + HAS_K[r]) >>> 0;
        [a, b, c, d, e] = [t, a, rotl(b, HAS_S2[r]), c, d];
      }
    }
    [a, b, c, d, e].forEach((v, i) => (h[i] = (h[i] + v) >>> 0));
  }
  const out = new DataView(new ArrayBuffer(20));
  h.forEach((v, i) => out.setUint32(i * 4, v, true));
  return new Uint8Array(out.buffer);
}

// ---------- MD6 (Rivest et al., 2008), 64-bit words as BigInt ----------
const M64 = (1n << 64n) - 1n;
const MD6_Q = ["7311c2812425cfa0", "6432286434aac8e7", "b60450e9ef68b7c1", "e8fb23908d9f06f1", "dd2e76cba691e5bf", "0cd0d63b2c30bc41", "1f8ccf6823058f8a", "54e5ed5b88e3775d", "4ad12aae0a6d6031", "3e7f16bb88222e0d", "8af8671d3fb50c2c", "995ad1178bd25c31", "c878c1dd04c4b633", "3b72066c7a1552ac", "0d6f3522631effcb"].map((h) => BigInt("0x" + h));
const MD6_R = [10, 5, 13, 10, 11, 12, 2, 7, 14, 15, 7, 13, 11, 7, 6, 12].map(BigInt), MD6_LS = [11, 24, 9, 16, 15, 9, 27, 15, 6, 2, 29, 8, 15, 5, 31, 9].map(BigInt);
const MD6_T = [17, 18, 21, 31, 67, 89];
function md6Compress(N: bigint[], r: number) {
  const n = 89, A = N.slice();
  let S = 0x0123456789abcdefn;
  for (let j = 0, i = n; j < r; j++) {
    for (let s = 0; s < 16; s++, i++) {
      let x = S ^ A[i - MD6_T[5]] ^ A[i - MD6_T[0]];
      x ^= (A[i - MD6_T[1]] & A[i - MD6_T[2]]) ^ (A[i - MD6_T[3]] & A[i - MD6_T[4]]);
      x ^= x >> MD6_R[s];
      A[i] = x ^ ((x << MD6_LS[s]) & M64);
    }
    S = (((S << 1n) & M64) | (S >> 63n)) ^ (S & 0x7311c2812425cfa0n);
  }
  return A.slice(A.length - 16);
}
const words = (b: Uint8Array) => Array.from({ length: b.length / 8 }, (_, i) => BigInt("0x" + hex(b.subarray(i * 8, i * 8 + 8))));
export function md6(msg: Uint8Array, d = 256, key = new Uint8Array(), levels = 64) {
  if (d < 1 || d > 512) throw new Error("Size must be 1–512 bits");
  if (key.length > 64) throw new Error("Key is at most 64 bytes");
  const r = key.length ? Math.max(80, 40 + Math.floor(d / 4)) : 40 + Math.floor(d / 4);
  const K = words(concat(key, new Uint8Array(64 - key.length)));
  const cw = (ell: number, i: number, p: number, z: number) => {
    const U = (BigInt(ell) << 56n) | BigInt(i);
    const V = (BigInt(r) << 48n) | (BigInt(levels) << 40n) | (BigInt(z) << 36n) | (BigInt(p) << 20n) | (BigInt(key.length) << 12n) | BigInt(d);
    return [U, V];
  };
  let data = msg, ell = 1;
  for (;;) {
    const blocks = Math.max(1, Math.ceil(data.length / 512)), out: bigint[] = [];
    const z = blocks === 1 ? 1 : 0;
    if (ell > levels) throw new Error("Sequential MD6 mode is not supported; use L = 64");
    for (let i = 0; i < blocks; i++) {
      const chunk = data.subarray(i * 512, i * 512 + 512), p = (512 - chunk.length) * 8;
      const B = words(concat(chunk, new Uint8Array(512 - chunk.length)));
      out.push(...md6Compress([...MD6_Q, ...K, ...cw(ell, i, p, z), ...B], r));
    }
    data = Uint8Array.from(out.flatMap((w) => Array.from({ length: 8 }, (_, k) => Number((w >> BigInt(56 - 8 * k)) & 255n))));
    if (z) break;
    ell++;
  }
  // The hash is the last d bits of the final 1024-bit chaining value.
  const full = BigInt("0x" + hex(data)) & ((1n << BigInt(d)) - 1n);
  const nb = Math.ceil(d / 8);
  return Uint8Array.from({ length: nb }, (_, k) => Number((full >> BigInt(8 * (nb - 1 - k))) & 255n));
}

// ---------- DES (FIPS 46-3), for LM hashes ----------
const DES_IP = [58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8, 57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3, 61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7];
const DES_FP = DES_IP.map((_, i) => DES_IP.indexOf(i + 1) + 1);
const DES_E = [32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1];
const DES_P = [16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25];
const DES_PC1 = [57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36, 63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4];
const DES_PC2 = [14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32];
const DES_SH = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const DES_S = [
  "e4d12fb83a6c5907 0f74e2d1a6cb9538 41e8d62bfc973a50 fc8249175b3ea06d", "f18e6b34972dc05a 3d47f28ec01a69b5 0e7ba4d158c6932f d8a13f42b67c05e9",
  "a09e63f51dc7b428 d709346a285ecbf1 d6498f30b12c5ae7 1ad069874fe3b52c", "7de3069a1285bc4f d8b56f03472c1ae9 a690cb7df13e5284 3f06a1d8945bc72e",
  "2c417ab6853fd0e9 eb2c47d150fa3986 421bad78f9c5630e b8c71e2d6f09a453", "c1af92680d34e75b af427c9561de0b38 9ef528c3704a1db6 432c95fabe17608d",
  "4b2ef08d3c975a61 d0b7491ae35c2f86 14bdc37eaf680592 6bd814a7950fe23c", "d2846fb1a93e50c7 1fd8a374c56b0e92 7b419ce206adf358 21e74a8dfc90356b",
].map((s) => Array.from(s.replace(/ /g, ""), (c) => parseInt(c, 16)));
const bits = (b: Uint8Array) => Array.from({ length: b.length * 8 }, (_, i) => (b[i >> 3] >> (7 - (i & 7))) & 1);
const unbits = (a: number[]) => Uint8Array.from({ length: a.length / 8 }, (_, i) => a.slice(i * 8, i * 8 + 8).reduce((n, x) => n * 2 + x, 0));
export function desBlock(key: Uint8Array, block: Uint8Array, decrypt = false) {
  const kb = bits(key), cd = DES_PC1.map((p) => kb[p - 1]), subkeys: number[][] = [];
  let C = cd.slice(0, 28), D = cd.slice(28);
  for (const s of DES_SH) { C = [...C.slice(s), ...C.slice(0, s)]; D = [...D.slice(s), ...D.slice(0, s)]; const k = [...C, ...D]; subkeys.push(DES_PC2.map((p) => k[p - 1])); }
  if (decrypt) subkeys.reverse();
  const pb = bits(block), ip = DES_IP.map((p) => pb[p - 1]);
  let L = ip.slice(0, 32), R = ip.slice(32);
  for (const k of subkeys) {
    const e = DES_E.map((p, i) => R[p - 1] ^ k[i]), f: number[] = [];
    for (let s = 0; s < 8; s++) {
      const six = e.slice(s * 6, s * 6 + 6), v = DES_S[s][((six[0] << 1) | six[5]) * 16 + ((six[1] << 3) | (six[2] << 2) | (six[3] << 1) | six[4])];
      f.push((v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, v & 1);
    }
    [L, R] = [R, L.map((x, i) => x ^ f[DES_P[i] - 1])];
  }
  const pre = [...R, ...L];
  return unbits(DES_FP.map((p) => pre[p - 1]));
}
/** 7 key bytes → 8 DES key bytes (parity bits left as zero; DES ignores them). */
const des7 = (k: Uint8Array) => { const b = bits(k), o: number[] = []; for (let i = 0; i < 8; i++) o.push(...b.slice(i * 7, i * 7 + 7), 0); return unbits(o); };
export const lmHash = (pw: string) => {
  const p = new Uint8Array(14); p.set(latin1(pw.toUpperCase()).slice(0, 14));
  const magic = latin1("KGS!@#$%");
  return concat(desBlock(des7(p.subarray(0, 7)), magic), desBlock(des7(p.subarray(7)), magic));
};
const utf16le = (s: string) => Uint8Array.from(Array.from(s).flatMap((ch) => { const out: number[] = []; for (const c of ch) for (let i = 0; i < c.length; i++) out.push(c.charCodeAt(i) & 255, c.charCodeAt(i) >> 8); return out; }));
export const ntHash = (pw: string) => md4(utf16le(pw));

// ---------- MurmurHash3 x86 32-bit ----------
export function murmur3(b: Uint8Array, seed = 0) {
  const c1 = 0xcc9e2d51, c2 = 0x1b873593, n = b.length & ~3;
  let h = seed >>> 0;
  for (let i = 0; i < n; i += 4) {
    let k = b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
    k = Math.imul(rotl(Math.imul(k, c1), 15), c2);
    h = (Math.imul(rotl(h ^ k, 13), 5) + 0xe6546b64) >>> 0;
  }
  let k = 0;
  switch (b.length & 3) { case 3: k ^= b[n + 2] << 16; // falls through
    case 2: k ^= b[n + 1] << 8; // falls through
    case 1: k ^= b[n]; h ^= Math.imul(rotl(Math.imul(k, c1), 15), c2); }
  h ^= b.length;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// ---------- Checksums ----------
type Crc = { w: number; poly: bigint; init: bigint; refin: boolean; refout: boolean; xor: bigint };
const reflect = (v: bigint, w: number) => { let r = 0n; for (let i = 0; i < w; i++) if ((v >> BigInt(i)) & 1n) r |= 1n << BigInt(w - 1 - i); return r; };
export function crc(b: Uint8Array, p: Crc) {
  const W = BigInt(p.w), top = 1n << (W - 1n), mask = (1n << W) - 1n;
  let c = p.init;
  for (const x of b) {
    const byte = BigInt(p.refin ? Number(reflect(BigInt(x), 8)) : x);
    c ^= byte << (W - 8n);
    for (let i = 0; i < 8; i++) c = c & top ? ((c << 1n) ^ p.poly) & mask : (c << 1n) & mask;
  }
  if (p.refout) c = reflect(c, p.w);
  return (c ^ p.xor) & mask;
}
const C = (w: number, poly: number | bigint, init: number | bigint, refin: boolean, refout: boolean, xor: number | bigint): Crc => ({ w, poly: BigInt(poly), init: BigInt(init), refin, refout, xor: BigInt(xor) });
export const CRCS: Record<string, Crc> = {
  "CRC-8": C(8, 0x07, 0, false, false, 0), "CRC-8/MAXIM": C(8, 0x31, 0, true, true, 0),
  "CRC-16/ARC": C(16, 0x8005, 0, true, true, 0), "CRC-16/CCITT-FALSE": C(16, 0x1021, 0xffff, false, false, 0), "CRC-16/XMODEM": C(16, 0x1021, 0, false, false, 0),
  "CRC-16/KERMIT": C(16, 0x1021, 0, true, true, 0), "CRC-16/MODBUS": C(16, 0x8005, 0xffff, true, true, 0), "CRC-16/X-25": C(16, 0x1021, 0xffff, true, true, 0xffff),
  "CRC-24/OPENPGP": C(24, 0x864cfb, 0xb704ce, false, false, 0),
  "CRC-32": C(32, 0x04c11db7, 0xffffffff, true, true, 0xffffffff), "CRC-32C": C(32, 0x1edc6f41, 0xffffffff, true, true, 0xffffffff), "CRC-32/BZIP2": C(32, 0x04c11db7, 0xffffffff, false, false, 0xffffffff), "CRC-32/MPEG-2": C(32, 0x04c11db7, 0xffffffff, false, false, 0),
  "CRC-64/ECMA-182": C(64, 0x42f0e1eba9ea3693n, 0, false, false, 0), "CRC-64/XZ": C(64, 0x42f0e1eba9ea3693n, 0xffffffffffffffffn, true, true, 0xffffffffffffffffn),
};
const crcHex = (b: Uint8Array, name: string) => crc(b, CRCS[name]).toString(16).padStart(CRCS[name].w / 4, "0");
export const adler32 = (b: Uint8Array) => { let a = 1, s = 0; for (const x of b) (a = (a + x) % 65521), (s = (s + a) % 65521); return ((s << 16) | a) >>> 0; };
const fletcher = (b: Uint8Array, bitsW: number) => {
  // Words are little-endian and the last one is zero-padded.
  const bytes = bitsW / 16, m = 2 ** (bitsW / 2) - 1;
  let a = 0, c = 0;
  for (let i = 0; i < b.length; i += bytes) {
    let w = 0;
    for (let k = bytes - 1; k >= 0; k--) w = w * 256 + (b[i + k] ?? 0);
    a = (a + w) % m; c = (c + a) % m;
  }
  return (BigInt(c) << BigInt(bitsW / 2)) | BigInt(a);
};
const fletcher8 = (b: Uint8Array) => { let a = 0, c = 0; for (const x of b) (a = (a + x) % 15), (c = (c + a) % 15); return (c << 4) | a; };
const bsd = (b: Uint8Array) => { let s = 0; for (const x of b) s = (((s >> 1) | ((s & 1) << 15)) + x) & 0xffff; return s; };
const h = (n: number | bigint, w: number) => n.toString(16).padStart(w, "0");
export const checksums = (b: Uint8Array): Record<string, string> => ({
  "Adler-32": h(adler32(b), 8), "Fletcher-8": h(fletcher8(b), 2), "Fletcher-16": h(fletcher(b, 16), 4), "Fletcher-32": h(fletcher(b, 32), 8), "Fletcher-64": h(fletcher(b, 64), 16), "BSD checksum": h(bsd(b), 4),
  ...Object.fromEntries(Object.keys(CRCS).map((k) => [k, crcHex(b, k)])),
});

// ---------- Hash table ----------
export const HASHES: Record<string, (b: Uint8Array) => Uint8Array> = {
  MD2: (b) => md2(b), MD4: md4, MD5: md5, "MD6-256": (b) => md6(b, 256), SHA1: sha1, "SHA-224": sha224, "SHA-256": sha256, "SHA-384": sha384, "SHA-512": sha512,
  "SHA-512/224": sha512_224, "SHA-512/256": sha512_256, "SHA3-224": sha3_224, "SHA3-256": sha3_256, "SHA3-384": sha3_384, "SHA3-512": sha3_512,
  "Keccak-224": keccak_224, "Keccak-256": keccak_256, "Keccak-384": keccak_384, "Keccak-512": keccak_512, "SHAKE128 (256 bits)": (b) => shake128(b, { dkLen: 32 }), "SHAKE256 (512 bits)": (b) => shake256(b, { dkLen: 64 }),
  "RIPEMD-160": ripemd160, "BLAKE2b-512": (b) => blake2b(b), "BLAKE2b-256": (b) => blake2b(b, { dkLen: 32 }), "BLAKE2s-256": (b) => blake2s(b), "HAS-160": has160,
  "Streebog-256": (b) => streebog(b, 256), "Streebog-512": (b) => streebog(b, 512), "GOST R 34.11-94": (b) => gost94(b),
};

const A = utf8("abc"), E = new Uint8Array();
export const tools: Tool[] = [
  mk({
    id: "generate-all-hashes", name: "Generate All Hashes", summary: "Hash the input with every supported algorithm at once.", group: "crypto",
    in: [...dataIn(), { name: "checksums", label: "Include checksums", kind: "bool", value: false }],
    run: (i) => { const b = inBytes(i); return [...Object.entries(HASHES).map(([k, f]) => `${k}: ${hex(f(b))}`), ...(i.checksums ? Object.entries(checksums(b)).map(([k, v]) => `${k}: ${v}`) : [])].join("\n"); },
    tests: [[{ input: "abc" }, (o) => String(o).includes("MD5: 900150983cd24fb0d6963f7d28e17f72") && String(o).includes("SHA-256: ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") && String(o).includes("MD4: a448017aaf21d8525fc10ae87aa6729d")],
      [{ input: "", checksums: true }, (o) => String(o).includes("MD2: 8350e5a3e24c153df2275c9f80692773") && String(o).includes("CRC-32: 00000000")]],
  }),
  mk({
    id: "generate-all-checksums", name: "Generate All Checksums", summary: "Adler, Fletcher, BSD and the common CRC-8/16/24/32/64 variants in one go.", group: "crypto",
    in: dataIn(),
    run: (i) => Object.entries(checksums(inBytes(i))).map(([k, v]) => `${k}: ${v}`).join("\n"),
    tests: [[{ input: "123456789" }, (o) => ["CRC-8: f4", "CRC-16/ARC: bb3d", "CRC-16/CCITT-FALSE: 29b1", "CRC-16/XMODEM: 31c3", "CRC-16/MODBUS: 4b37", "CRC-24/OPENPGP: 21cf02", "CRC-32: cbf43926", "CRC-32C: e3069283", "CRC-64/ECMA-182: 6c40df5f0b497347", "CRC-64/XZ: 995dc9bbdf1939fa"].every((s) => String(o).includes(s))],
      [{ input: "abcde" }, (o) => ["Fletcher-16: c8f0", "Fletcher-32: f04fc729", "Fletcher-64: c8c6c527646362c6"].every((s) => String(o).includes(s))],
      [{ input: "Wikipedia" }, (o) => String(o).includes("Adler-32: 11e60398")]],
  }),
  mk({
    id: "hash-text", name: "Hash Text", summary: "Hash text with MD5, SHA-1, SHA-2, SHA-3 or RIPEMD-160 and pick the digest encoding.", group: "crypto",
    in: [{ name: "text", kind: "long" }, { name: "encoding", label: "Digest encoding", kind: "choice", options: ["Hex", "Base64", "Base64url", "Binary"], value: "Hex" }],
    run: (i) => {
      const b = utf8(String(i.text ?? ""));
      const enc = (d: Uint8Array) => (i.encoding === "Base64" ? b64(d) : i.encoding === "Base64url" ? b64(d).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : i.encoding === "Binary" ? Array.from(d, (x) => x.toString(2).padStart(8, "0")).join("") : hex(d));
      return Object.fromEntries((["MD5", "SHA1", "SHA-256", "SHA-224", "SHA-512", "SHA-384", "SHA3-512", "RIPEMD-160"] as const).map((k) => [k, enc(HASHES[k](b))]));
    },
    tests: [[{ text: "abc" }, (o) => (o as Record<string, string>).MD5 === "900150983cd24fb0d6963f7d28e17f72" && (o as Record<string, string>)["RIPEMD-160"] === "8eb208f7e05d987a9b044a8e98c6b087f15a0bfc"],
      [{ text: "", encoding: "Base64" }, (o) => (o as Record<string, string>)["SHA-256"] === "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU="]],
  }),
  mk({
    id: "md2", name: "MD2", summary: "MD2 message digest (RFC 1319), with an adjustable round count.", group: "crypto",
    in: [...dataIn(), { name: "rounds", kind: "number", value: 18 }],
    run: (i) => hex(md2(inBytes(i), Number(i.rounds))),
    tests: [[{ input: "" }, "8350e5a3e24c153df2275c9f80692773"], [{ input: "abc" }, "da853b0d3f88d99b30283a69e6ded6bb"], [{ input: "message digest" }, "ab4f496bfb2a530b219ff33031fe06b0"]],
  }),
  mk({
    id: "md4", name: "MD4", summary: "MD4 message digest (RFC 1320).", group: "crypto", in: dataIn(),
    run: (i) => hex(md4(inBytes(i))),
    tests: [[{ input: "" }, "31d6cfe0d16ae931b73c59d7e0c089c0"], [{ input: "abc" }, "a448017aaf21d8525fc10ae87aa6729d"], [{ input: "12345678901234567890123456789012345678901234567890123456789012345678901234567890" }, "e33b4ddc9c38f2199c3e7b164fcc0536"]],
  }),
  mk({
    id: "md6", name: "MD6", summary: "MD6 hash with any output size, optional key and tree height.", group: "crypto",
    in: [...dataIn(), { name: "size", label: "Size (bits)", kind: "number", value: 256 }, { name: "levels", label: "Levels (L)", kind: "number", value: 64 }, { name: "key", label: "Key (UTF-8)" }],
    run: (i) => hex(md6(inBytes(i), Number(i.size), utf8(String(i.key ?? "")), Number(i.levels))),
    tests: [[{ input: "abc" }, "230637d4e6845cf0d092b558e87625f03881dd53a7439da34cf3b94ed0d8b2c5"], [{ input: "The quick brown fox jumps over the lazy dog" }, "977592608c45c9923340338450fdcccc21a68888e1e6350e133c5186cd9736ee"], [{ input: "" }, "bca38b24a804aa37d821d31af00f5598230122c5bbfc4c4ad5ed40e4258f04ca"]],
  }),
  mk({
    id: "has160", name: "HAS-160", summary: "Korean HAS-160 hash (160-bit).", group: "crypto", in: dataIn(),
    run: (i) => hex(has160(inBytes(i))),
    tests: [[{ input: "" }, "307964ef34151d37c8047adec7ab50f4ff89762d"], [{ input: "abc" }, "975e810488cf2a3d49838478124afce4b1c78804"], [{ input: "a".repeat(80) }, (o) => String(o).length === 40]],
  }),
  mk({
    id: "keccak", name: "Keccak", summary: "Original Keccak hash (as used by Ethereum), 224–512 bits.", group: "crypto",
    in: [...dataIn(), { name: "size", kind: "choice", options: ["224", "256", "384", "512"], value: "256" }],
    run: (i) => hex(({ 224: keccak_224, 256: keccak_256, 384: keccak_384, 512: keccak_512 } as Record<string, (b: Uint8Array) => Uint8Array>)[String(i.size)](inBytes(i))),
    tests: [[{ input: "" }, "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"], [{ input: "abc", size: "512" }, "18587dc2ea106b9a1563e32b3312421ca164c7f1f07bc922a9c83d77cea3a1e5d0c69910739025372dc14ac9642629379540c17e2a65b19d77aa511a9d00bb96"]],
  }),
  mk({
    id: "murmur-hash3", name: "MurmurHash3", summary: "32-bit MurmurHash3 (x86) with a seed; shown as unsigned, signed and hex.", group: "crypto",
    in: [...dataIn(), { name: "seed", kind: "number", value: 0 }],
    run: (i) => { const v = murmur3(inBytes(i), Number(i.seed) || 0); return { unsigned: v, signed: v | 0, hex: v.toString(16).padStart(8, "0") }; },
    tests: [[{ input: "hello" }, { unsigned: 613153351, signed: 613153351, hex: "248bfa47" }], [{ input: "The quick brown fox jumps over the lazy dog" }, (o) => (o as { hex: string }).hex === "2e4ff723"], [{ input: "" , seed: 1 }, (o) => (o as { hex: string }).hex === "514e28b7"]],
  }),
  mk({
    id: "nthash", name: "NT Hash", summary: "Windows NTLM password hash: MD4 of the UTF-16LE password.", group: "crypto",
    in: [{ name: "password", kind: "text" }],
    run: (i) => hex(ntHash(String(i.password ?? ""))).toUpperCase(),
    tests: [[{ password: "password" }, "8846F7EAEE8FB117AD06BDD830B7586C"], [{ password: "" }, "31D6CFE0D16AE931B73C59D7E0C089C0"]],
  }),
  mk({
    id: "lmhash", name: "LM Hash", summary: "Legacy LAN Manager password hash (two DES halves of the uppercased password).", group: "crypto",
    in: [{ name: "password", kind: "text" }],
    run: (i) => hex(lmHash(String(i.password ?? ""))).toUpperCase(),
    tests: [[{ password: "password" }, "E52CAC67419A9A224A3B108F3FA6CB6D"], [{ password: "" }, "AAD3B435B51404EEAAD3B435B51404EE"]],
  }),
];
