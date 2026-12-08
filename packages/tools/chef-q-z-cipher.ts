import { sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { b64, hex, unb64, unhex, utf8, type Field, type Inputs, type Out, type Tool } from "./kit";
import { binIn, bytesOf, concat, emit, keyIn, latin1, outIn, read, T } from "./chef-q-z";
import { fromBig, toBig } from "./chef-q-z-encode";

// Ciphers: block ciphers with modes, stream ciphers, RSA, SM2 and XOR tools. All hand-written.

const rol = (x: number, n: number) => ((x << (n & 31)) | (x >>> ((32 - (n & 31)) & 31))) >>> 0;
const ror = (x: number, n: number) => rol(x, 32 - (n & 31));
const le32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const be32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const putLe = (o: Uint8Array, at: number, v: number) => { o[at] = v; o[at + 1] = v >>> 8; o[at + 2] = v >>> 16; o[at + 3] = v >>> 24; };
const putBe = (o: Uint8Array, at: number, v: number) => { o[at] = v >>> 24; o[at + 1] = v >>> 16; o[at + 2] = v >>> 8; o[at + 3] = v; };

// ---- Block cipher modes ----
type Block = { size: number; enc(b: Uint8Array): Uint8Array; dec(b: Uint8Array): Uint8Array };
const MODES = ["CBC", "ECB", "CFB", "OFB", "CTR"];
function crypt(c: Block, data: Uint8Array, iv: Uint8Array, mode: string, decrypt: boolean, pad: boolean): Uint8Array {
  const n = c.size, xor = (a: Uint8Array, b: Uint8Array) => a.map((x, i) => x ^ b[i]);
  if (mode !== "ECB" && iv.length !== n) throw new Error(`IV must be ${n} bytes`);
  if (mode === "ECB" || mode === "CBC") {
    if (!decrypt && pad) { const p = n - (data.length % n); data = concat(data, new Uint8Array(p).fill(p)); }
    if (data.length % n) throw new Error(`data must be a multiple of ${n} bytes (or turn on padding)`);
    const out = new Uint8Array(data.length);
    let prev = iv;
    for (let i = 0; i < data.length; i += n) {
      const blk = data.subarray(i, i + n);
      if (mode === "ECB") out.set(decrypt ? c.dec(blk) : c.enc(blk), i);
      else if (decrypt) (out.set(xor(c.dec(blk), prev), i), (prev = blk));
      else (prev = c.enc(xor(blk, prev))), out.set(prev, i);
    }
    if (decrypt && pad) { const p = out[out.length - 1]; if (!p || p > n || out.length < p || out.subarray(out.length - p).some((x) => x !== p)) throw new Error("bad padding (wrong key or IV?)"); return out.slice(0, -p); }
    return out;
  }
  const out = new Uint8Array(data.length);
  let reg: Uint8Array = iv.slice();
  for (let i = 0; i < data.length; i += n) {
    const ks = c.enc(reg), blk = data.subarray(i, i + n);
    for (let k = 0; k < blk.length; k++) out[i + k] = blk[k] ^ ks[k];
    if (mode === "OFB") reg = ks;
    else if (mode === "CFB") reg = (decrypt ? blk : out.subarray(i, i + n)).slice();
    else for (let k = n - 1; k >= 0 && ++reg[k] === 256; k--) reg[k] = 0;
  }
  return out;
}
/** An encrypt/decrypt pair of tools for a block cipher. */
function blockPair(id: string, name: string, mk: (key: Uint8Array, i: Inputs) => Block, size: number, tests: [Tool["tests"], Tool["tests"]], extra: Field[] = []): Tool[] {
  return (["encrypt", "decrypt"] as const).map((dir, d) => T({
    id: id.replace("$", dir), name: `${name} ${dir === "encrypt" ? "Encrypt" : "Decrypt"}`, group: "crypto",
    summary: `${dir === "encrypt" ? "Encrypt" : "Decrypt"} data with ${name} (ECB, CBC, CFB, OFB or CTR).`,
    in: [...binIn("input", d ? "Hex" : "UTF-8"), ...keyIn("key", "Hex"), ...keyIn("iv", "Hex"), { name: "mode", kind: "choice", options: MODES, value: "CBC" }, { name: "padding", kind: "bool", value: true, label: "PKCS#7 padding (ECB/CBC)" }, ...extra, outIn(d ? "UTF-8" : "Hex")],
    run: (i) => {
      try {
        const iv = bytesOf(i.iv, i.ivFormat);
        return emit(crypt(mk(bytesOf(i.key, i.keyFormat), i), read(i), iv.length || i.mode === "ECB" ? iv : new Uint8Array(size), i.mode, !!d, i.padding !== false), i, `${dir}ed.bin`);
      } catch (e) { return `Error: ${(e as Error).message}`; }
    },
    tests: tests[d],
  }));
}

// ---- RC2 (RFC 2268) ----
const PITABLE = unhex(
  "d978f9c419ddb5ed28e9fd794aa0d89dc67e37832b76538e624c6488448bfba2179a59f587b34f1361456d8d09817d32bd8f40eb86b77b0bf09521225c6b4e8254d66593ce60b21c7356c014a78cf1dc1275ca1f3bbee4d1423dd430a33cb6266fbf0eda4669075727f21d9bbc944303f811c7f690ef3ee706c3d52fc8661ed708e8eade8052eef784aa72ac354d6a2a961ad2715a1549744b9fd05e0418a4ecc2e0416e0f51cbcc2491af50a1f47039997c3a8523b8b47afc02365b25559731" +
  "2d5dfa98e38a92ae05df2910676cbac9d300e6cfe19ea82c6316013f58e289a90d38341bab33ffb0bb480c5fb9b1cd2ec5f3db47e5a59c770aa62068fe7fc1ad",
);
function rc2(key: Uint8Array, bits: number): Block {
  if (key.length < 1 || key.length > 128) throw new Error("RC2 key must be 1–128 bytes");
  const L = new Uint8Array(128), T1 = bits || key.length * 8, T8 = (T1 + 7) >> 3, TM = 255 % (1 << (8 + T1 - 8 * T8));
  L.set(key);
  for (let i = key.length; i < 128; i++) L[i] = PITABLE[(L[i - 1] + L[i - key.length]) & 255];
  L[128 - T8] = PITABLE[L[128 - T8] & TM];
  for (let i = 127 - T8; i >= 0; i--) L[i] = PITABLE[L[i + 1] ^ L[i + T8]];
  const K = Array.from({ length: 64 }, (_, i) => L[2 * i] | (L[2 * i + 1] << 8)), S = [1, 2, 3, 5];
  const r16 = (x: number, n: number) => ((x << n) | (x >>> (16 - n))) & 0xffff;
  const words = (b: Uint8Array) => [0, 1, 2, 3].map((k) => b[2 * k] | (b[2 * k + 1] << 8));
  const bytes = (R: number[]) => Uint8Array.from(R.flatMap((w) => [w & 255, w >> 8]));
  return {
    size: 8,
    enc(b) {
      const R = words(b);
      let j = 0;
      const mix = () => { for (let i = 0; i < 4; i++) R[i] = r16((R[i] + K[j++] + (R[(i + 3) & 3] & R[(i + 2) & 3]) + (~R[(i + 3) & 3] & R[(i + 1) & 3])) & 0xffff, S[i]); };
      const mash = () => { for (let i = 0; i < 4; i++) R[i] = (R[i] + K[R[(i + 3) & 3] & 63]) & 0xffff; };
      [5, 0, 6, 0, 5].forEach((n) => (n ? Array.from({ length: n }).forEach(mix) : mash()));
      return bytes(R);
    },
    dec(b) {
      const R = words(b);
      let j = 63;
      const mix = () => { for (let i = 3; i >= 0; i--) R[i] = (r16(R[i], 16 - S[i]) - K[j--] - (R[(i + 3) & 3] & R[(i + 2) & 3]) - (~R[(i + 3) & 3] & R[(i + 1) & 3])) & 0xffff; };
      const mash = () => { for (let i = 3; i >= 0; i--) R[i] = (R[i] - K[R[(i + 3) & 3] & 63]) & 0xffff; };
      [5, 0, 6, 0, 5].forEach((n) => (n ? Array.from({ length: n }).forEach(mix) : mash()));
      return bytes(R);
    },
  };
}

// ---- RC6 (w=32, r=20) ----
function rc6(key: Uint8Array): Block {
  if (key.length > 255) throw new Error("RC6 key must be at most 255 bytes");
  const c = Math.max(1, Math.ceil(key.length / 4)), L = Array.from({ length: c }, (_, i) => le32(concat(key, new Uint8Array(4)), i * 4)), S = [0xb7e15163];
  for (let i = 1; i < 44; i++) S[i] = (S[i - 1] + 0x9e3779b9) >>> 0;
  for (let k = 0, A = 0, B = 0, i = 0, j = 0; k < 3 * Math.max(c, 44); k++) {
    A = S[i] = rol((S[i] + A + B) >>> 0, 3);
    B = L[j] = rol((L[j] + A + B) >>> 0, (A + B) >>> 0);
    i = (i + 1) % 44;
    j = (j + 1) % c;
  }
  const f = (x: number) => rol(Math.imul(x, 2 * x + 1) >>> 0, 5);
  const out = (w: number[]) => { const o = new Uint8Array(16); w.forEach((v, k) => putLe(o, k * 4, v)); return o; };
  return {
    size: 16,
    enc(b) {
      let [A, B, C, D] = [0, 4, 8, 12].map((o) => le32(b, o));
      B = (B + S[0]) >>> 0; D = (D + S[1]) >>> 0;
      for (let i = 1; i <= 20; i++) { const t = f(B), u = f(D); A = (rol(A ^ t, u) + S[2 * i]) >>> 0; C = (rol(C ^ u, t) + S[2 * i + 1]) >>> 0; [A, B, C, D] = [B, C, D, A]; }
      return out([(A + S[42]) >>> 0, B, (C + S[43]) >>> 0, D]);
    },
    dec(b) {
      let [A, B, C, D] = [0, 4, 8, 12].map((o) => le32(b, o));
      C = (C - S[43]) >>> 0; A = (A - S[42]) >>> 0;
      for (let i = 20; i >= 1; i--) { [A, B, C, D] = [D, A, B, C]; const u = f(D), t = f(B); C = (ror((C - S[2 * i + 1]) >>> 0, t) ^ u) >>> 0; A = (ror((A - S[2 * i]) >>> 0, u) ^ t) >>> 0; }
      return out([A, (B - S[0]) >>> 0, C, (D - S[1]) >>> 0]);
    },
  };
}

// ---- SM4 ----
const SM4S = unhex(
  "d690e9fecce13db716b614c228fb2c052b679a762abe04c3aa441326498606999c4250f491ef987a33540b43edcfac62e4b31ca9c908e89580df94fa758f3fa64707a7fcf37317ba83593c19e6854fa8686b81b27164da8bf8eb0f4b70569d351e240e5e6358d1a225227c3b01217887d40046579fd327524c3602e7a0c4c89eeabf8ad240c738b5a3f7f2cef96115a1e0ae5da49b341a55ad933230f58cb1e31df6e22e8266ca60c02923ab0d534e6fd5db3745defd8e2f03ff6a726d6c5b518d1baf92bbddbc7f11d95c411f105ad80ac13188a5cd7bbd2d74d012b8e5b4b08969974a0c96777e65b9f109c56ec68418f07dec3adc4d2079ee5f3ed7cb3948",
);
function sm4(key: Uint8Array): Block {
  if (key.length !== 16) throw new Error("SM4 key must be 16 bytes");
  const tau = (x: number) => ((SM4S[x >>> 24] << 24) | (SM4S[(x >>> 16) & 255] << 16) | (SM4S[(x >>> 8) & 255] << 8) | SM4S[x & 255]) >>> 0;
  const T = (x: number) => { const b = tau(x); return (b ^ rol(b, 2) ^ rol(b, 10) ^ rol(b, 18) ^ rol(b, 24)) >>> 0; };
  const FK = [0xa3b1bac6, 0x56aa3350, 0x677d9197, 0xb27022dc], K = [0, 1, 2, 3].map((i) => (be32(key, i * 4) ^ FK[i]) >>> 0), rk: number[] = [];
  for (let i = 0; i < 32; i++) {
    const ck = Array.from({ length: 4 }, (_, j) => ((4 * i + j) * 7) & 255).reduce((a, x) => (a << 8) | x, 0) >>> 0, b = tau((K[i + 1] ^ K[i + 2] ^ K[i + 3] ^ ck) >>> 0);
    rk.push((K[i + 4] = (K[i] ^ b ^ rol(b, 13) ^ rol(b, 23)) >>> 0));
  }
  const go = (b: Uint8Array, keys: number[]) => {
    const X = [0, 4, 8, 12].map((o) => be32(b, o));
    for (let i = 0; i < 32; i++) X.push((X[i] ^ T((X[i + 1] ^ X[i + 2] ^ X[i + 3] ^ keys[i]) >>> 0)) >>> 0);
    const o = new Uint8Array(16);
    [35, 34, 33, 32].forEach((k, n) => putBe(o, n * 4, X[k]));
    return o;
  };
  return { size: 16, enc: (b) => go(b, rk), dec: (b) => go(b, [...rk].reverse()) };
}

// ---- TEA / XTEA (64-bit blocks, big-endian words) ----
const DELTA = 0x9e3779b9;
function tea(key: Uint8Array, x: boolean, rounds = 32): Block {
  if (key.length !== 16) throw new Error("key must be 16 bytes");
  const k = [0, 4, 8, 12].map((o) => be32(key, o)), out = (a: number, b: number) => { const o = new Uint8Array(8); putBe(o, 0, a); putBe(o, 4, b); return o; };
  return {
    size: 8,
    enc(b) {
      let v0 = be32(b, 0), v1 = be32(b, 4), sum = 0;
      for (let i = 0; i < rounds; i++) {
        if (x) { v0 = (v0 + ((((v1 << 4) ^ (v1 >>> 5)) + v1) ^ (sum + k[sum & 3]))) >>> 0; sum = (sum + DELTA) >>> 0; v1 = (v1 + ((((v0 << 4) ^ (v0 >>> 5)) + v0) ^ (sum + k[(sum >>> 11) & 3]))) >>> 0; }
        else { sum = (sum + DELTA) >>> 0; v0 = (v0 + ((((v1 << 4) + k[0]) ^ (v1 + sum)) ^ ((v1 >>> 5) + k[1]))) >>> 0; v1 = (v1 + ((((v0 << 4) + k[2]) ^ (v0 + sum)) ^ ((v0 >>> 5) + k[3]))) >>> 0; }
      }
      return out(v0, v1);
    },
    dec(b) {
      let v0 = be32(b, 0), v1 = be32(b, 4), sum = Math.imul(DELTA, rounds) >>> 0;
      for (let i = 0; i < rounds; i++) {
        if (x) { v1 = (v1 - ((((v0 << 4) ^ (v0 >>> 5)) + v0) ^ (sum + k[(sum >>> 11) & 3]))) >>> 0; sum = (sum - DELTA) >>> 0; v0 = (v0 - ((((v1 << 4) ^ (v1 >>> 5)) + v1) ^ (sum + k[sum & 3]))) >>> 0; }
        else { v1 = (v1 - ((((v0 << 4) + k[2]) ^ (v0 + sum)) ^ ((v0 >>> 5) + k[3]))) >>> 0; v0 = (v0 - ((((v1 << 4) + k[0]) ^ (v1 + sum)) ^ ((v1 >>> 5) + k[1]))) >>> 0; sum = (sum - DELTA) >>> 0; }
      }
      return out(v0, v1);
    },
  };
}

// ---- XXTEA (Corrected Block TEA) over the whole message, little-endian words ----
function xxtea(data: Uint8Array, key: Uint8Array, decrypt: boolean): Uint8Array {
  if (key.length !== 16) throw new Error("key must be 16 bytes");
  if (data.length % 4 || data.length < 8) throw new Error("data must be a multiple of 4 bytes and at least 8");
  const v = Array.from({ length: data.length / 4 }, (_, i) => le32(data, i * 4)), k = [0, 4, 8, 12].map((o) => le32(key, o)), n = v.length;
  const mx = (sum: number, y: number, z: number, p: number, e: number) => (((((z >>> 5) ^ (y << 2)) + ((y >>> 3) ^ (z << 4))) ^ ((sum ^ y) + (k[(p & 3) ^ e] ^ z))) >>> 0);
  let rounds = 6 + Math.floor(52 / n), sum = decrypt ? Math.imul(rounds, DELTA) >>> 0 : 0;
  if (!decrypt)
    for (let z = v[n - 1]; rounds--; ) {
      sum = (sum + DELTA) >>> 0;
      const e = (sum >>> 2) & 3;
      for (let p = 0; p < n; p++) z = v[p] = (v[p] + mx(sum, v[(p + 1) % n], z, p, e)) >>> 0;
    }
  else
    for (let y = v[0]; rounds--; sum = (sum - DELTA) >>> 0) {
      const e = (sum >>> 2) & 3;
      for (let p = n - 1; p >= 0; p--) y = v[p] = (v[p] - mx(sum, y, v[(p + n - 1) % n], p, e)) >>> 0;
    }
  const o = new Uint8Array(data.length);
  v.forEach((w, i) => putLe(o, i * 4, w));
  return o;
}

// ---- DES / Triple DES ----
const tbl = (s: string) => s.split(" ").map(Number);
const IP = tbl("58 50 42 34 26 18 10 2 60 52 44 36 28 20 12 4 62 54 46 38 30 22 14 6 64 56 48 40 32 24 16 8 57 49 41 33 25 17 9 1 59 51 43 35 27 19 11 3 61 53 45 37 29 21 13 5 63 55 47 39 31 23 15 7");
const FP = IP.map((_, i) => IP.indexOf(i + 1) + 1);
const E = tbl("32 1 2 3 4 5 4 5 6 7 8 9 8 9 10 11 12 13 12 13 14 15 16 17 16 17 18 19 20 21 20 21 22 23 24 25 24 25 26 27 28 29 28 29 30 31 32 1");
const P = tbl("16 7 20 21 29 12 28 17 1 15 23 26 5 18 31 10 2 8 24 14 32 27 3 9 19 13 30 6 22 11 4 25");
const PC1 = tbl("57 49 41 33 25 17 9 1 58 50 42 34 26 18 10 2 59 51 43 35 27 19 11 3 60 52 44 36 63 55 47 39 31 23 15 7 62 54 46 38 30 22 14 6 61 53 45 37 29 21 13 5 28 20 12 4");
const PC2 = tbl("14 17 11 24 1 5 3 28 15 6 21 10 23 19 12 4 26 8 16 7 27 20 13 2 41 52 31 37 47 55 30 40 51 45 33 48 44 49 39 56 34 53 46 42 50 36 29 32");
const SHIFTS = tbl("1 1 2 2 2 2 2 2 1 2 2 2 2 2 2 1");
const SB = [
  "14 4 13 1 2 15 11 8 3 10 6 12 5 9 0 7 0 15 7 4 14 2 13 1 10 6 12 11 9 5 3 8 4 1 14 8 13 6 2 11 15 12 9 7 3 10 5 0 15 12 8 2 4 9 1 7 5 11 3 14 10 0 6 13",
  "15 1 8 14 6 11 3 4 9 7 2 13 12 0 5 10 3 13 4 7 15 2 8 14 12 0 1 10 6 9 11 5 0 14 7 11 10 4 13 1 5 8 12 6 9 3 2 15 13 8 10 1 3 15 4 2 11 6 7 12 0 5 14 9",
  "10 0 9 14 6 3 15 5 1 13 12 7 11 4 2 8 13 7 0 9 3 4 6 10 2 8 5 14 12 11 15 1 13 6 4 9 8 15 3 0 11 1 2 12 5 10 14 7 1 10 13 0 6 9 8 7 4 15 14 3 11 5 2 12",
  "7 13 14 3 0 6 9 10 1 2 8 5 11 12 4 15 13 8 11 5 6 15 0 3 4 7 2 12 1 10 14 9 10 6 9 0 12 11 7 13 15 1 3 14 5 2 8 4 3 15 0 6 10 1 13 8 9 4 5 11 12 7 2 14",
  "2 12 4 1 7 10 11 6 8 5 3 15 13 0 14 9 14 11 2 12 4 7 13 1 5 0 15 10 3 9 8 6 4 2 1 11 10 13 7 8 15 9 12 5 6 3 0 14 11 8 12 7 1 14 2 13 6 15 0 9 10 4 5 3",
  "12 1 10 15 9 2 6 8 0 13 3 4 14 7 5 11 10 15 4 2 7 12 9 5 6 1 13 14 0 11 3 8 9 14 15 5 2 8 12 3 7 0 4 10 1 13 11 6 4 3 2 12 9 5 15 10 11 14 1 7 6 0 8 13",
  "4 11 2 14 15 0 8 13 3 12 9 7 5 10 6 1 13 0 11 7 4 9 1 10 14 3 5 12 2 15 8 6 1 4 11 13 12 3 7 14 10 15 6 8 0 5 9 2 6 11 13 8 1 4 10 7 9 5 0 15 14 2 3 12",
  "13 2 8 4 6 15 11 1 10 9 3 14 5 0 12 7 1 15 13 8 10 3 7 4 12 5 6 11 0 14 9 2 7 11 4 1 9 12 14 2 0 6 10 13 15 3 5 8 2 1 14 7 4 10 8 13 15 12 9 0 3 5 6 11",
].map(tbl);
const bitsOf = (b: Uint8Array) => Array.from({ length: b.length * 8 }, (_, i) => (b[i >> 3] >> (7 - (i & 7))) & 1);
const fromBits = (bits: number[]) => Uint8Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, x) => (a << 1) | x, 0));
const perm = (bits: number[], t: number[]) => t.map((p) => bits[p - 1]);
function desKeys(key: Uint8Array) {
  let cd = perm(bitsOf(key), PC1);
  return SHIFTS.map((s) => { const c = cd.slice(0, 28), d = cd.slice(28); cd = [...c.slice(s), ...c.slice(0, s), ...d.slice(s), ...d.slice(0, s)]; return perm(cd, PC2); });
}
function desBlock(b: Uint8Array, keys: number[][]) {
  let bits = perm(bitsOf(b), IP), l = bits.slice(0, 32), r = bits.slice(32);
  for (const k of keys) {
    const x = perm(r, E).map((v, i) => v ^ k[i]), s: number[] = [];
    for (let j = 0; j < 8; j++) { const c = x.slice(j * 6, j * 6 + 6), v = SB[j][((c[0] << 1) | c[5]) * 16 + ((c[1] << 3) | (c[2] << 2) | (c[3] << 1) | c[4])]; s.push((v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, v & 1); }
    [l, r] = [r, perm(s, P).map((v, i) => v ^ l[i])];
  }
  bits = perm([...r, ...l], FP);
  return fromBits(bits);
}
function tdes(key: Uint8Array): Block {
  if (key.length !== 16 && key.length !== 24) throw new Error("Triple DES key must be 16 or 24 bytes");
  const ks = [key.subarray(0, 8), key.subarray(8, 16), key.length === 24 ? key.subarray(16, 24) : key.subarray(0, 8)].map(desKeys), rev = ks.map((k) => [...k].reverse());
  return { size: 8, enc: (b) => desBlock(desBlock(desBlock(b, ks[0]), rev[1]), ks[2]), dec: (b) => desBlock(desBlock(desBlock(b, rev[2]), ks[1]), rev[0]) };
}

// ---- Twofish ----
const Q = [
  ["817d6f320b59eca4", "ecb81235f4a6709d", "ba5e6d90c8f32471", "d7f4126e9b3085ca"],
  ["28bdf76e31940ac5", "1e2b4c376da5f908", "4c75169a0ed82b3f", "b951c3de647f208a"],
].map((ts) => {
  const t = ts.map((s) => [...s].map((c) => parseInt(c, 16)));
  const r4 = (x: number) => ((x >> 1) | ((x & 1) << 3)) & 15;
  return Array.from({ length: 256 }, (_, x) => {
    let a = x >> 4, b = x & 15;
    [a, b] = [a ^ b, a ^ r4(b) ^ ((8 * a) & 15)];
    [a, b] = [t[0][a], t[1][b]];
    [a, b] = [a ^ b, a ^ r4(b) ^ ((8 * a) & 15)];
    return (t[3][b] << 4) | t[2][a];
  });
});
const gmul = (a: number, b: number, poly: number) => { let r = 0; for (; b; b >>= 1, a = a & 0x80 ? ((a << 1) ^ poly) & 255 : a << 1) if (b & 1) r ^= a; return r; };
const MDS = [[0x01, 0xef, 0x5b, 0x5b], [0x5b, 0xef, 0xef, 0x01], [0xef, 0x5b, 0x01, 0xef], [0xef, 0x01, 0xef, 0x5b]];
const RS = [[0x01, 0xa4, 0x55, 0x87, 0x5a, 0x58, 0xdb, 0x9e], [0xa4, 0x56, 0x82, 0xf3, 0x1e, 0xc6, 0x68, 0xe5], [0x02, 0xa1, 0xfc, 0xc1, 0x47, 0xae, 0x3d, 0x19], [0xa4, 0x55, 0x87, 0x5a, 0x58, 0xdb, 0x9e, 0x03]];
function twofish(keyIn: Uint8Array): Block {
  if (!keyIn.length || keyIn.length > 32) throw new Error("Twofish key must be 1–32 bytes");
  const key = concat(keyIn, new Uint8Array((keyIn.length <= 16 ? 16 : keyIn.length <= 24 ? 24 : 32) - keyIn.length)), k = key.length / 8;
  const M = Array.from({ length: 2 * k }, (_, i) => le32(key, i * 4)), Me = M.filter((_, i) => !(i & 1)), Mo = M.filter((_, i) => i & 1);
  const S = Array.from({ length: k }, (_, i) => RS.map((row) => row.reduce((a, c, j) => a ^ gmul(c, key[8 * i + j], 0x14d), 0)).reduce((a, x, j) => a | (x << (8 * j)), 0) >>> 0).reverse();
  const [q0, q1] = Q, by = (w: number, n: number) => (w >>> (8 * n)) & 255;
  const h = (X: number, L: number[]) => {
    let y = [0, 1, 2, 3].map((n) => by(X, n));
    if (k === 4) y = [q1[y[0]] ^ by(L[3], 0), q0[y[1]] ^ by(L[3], 1), q0[y[2]] ^ by(L[3], 2), q1[y[3]] ^ by(L[3], 3)];
    if (k >= 3) y = [q1[y[0]] ^ by(L[2], 0), q1[y[1]] ^ by(L[2], 1), q0[y[2]] ^ by(L[2], 2), q0[y[3]] ^ by(L[2], 3)];
    y = [q1[q0[q0[y[0]] ^ by(L[1], 0)] ^ by(L[0], 0)], q0[q0[q1[y[1]] ^ by(L[1], 1)] ^ by(L[0], 1)], q1[q1[q0[y[2]] ^ by(L[1], 2)] ^ by(L[0], 2)], q0[q1[q1[y[3]] ^ by(L[1], 3)] ^ by(L[0], 3)]];
    return MDS.map((row) => row.reduce((a, c, j) => a ^ gmul(c, y[j], 0x169), 0)).reduce((a, z, j) => a | (z << (8 * j)), 0) >>> 0;
  };
  const K: number[] = [];
  for (let i = 0; i < 20; i++) { const A = h(Math.imul(2 * i, 0x01010101) >>> 0, Me), B = rol(h(Math.imul(2 * i + 1, 0x01010101) >>> 0, Mo), 8); K.push((A + B) >>> 0, rol((A + 2 * B) >>> 0, 9)); }
  const g = (x: number) => h(x, S), out = (w: number[]) => { const o = new Uint8Array(16); w.forEach((v, n) => putLe(o, n * 4, v)); return o; };
  return {
    size: 16,
    enc(b) {
      let R = [0, 1, 2, 3].map((n) => (le32(b, n * 4) ^ K[n]) >>> 0);
      for (let r = 0; r < 16; r++) {
        const t0 = g(R[0]), t1 = g(rol(R[1], 8)), f0 = (t0 + t1 + K[2 * r + 8]) >>> 0, f1 = (t0 + 2 * t1 + K[2 * r + 9]) >>> 0;
        R = [ror((R[2] ^ f0) >>> 0, 1), (rol(R[3], 1) ^ f1) >>> 0, R[0], R[1]];
      }
      return out([R[2], R[3], R[0], R[1]].map((v, n) => (v ^ K[n + 4]) >>> 0));
    },
    dec(b) {
      let R = [0, 1, 2, 3].map((n) => (le32(b, n * 4) ^ K[n + 4]) >>> 0);
      R = [R[2], R[3], R[0], R[1]];
      for (let r = 15; r >= 0; r--) {
        const [a, c, x, y] = R, t0 = g(x), t1 = g(rol(y, 8)), f0 = (t0 + t1 + K[2 * r + 8]) >>> 0, f1 = (t0 + 2 * t1 + K[2 * r + 9]) >>> 0;
        R = [x, y, (rol(a, 1) ^ f0) >>> 0, ror((c ^ f1) >>> 0, 1)];
      }
      return out(R.map((v, n) => (v ^ K[n]) >>> 0));
    },
  };
}

// ---- Stream ciphers ----
function rc4(key: Uint8Array, data: Uint8Array, drop = 0) {
  if (!key.length) throw new Error("key is empty");
  const S = Uint8Array.from({ length: 256 }, (_, i) => i), out = new Uint8Array(data.length);
  for (let i = 0, j = 0; i < 256; i++) (j = (j + S[i] + key[i % key.length]) & 255), ([S[i], S[j]] = [S[j], S[i]]);
  for (let n = -drop, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + S[i]) & 255;
    [S[i], S[j]] = [S[j], S[i]];
    if (n >= 0) out[n] = data[n] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}

function rabbit(key: Uint8Array, iv: Uint8Array, data: Uint8Array) {
  if (key.length !== 16) throw new Error("Rabbit key must be 16 bytes");
  if (iv.length && iv.length !== 8) throw new Error("Rabbit IV must be 8 bytes (or empty)");
  const A = [0x4d34d34d, 0xd34d34d3, 0x34d34d34, 0x4d34d34d, 0xd34d34d3, 0x34d34d34, 0x4d34d34d, 0xd34d34d3];
  const X = new Array<number>(8), C = new Array<number>(8);
  let carry = 0;
  const g = (u: number) => { const s = BigInt(u) * BigInt(u); return Number((s ^ (s >> 32n)) & 0xffffffffn); };
  const next = () => {
    for (let j = 0; j < 8; j++) { const t = C[j] + A[j] + carry; carry = t > 0xffffffff ? 1 : 0; C[j] = t >>> 0; }
    const G = X.map((x, j) => g((x + C[j]) >>> 0));
    for (let j = 0; j < 8; j++) X[j] = j & 1 ? (G[j] + rol(G[(j + 7) & 7], 8) + G[(j + 6) & 7]) >>> 0 : (G[j] + rol(G[(j + 7) & 7], 16) + rol(G[(j + 6) & 7], 16)) >>> 0;
  };
  const K = Array.from({ length: 8 }, (_, i) => key[2 * i] | (key[2 * i + 1] << 8)), cat = (hi: number, lo: number) => ((hi << 16) | lo) >>> 0;
  for (let j = 0; j < 8; j++) {
    if (j & 1) (X[j] = cat(K[(j + 5) & 7], K[(j + 4) & 7])), (C[j] = cat(K[j], K[(j + 1) & 7]));
    else (X[j] = cat(K[(j + 1) & 7], K[j])), (C[j] = cat(K[(j + 4) & 7], K[(j + 5) & 7]));
  }
  for (let n = 0; n < 4; n++) next();
  for (let j = 0; j < 8; j++) C[j] = (C[j] ^ X[(j + 4) & 7]) >>> 0;
  if (iv.length) {
    const i0 = le32(iv, 0), i2 = le32(iv, 4), i1 = ((i0 >>> 16) | (i2 & 0xffff0000)) >>> 0, i3 = ((i2 << 16) | (i0 & 0xffff)) >>> 0, I = [i0, i1, i2, i3];
    for (let j = 0; j < 8; j++) C[j] = (C[j] ^ I[j & 3]) >>> 0;
    for (let n = 0; n < 4; n++) next();
  }
  const out = new Uint8Array(data.length), ks = new Uint8Array(16);
  for (let i = 0; i < data.length; i += 16) {
    next();
    putLe(ks, 0, X[0] ^ (X[5] >>> 16) ^ (X[3] << 16));
    putLe(ks, 4, X[2] ^ (X[7] >>> 16) ^ (X[5] << 16));
    putLe(ks, 8, X[4] ^ (X[1] >>> 16) ^ (X[7] << 16));
    putLe(ks, 12, X[6] ^ (X[3] >>> 16) ^ (X[1] << 16));
    for (let k = 0; k < 16 && i + k < data.length; k++) out[i + k] = data[i + k] ^ ks[k];
  }
  return out;
}

const SIGMA = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574], TAU = [0x61707865, 0x3120646e, 0x79622d36, 0x6b206574];
function salsaCore(input: number[], rounds: number, addBack: boolean) {
  const x = input.slice();
  const qr = (a: number, b: number, c: number, d: number) => { x[b] ^= rol((x[a] + x[d]) >>> 0, 7); x[c] ^= rol((x[b] + x[a]) >>> 0, 9); x[d] ^= rol((x[c] + x[b]) >>> 0, 13); x[a] ^= rol((x[d] + x[c]) >>> 0, 18); };
  for (let r = 0; r < rounds; r += 2) {
    qr(0, 4, 8, 12); qr(5, 9, 13, 1); qr(10, 14, 2, 6); qr(15, 3, 7, 11);
    qr(0, 1, 2, 3); qr(5, 6, 7, 4); qr(10, 11, 8, 9); qr(15, 12, 13, 14);
  }
  return addBack ? x.map((v, i) => (v + input[i]) >>> 0) : x.map((v) => v >>> 0);
}
const salsaState = (key: Uint8Array, n: number[]) => {
  const k = key.length === 32 ? key : concat(key, key), c = key.length === 32 ? SIGMA : TAU, kw = (i: number) => le32(k, i * 4);
  return [c[0], kw(0), kw(1), kw(2), kw(3), c[1], n[0], n[1], n[2], n[3], c[2], kw(4), kw(5), kw(6), kw(7), c[3]];
};
function salsa20(key: Uint8Array, nonce: Uint8Array, data: Uint8Array, counter: bigint, rounds: number) {
  if (key.length !== 16 && key.length !== 32) throw new Error("key must be 16 or 32 bytes");
  if (nonce.length !== 8) throw new Error("nonce must be 8 bytes");
  const out = new Uint8Array(data.length), blk = new Uint8Array(64);
  for (let i = 0; i < data.length; i += 64, counter++) {
    salsaCore(salsaState(key, [le32(nonce, 0), le32(nonce, 4), Number(counter & 0xffffffffn), Number((counter >> 32n) & 0xffffffffn)]), rounds, true).forEach((v, k) => putLe(blk, k * 4, v));
    for (let k = 0; k < 64 && i + k < data.length; k++) out[i + k] = data[i + k] ^ blk[k];
  }
  return out;
}
function xsalsa20(key: Uint8Array, nonce: Uint8Array, data: Uint8Array, counter: bigint, rounds: number) {
  if (key.length !== 32) throw new Error("key must be 32 bytes");
  if (nonce.length !== 24) throw new Error("nonce must be 24 bytes");
  const h = salsaCore(salsaState(key, [0, 4, 8, 12].map((o) => le32(nonce, o))), rounds, false), sub = new Uint8Array(32);
  [0, 5, 10, 15, 6, 7, 8, 9].forEach((w, k) => putLe(sub, k * 4, h[w]));
  return salsa20(sub, nonce.subarray(16), data, counter, rounds);
}

// ---- RSA ----
type Der = { tag: number; body: Uint8Array; kids: Der[] };
function der(b: Uint8Array, at = 0, end = b.length): Der[] {
  const out: Der[] = [];
  while (at < end) {
    const tag = b[at++];
    let len = b[at++];
    if (len & 0x80) { const n = len & 127; len = 0; for (let k = 0; k < n; k++) len = len * 256 + b[at++]; }
    const body = b.subarray(at, at + len);
    out.push({ tag, body, kids: tag & 0x20 ? der(b, at, at + len) : tag === 3 && body[0] === 0 && body[1] === 0x30 ? der(body, 1) : tag === 4 && body[0] === 0x30 ? der(body) : [] });
    at += len;
  }
  return out;
}
type RsaKey = { n: bigint; e: bigint; d?: bigint; p?: bigint; q?: bigint; dp?: bigint; dq?: bigint; qi?: bigint };
function rsaKey(pem: string): RsaKey {
  const body = unb64(pem.replace(/-----[^-]+-----/g, "")), top = der(body)[0];
  if (!top) throw new Error("not a PEM key");
  const ints = (d: Der) => d.kids.filter((x) => x.tag === 2).map((x) => toBig(x.body));
  let seq = top;
  if (top.kids[1]?.tag === 0x30 && top.kids[1].kids[0]?.tag === 6) seq = top.kids[2]?.kids[0] ?? top; // PKCS#8 private key
  else if (top.kids[0]?.tag === 0x30 && top.kids[1]?.tag === 3) seq = top.kids[1].kids[0]; // SubjectPublicKeyInfo
  const v = ints(seq);
  if (v.length >= 9) return { n: v[1], e: v[2], d: v[3], p: v[4], q: v[5], dp: v[6], dq: v[7], qi: v[8] };
  if (v.length === 2) return { n: v[0], e: v[1] };
  throw new Error("unsupported key format");
}
const modpow = (b: bigint, e: bigint, m: bigint) => { let r = 1n; for (b %= m; e > 0n; e >>= 1n, b = (b * b) % m) if (e & 1n) r = (r * b) % m; return r; };
const HASHES: Record<string, (m: Uint8Array) => Uint8Array> = { "SHA-1": sha1, "SHA-256": sha256, "SHA-384": sha384, "SHA-512": sha512 };
const mgf1 = (seed: Uint8Array, len: number, H: (m: Uint8Array) => Uint8Array) => { const parts: Uint8Array[] = []; for (let c = 0, n = 0; n < len; c++) { const cb = new Uint8Array(4); putBe(cb, 0, c); const h = H(concat(seed, cb)); parts.push(h); n += h.length; } return concat(...parts).slice(0, len); };
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const pad0 = (b: Uint8Array, k: number) => concat(new Uint8Array(Math.max(0, k - b.length)), b);
function rsaEncrypt(key: RsaKey, m: Uint8Array, scheme: string, hash: string, label = new Uint8Array()) {
  const k = (key.n.toString(16).length + 1) >> 1;
  let em: Uint8Array;
  if (scheme === "RSA-OAEP") {
    const H = HASHES[hash], hl = H(new Uint8Array()).length;
    if (m.length > k - 2 * hl - 2) throw new Error(`message too long (max ${k - 2 * hl - 2} bytes)`);
    const db = concat(H(label), new Uint8Array(k - m.length - 2 * hl - 2), Uint8Array.of(1), m), seed = random(hl), mdb = db.map((x, i) => x ^ mgf1(seed, db.length, H)[i]);
    em = concat(Uint8Array.of(0), seed.map((x, i) => x ^ mgf1(mdb, hl, H)[i]), mdb);
  } else if (scheme === "RSAES-PKCS1-V1_5") {
    if (m.length > k - 11) throw new Error(`message too long (max ${k - 11} bytes)`);
    const ps = random(k - m.length - 3).map((x) => x || 1);
    em = concat(Uint8Array.of(0, 2), ps, Uint8Array.of(0), m);
  } else em = m;
  const c = toBig(em);
  if (c >= key.n) throw new Error("message too large for this key");
  return pad0(fromBig(modpow(c, key.e, key.n)), k);
}
function rsaDecrypt(key: RsaKey, c: Uint8Array, scheme: string, hash: string, label = new Uint8Array()) {
  if (!key.d) throw new Error("need a private key");
  const k = (key.n.toString(16).length + 1) >> 1, x = toBig(c);
  let m: bigint;
  if (key.p && key.q && key.dp && key.dq && key.qi) { const m1 = modpow(x, key.dp, key.p), m2 = modpow(x, key.dq, key.q); m = m2 + key.q * ((((m1 - m2) * key.qi) % key.p + key.p) % key.p); }
  else m = modpow(x, key.d, key.n);
  const em = pad0(fromBig(m), k);
  if (scheme === "RSA-OAEP") {
    const H = HASHES[hash], hl = H(new Uint8Array()).length, ms = em.subarray(1, 1 + hl), mdb = em.subarray(1 + hl);
    const seed = ms.map((v, i) => v ^ mgf1(mdb, hl, H)[i]), db = mdb.map((v, i) => v ^ mgf1(seed, mdb.length, H)[i]), one = db.indexOf(1, hl);
    if (em[0] || hex(db.subarray(0, hl)) !== hex(H(label)) || one < 0 || db.subarray(hl, one).some((v) => v)) throw new Error("decryption error (wrong key, scheme or hash?)");
    return db.slice(one + 1);
  }
  if (scheme === "RSAES-PKCS1-V1_5") { const z = em.indexOf(0, 2); if (em[0] || em[1] !== 2 || z < 10) throw new Error("decryption error (wrong key or scheme?)"); return em.slice(z + 1); }
  return fromBig(m);
}

// ---- SM3 + SM2 ----
export function sm3(msg: Uint8Array): Uint8Array {
  const V = [0x7380166f, 0x4914b2b9, 0x172442d7, 0xda8a0600, 0xa96f30bc, 0x163138aa, 0xe38dee4d, 0xb0fb0e4e];
  const bitLen = BigInt(msg.length) * 8n, padLen = (((msg.length + 9 + 63) >> 6) << 6), m = new Uint8Array(padLen);
  m.set(msg);
  m[msg.length] = 0x80;
  for (let i = 0; i < 8; i++) m[padLen - 1 - i] = Number((bitLen >> BigInt(8 * i)) & 255n);
  const P0 = (x: number) => (x ^ rol(x, 9) ^ rol(x, 17)) >>> 0, P1 = (x: number) => (x ^ rol(x, 15) ^ rol(x, 23)) >>> 0;
  for (let o = 0; o < padLen; o += 64) {
    const W = Array.from({ length: 16 }, (_, i) => be32(m, o + i * 4));
    for (let j = 16; j < 68; j++) W[j] = (P1(W[j - 16] ^ W[j - 9] ^ rol(W[j - 3], 15)) ^ rol(W[j - 13], 7) ^ W[j - 6]) >>> 0;
    let [A, B, C, D, Ee, F, G, H] = V;
    for (let j = 0; j < 64; j++) {
      const SS1 = rol((rol(A, 12) + Ee + rol(j < 16 ? 0x79cc4519 : 0x7a879d8a, j % 32)) >>> 0, 7), SS2 = (SS1 ^ rol(A, 12)) >>> 0;
      const TT1 = ((j < 16 ? A ^ B ^ C : (A & B) | (A & C) | (B & C)) + D + SS2 + (W[j] ^ W[j + 4])) >>> 0;
      const TT2 = ((j < 16 ? Ee ^ F ^ G : (Ee & F) | (~Ee & G)) + H + SS1 + W[j]) >>> 0;
      [D, C, B, A, H, G, F, Ee] = [C, rol(B, 9), A, TT1, G, rol(F, 19), Ee, P0(TT2)];
    }
    V.forEach((v, k) => (V[k] = (v ^ [A, B, C, D, Ee, F, G, H][k]) >>> 0));
  }
  const out = new Uint8Array(32);
  V.forEach((v, k) => putBe(out, k * 4, v));
  return out;
}
const SM2 = {
  p: 0xfffffffeffffffffffffffffffffffffffffffff00000000ffffffffffffffffn, a: 0xfffffffeffffffffffffffffffffffffffffffff00000000fffffffffffffffcn,
  b: 0x28e9fa9e9d9f5e344d5a9e4bcf6509a7f39789f515ab8f92ddbcbd414d940e93n, n: 0xfffffffeffffffffffffffffffffffff7203df6b21c6052b53bbf40939d54123n,
  G: [0x32c4ae2c1f1981195f9904466a39c9948fe30bbff2660be1715a4589334c74c7n, 0xbc3736a2f4f6779c59bdcee36b692153d0a9877cc62a474002df32e52139f0a0n] as Pt,
};
type Pt = [bigint, bigint] | null;
const md = (x: bigint) => ((x % SM2.p) + SM2.p) % SM2.p;
const inv = (x: bigint) => modpow(md(x), SM2.p - 2n, SM2.p);
const onCurve = (P: Pt) => !!P && md(P[1] * P[1] - (P[0] * P[0] * P[0] + SM2.a * P[0] + SM2.b)) === 0n;
function padd(P: Pt, Qp: Pt): Pt {
  if (!P) return Qp;
  if (!Qp) return P;
  if (P[0] === Qp[0] && md(P[1] + Qp[1]) === 0n) return null;
  const l = P[0] === Qp[0] ? md((3n * P[0] * P[0] + SM2.a) * inv(2n * P[1])) : md((Qp[1] - P[1]) * inv(Qp[0] - P[0])), x = md(l * l - P[0] - Qp[0]);
  return [x, md(l * (P[0] - x) - P[1])];
}
const pmul = (k: bigint, P: Pt) => { let R: Pt = null; for (let A = P; k > 0n; k >>= 1n, A = padd(A, A)) if (k & 1n) R = padd(R, A); return R; };
const b32 = (x: bigint) => pad0(fromBig(x), 32);
const sm2kdf = (z: Uint8Array, len: number) => { const parts: Uint8Array[] = []; for (let c = 1; parts.length * 32 < len; c++) { const cb = new Uint8Array(4); putBe(cb, 0, c); parts.push(sm3(concat(z, cb))); } return concat(...parts).slice(0, len); };
const pubPoint = (h: string): Pt => { const b = unhex(h), xy = b.length === 65 ? b.subarray(1) : b; if (xy.length !== 64) throw new Error("public key must be 64 bytes (x‖y), optionally after 04"); const P: Pt = [toBig(xy.subarray(0, 32)), toBig(xy.subarray(32))]; if (!onCurve(P)) throw new Error("public key is not on the SM2 curve"); return P; };
export const sm2Public = (d: bigint) => { const P = pmul(d, SM2.G)!; return hex(concat(b32(P[0]), b32(P[1]))); };
function sm2Encrypt(pub: Pt, m: Uint8Array, order: string) {
  for (;;) {
    const k = (toBig(random(32)) % (SM2.n - 1n)) + 1n, C1 = pmul(k, SM2.G)!, S = pmul(k, pub)!, x2 = b32(S[0]), y2 = b32(S[1]), t = sm2kdf(concat(x2, y2), m.length);
    if (m.length && t.every((v) => !v)) continue;
    const c1 = concat(b32(C1[0]), b32(C1[1])), c2 = m.map((v, i) => v ^ t[i]), c3 = sm3(concat(x2, m, y2));
    return order === "C1C2C3" ? concat(c1, c2, c3) : concat(c1, c3, c2);
  }
}
function sm2Decrypt(d: bigint, c: Uint8Array, order: string) {
  const body = c[0] === 4 && onCurve([toBig(c.subarray(1, 33)), toBig(c.subarray(33, 65))]) ? c.subarray(1) : c;
  if (body.length < 96) throw new Error("ciphertext too short");
  const C1: Pt = [toBig(body.subarray(0, 32)), toBig(body.subarray(32, 64))];
  if (!onCurve(C1)) throw new Error("C1 is not on the curve");
  const S = pmul(d, C1)!, x2 = b32(S[0]), y2 = b32(S[1]), rest = body.subarray(64);
  const [c3, c2] = order === "C1C2C3" ? [rest.subarray(rest.length - 32), rest.subarray(0, rest.length - 32)] : [rest.subarray(0, 32), rest.subarray(32)];
  const t = sm2kdf(concat(x2, y2), c2.length), m = c2.map((v, i) => v ^ t[i]);
  if (hex(sm3(concat(x2, m, y2))) !== hex(c3)) throw new Error("integrity check failed (wrong key or order?)");
  return m;
}

// ---- XOR family ----
function xor(data: Uint8Array, key: Uint8Array, scheme: string, nullPreserving: boolean) {
  const out = new Uint8Array(data.length);
  if (!key.length) return data.slice();
  for (let i = 0; i < data.length; i++) {
    const k = scheme === "Input differential" && i >= key.length ? data[i - key.length] : scheme === "Output differential" && i >= key.length ? out[i - key.length] : key[i % key.length];
    out[i] = nullPreserving && (data[i] === 0 || data[i] === k) ? data[i] : data[i] ^ k;
  }
  return out;
}
const printable = (b: Uint8Array) => b.every((x) => (x >= 0x20 && x < 0x7f) || x === 9 || x === 10 || x === 13);

// Test-only throwaway RSA-1024 key (generated with OpenSSL for these tests; protects nothing).
const TEST_RSA = `-----BEGIN PRIVATE KEY-----
MIICdgIBADANBgkqhkiG9w0BAQEFAASCAmAwggJcAgEAAoGBANtHfoO+Kh74iI2O
EJDeh38Dwctc+8Xvs/oVxliYdIm63clKeZGjfM+9thWxG2D5k1tbU/aJMh/M968B
6AwD40CVnJ+nf7ax4tRvVlrVlwOzm3se27kS+VmB0R8MIE4pCUHCQEHl+faXxRqI
oaoVWg4OpXhSm3h6nV+je0CfbpvnAgMBAAECgYBlf1dJJbmbclDKrOpwFADFwvht
6FFF0mkNJg0ULyUqJ0vHg2h4CCOaiOaCbeMNZRhXHhPkNqbz30z6Pbip7xa9j+UZ
JmYXMJ9Rb9ALJzXpAn0mzYdhgimKPd16jjLOM0CVYkLovseBLd7qdDOpn0Mfv0/e
3OD+mgFWxJ8IZZfDaQJBAPDMBr9I/QmmmaeEir730upY9/ZQeEodTTeiqv0CaeHC
62plUt0nWpDtXKcXY4TPDOA+psYgYeTCgABfgW3a1QMCQQDpH64AKXIP8o5IyCRV
bvnlGVo27lpiXcdhkYzUnSiKsk9mLIOxGJ7eFuwo97lJTWHbGj/ISA2ON9UHj4XN
ci5NAkEA56QN1ZPcP51x8PGTG1SCJIiDuQL+RKXdc2jbvlrFCrYdC5P/W9oQyJxe
ZiscxFT92PbMLopWQd9NjY5SjyBViwJAPGHfQN17VNQftIxalOJkyclyS44bTSU7
MnNvxdZbHOmolS9sgN9+rsnDK61Wib0IXqcC5E59bFvbytSK9LbhdQJAU/Yl3sSz
4u38XinNiJR305v9XZ5wSS8GCiLiNyrHa9cHL2DI62BJAQlSQBjHwMi+8yg0zAfi
IiE2+Zv69Xx6RQ==
-----END PRIVATE KEY-----`;
const TEST_RSA_PUB = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDbR36Dvioe+IiNjhCQ3od/A8HL
XPvF77P6FcZYmHSJut3JSnmRo3zPvbYVsRtg+ZNbW1P2iTIfzPevAegMA+NAlZyf
p3+2seLUb1Za1ZcDs5t7Htu5EvlZgdEfDCBOKQlBwkBB5fn2l8UaiKGqFVoODqV4
Upt4ep1fo3tAn26b5wIDAQAB
-----END PUBLIC KEY-----`;
const TEST_SM2_D = "58bfb3b7f279752e5e894739fc7b4aba6a8b0a60940c4ed9fbeeea3169b82b79";

const keyBits: Field = { name: "effectiveBits", kind: "number", value: 0, label: "Effective key bits (0 = key length)" };
const streamIn = (keyFmt = "Hex"): Field[] => [...keyIn("key", keyFmt)];
const errOut = (f: () => Out): Out => { try { return f(); } catch (e) { return `Error: ${(e as Error).message}`; } };
const roundTrip = (dec: (c: string) => string, want: string) => (o: Out) => typeof o === "string" && !o.startsWith("Error") && dec(o) === want;

export const tools: Tool[] = [
  ...blockPair("rc2-$", "RC2", (k, i) => rc2(k, Number(i.effectiveBits) || 0), 8, [
    [[{ input: "0000000000000000", inputFormat: "Hex", key: "0000000000000000", mode: "ECB", padding: false, effectiveBits: 63 }, "ebb773f993278eff"], [{ input: "1000000000000001", inputFormat: "Hex", key: "3000000000000000", mode: "ECB", padding: false }, "30649edf9be7d2c2"], [{ input: "0000000000000000", inputFormat: "Hex", key: "88", mode: "ECB", padding: false, effectiveBits: 64 }, "61a8a244adacccf0"]],
    [[{ input: "278b27e42e2f0d49", key: "ffffffffffffffff", mode: "ECB", padding: false, outputFormat: "Hex" }, "ffffffffffffffff"], [{ input: "2269552ab0f85ca6", key: "88bca90e90875a7f0f79c384627bafb2", mode: "ECB", padding: false, outputFormat: "Hex" }, "0000000000000000"]],
  ], [keyBits]),
  ...blockPair("rc6-$", "RC6", (k) => rc6(k), 16, [
    [[{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", mode: "ECB", padding: false }, "8fc3a53656b1f778c129df4e9848a41e"], [{ input: "02132435465768798a9bacbdcedfe0f1", inputFormat: "Hex", key: "0123456789abcdef0112233445566778", mode: "ECB", padding: false }, "524e192f4715c6231f51f6367ea43f18"]],
    [[{ input: "c8241816f0d7e48920ad16a1674e5d48", key: "0123456789abcdef0112233445566778899aabbccddeeff01032547698badcfe", mode: "ECB", padding: false, outputFormat: "Hex" }, "02132435465768798a9bacbdcedfe0f1"], [{ input: "zz", key: "00", outputFormat: "Hex" }, (o) => String(o).startsWith("Error")]],
  ]),
  ...blockPair("sm4-$", "SM4", (k) => sm4(k), 16, [
    [[{ input: "0123456789abcdeffedcba9876543210", inputFormat: "Hex", key: "0123456789abcdeffedcba9876543210", mode: "ECB", padding: false }, "681edf34d206965e86b3e94f536e4246"], [{ input: "hello", key: "0123456789abcdeffedcba9876543210", iv: "000102030405060708090a0b0c0d0e0f" }, "1342ad943c12b3c9ceb95e227b901d0b"]],
    [[{ input: "681edf34d206965e86b3e94f536e4246", key: "0123456789abcdeffedcba9876543210", mode: "ECB", padding: false, outputFormat: "Hex" }, "0123456789abcdeffedcba9876543210"], [{ input: "1342ad943c12b3c9ceb95e227b901d0b", key: "0123456789abcdeffedcba9876543210", iv: "000102030405060708090a0b0c0d0e0f" }, "hello"]],
  ]),
  ...blockPair("tea$", "TEA", (k) => tea(k, false), 8, [
    [[{ input: "0000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", mode: "ECB", padding: false }, "41ea3a0a94baa940"], [{ input: "0123456789abcdef", inputFormat: "Hex", key: "00112233445566778899aabbccddeeff", mode: "ECB", padding: false }, "126c6b92c0653a3e"]],
    [[{ input: "41ea3a0a94baa940", key: "00000000000000000000000000000000", mode: "ECB", padding: false, outputFormat: "Hex" }, "0000000000000000"], [{ input: "x", key: "00" }, "Error: key must be 16 bytes"]],
  ]),
  ...blockPair("xtea$", "XTEA", (k, i) => tea(k, true, Number(i.rounds) || 32), 8, [
    [[{ input: "4142434445464748", inputFormat: "Hex", key: "000102030405060708090a0b0c0d0e0f", mode: "ECB", padding: false }, "497df3d072612cb5"], [{ input: "4142434445464748", inputFormat: "Hex", key: "00000000000000000000000000000000", mode: "ECB", padding: false }, "a0390589f8b8efa5"]],
    [[{ input: "497df3d072612cb5", key: "000102030405060708090a0b0c0d0e0f", mode: "ECB", padding: false, outputFormat: "UTF-8" }, "ABCDEFGH"], [{ input: "a0390589f8b8efa5", key: "00000000000000000000000000000000", mode: "ECB", padding: false, outputFormat: "Hex" }, "4142434445464748"]],
  ], [{ name: "rounds", kind: "number", value: 32, label: "Cycles" }]),
  ...(["encrypt", "decrypt"] as const).map((dir, d) => T({
    id: `xxtea${dir}`, name: `XXTEA ${d ? "Decrypt" : "Encrypt"}`, group: "crypto", summary: `${d ? "Decrypt" : "Encrypt"} data with XXTEA (Corrected Block TEA) over the whole message.`,
    in: [...binIn("input", d ? "Hex" : "UTF-8"), ...keyIn("key", "Hex"), { name: "padding", kind: "bool", value: true, label: "PKCS#7 padding to 8 bytes" }, outIn(d ? "UTF-8" : "Hex")],
    run: (i) => errOut(() => {
      let b = read(i);
      const key = bytesOf(i.key, i.keyFormat);
      if (!d && i.padding) { const p = 8 - (b.length % 8); b = concat(b, new Uint8Array(p).fill(p)); }
      let out = xxtea(b, key, !!d);
      if (d && i.padding) { const p = out[out.length - 1]; if (!p || p > 8 || out.subarray(-p).some((x) => x !== p)) throw new Error("bad padding (wrong key?)"); out = out.slice(0, -p); }
      return emit(out, i, `${dir}ed.bin`);
    }),
    tests: d
      ? [[{ input: "ffd5c8e6e4b60f07f734a59899e303ac", key: "00000000000000000000000000000000", padding: false, outputFormat: "Hex" }, "00000000000000000000000000000000"], [{ input: "e0d5fe68d2311d73a92a38ba648adbc9", key: "0123456789abcdef0123456789abcdef" }, "Hello XXTEA!"]]
      : [[{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", padding: false }, "ffd5c8e6e4b60f07f734a59899e303ac"], [{ input: "Hello XXTEA!", key: "0123456789abcdef0123456789abcdef" }, "e0d5fe68d2311d73a92a38ba648adbc9"], [{ input: "abc", inputFormat: "UTF-8", key: "00000000000000000000000000000000", padding: false }, (o) => String(o).startsWith("Error")]],
  })),
  ...blockPair("triple-des$", "Triple DES", (k) => tdes(k), 8, [
    [[{ input: "0123456789abcdef", inputFormat: "Hex", key: "133457799bbcdff1133457799bbcdff1133457799bbcdff1", mode: "ECB", padding: false }, "85e813540f0ab405"], [{ input: "Hello, 3DES!", key: "0123456789abcdeffedcba987654321089abcdef01234567", iv: "0001020304050607" }, "e222db51d64e68034d080130e4986c6d"]],
    [[{ input: "e222db51d64e68034d080130e4986c6d", key: "0123456789abcdeffedcba987654321089abcdef01234567", iv: "0001020304050607" }, "Hello, 3DES!"], [{ input: "21b1b2153cfda98c5f676cf9f09a2d52", key: "0123456789abcdeffedcba9876543210", iv: "0001020304050607", mode: "CTR" }, "stream mode text"]],
  ]),
  ...blockPair("twofish-$", "Twofish", (k) => twofish(k), 16, [
    [[{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", mode: "ECB", padding: false }, "9f589f5cf6122c32b6bfec2f2ae8c35a"], [{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "0123456789abcdeffedcba98765432100011223344556677", mode: "ECB", padding: false }, "cfd1d2e5a9be9cdf501f13b892bd2248"]],
    [[{ input: "37527be0052334b89f0cfccae87cfa20", key: "0123456789abcdeffedcba987654321000112233445566778899aabbccddeeff", mode: "ECB", padding: false, outputFormat: "Hex" }, "00000000000000000000000000000000"], [{ input: "9f589f5cf6122c32b6bfec2f2ae8c35a", key: "00000000000000000000000000000000", mode: "ECB", padding: false, outputFormat: "Hex" }, "00000000000000000000000000000000"]],
  ]),
  T({
    id: "rc4", name: "RC4", summary: "Encrypt or decrypt with the RC4 stream cipher (the same operation both ways).", group: "crypto",
    in: [...binIn("input"), ...streamIn("UTF-8"), outIn("Hex")],
    run: (i) => errOut(() => emit(rc4(bytesOf(i.key, i.keyFormat), read(i)), i, "rc4.bin")),
    tests: [[{ input: "Plaintext", key: "Key" }, "bbf316e8d940af0ad3"], [{ input: "1021bf0420", inputFormat: "Hex", key: "Wiki", outputFormat: "UTF-8" }, "pedia"], [{ input: "x", key: "" }, "Error: key is empty"]],
  }),
  T({
    id: "rc4-drop", name: "RC4 Drop", summary: "RC4 that throws away the first part of the keystream (RC4-drop[n]) to avoid its weak start.", group: "crypto",
    in: [...binIn("input"), ...streamIn("UTF-8"), { name: "drop", kind: "number", value: 768, label: "Bytes to drop" }, outIn("Hex")],
    run: (i) => errOut(() => emit(rc4(bytesOf(i.key, i.keyFormat), read(i), Math.max(0, Number(i.drop) || 0)), i, "rc4.bin")),
    tests: [
      [{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "0102030405", keyFormat: "Hex" }, "eb62638d4f0ba1fe9fca20e05bf8ff2b"],
      [{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "0102030405", keyFormat: "Hex", drop: 0 }, "b2396305f03dc027ccc3524a0a1118a8"],
    ],
  }),
  T({
    id: "rabbit", name: "Rabbit", summary: "Encrypt or decrypt with the Rabbit stream cipher (RFC 4503), 128-bit key and optional 64-bit IV.", group: "crypto",
    in: [...binIn("input"), ...streamIn(), ...keyIn("iv", "Hex"), outIn("Hex")],
    run: (i) => errOut(() => emit(rabbit(bytesOf(i.key, i.keyFormat), bytesOf(i.iv, i.ivFormat), read(i)), i, "rabbit.bin")),
    tests: [
      // RFC 4503 A.1/A.2 vectors; the RFC prints each 16-byte block most-significant byte first, this is the byte stream.
      [{ input: "00000000000000000000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000" }, "02f74a1c26456bf5ecd6a536f05457b1"],
      [{ input: "0000000000000000", inputFormat: "Hex", key: "00000000000000000000000000000000", iv: "0000000000000000" }, "edb70567375dcd7c"],
    ],
  }),
  ...(["salsa20", "xsalsa20"] as const).map((id) => T({
    id, name: id === "salsa20" ? "Salsa20" : "XSalsa20", group: "crypto",
    summary: id === "salsa20" ? "Encrypt or decrypt with the Salsa20 stream cipher (8-byte nonce, 8/12/20 rounds)." : "Encrypt or decrypt with XSalsa20 (Salsa20 with a 24-byte nonce).",
    in: [...binIn("input"), ...streamIn(), ...keyIn("nonce", "Hex"), { name: "counter", kind: "number", value: 0 }, { name: "rounds", kind: "choice", options: ["20", "12", "8"], value: "20" }, outIn("Hex")],
    run: (i) => errOut(() => emit((id === "salsa20" ? salsa20 : xsalsa20)(bytesOf(i.key, i.keyFormat), bytesOf(i.nonce, i.nonceFormat), read(i), BigInt(Math.max(0, Math.floor(Number(i.counter) || 0))), Number(i.rounds) || 20), i, `${id}.bin`)),
    tests: id === "salsa20"
      ? [
          [{ input: "0".repeat(64), inputFormat: "Hex", key: "80" + "0".repeat(62), nonce: "0000000000000000" }, "e3be8fdd8beca2e3ea8ef9475b29a6e7003951e1097a5c38d23b7a5fad9f6844"],
          [{ input: "0".repeat(32), inputFormat: "Hex", key: "80" + "0".repeat(30), nonce: "0000000000000000" }, "4dfa5e481da23ea09a31022050859936"],
          [{ input: "00", inputFormat: "Hex", key: "000102030405060708090a0b0c0d0e0f", nonce: "00" }, "Error: nonce must be 8 bytes"],
        ]
      : [
          [{ input: "0".repeat(64), inputFormat: "Hex", key: "1b27556473e985d462cd51197a9a46c76009549eac6474f206c4ee0844f68389", nonce: "69696ee955b62b73cd62bda875fc73d68219e0036b7a0b37" }, "eea6a7251c1e72916d11c2cb214d3c252539121d8e234e652d651fa4c8cff880"],
          [{ input: "00", inputFormat: "Hex", key: "00", nonce: "00" }, "Error: key must be 32 bytes"],
        ],
  })),
  T({
    id: "rsaencrypt", name: "RSA Encrypt", summary: "Encrypt a short message with an RSA public key (PEM), using OAEP, PKCS#1 v1.5 or raw RSA.", group: "crypto",
    in: [{ name: "input", kind: "long" }, { name: "publicKey", kind: "long", label: "Public key (PEM)" }, { name: "scheme", kind: "choice", options: ["RSA-OAEP", "RSAES-PKCS1-V1_5", "RAW"], value: "RSA-OAEP" }, { name: "hash", kind: "choice", options: Object.keys(HASHES), value: "SHA-1", label: "OAEP hash" }, { name: "outputFormat", kind: "choice", options: ["Hex", "Base64"], value: "Hex", label: "Output as" }],
    run: (i) => errOut(() => { const c = rsaEncrypt(rsaKey(String(i.publicKey)), utf8(String(i.input ?? "")), i.scheme, i.hash); return i.outputFormat === "Base64" ? b64(c) : hex(c); }),
    tests: [
      [{ input: "hello RSA", publicKey: TEST_RSA_PUB }, roundTrip((c) => hex(rsaDecrypt(rsaKey(TEST_RSA), unhex(c), "RSA-OAEP", "SHA-1")) , hex(utf8("hello RSA")))],
      [{ input: "A", publicKey: TEST_RSA_PUB, scheme: "RAW" }, "b1d41967293611e58f8788f92b9687468c85299dbe68d5209ceeefd27c6d41e914c88465dfba169e0d5ec7c358ccc1e29390cfdb0d5ec0c38dd697403c90ccce4d9ee160d55c09d4504b563ccc8cdca7e0ffc0ed07c053a214947b8a39aec827d439bdc7feaa699ac64fc181b5819793e5431b94b0ece5899402a0708d5164ca"],
      [{ input: "pkcs", publicKey: TEST_RSA_PUB, scheme: "RSAES-PKCS1-V1_5", hash: "SHA-256" }, roundTrip((c) => hex(rsaDecrypt(rsaKey(TEST_RSA), unhex(c), "RSAES-PKCS1-V1_5", "SHA-1")), hex(utf8("pkcs")))],
    ],
  }),
  T({
    id: "rsadecrypt", name: "RSA Decrypt", summary: "Decrypt RSA ciphertext with a private key (PEM, PKCS#1 or PKCS#8).", group: "crypto",
    in: [{ name: "input", kind: "long", label: "Ciphertext" }, { name: "inputFormat", kind: "choice", options: ["Hex", "Base64"], value: "Hex" }, { name: "privateKey", kind: "long", label: "Private key (PEM)" }, { name: "scheme", kind: "choice", options: ["RSA-OAEP", "RSAES-PKCS1-V1_5", "RAW"], value: "RSA-OAEP" }, { name: "hash", kind: "choice", options: Object.keys(HASHES), value: "SHA-1", label: "OAEP hash" }, { name: "outputFormat", kind: "choice", options: ["UTF-8", "Hex"], value: "UTF-8", label: "Output as" }],
    run: (i) => errOut(() => { const m = rsaDecrypt(rsaKey(String(i.privateKey)), bytesOf(i.input, i.inputFormat), i.scheme, i.hash); return i.outputFormat === "Hex" ? hex(m) : new TextDecoder().decode(m); }),
    tests: [
      [{ input: "5cad8bc9e2ae62c966e4611ddc2686c3d8d86891f4337ef581418bc4685831b599ab74727bcfef43cee53831d794fb22e628eadbad44d3a71363312707168ab3fb934af87d3f6eaefa2aa6339a1c6d7f0931fda9f2d5865bd1078dea609d9e286d34ca5920e768dcc13c82ecd1ca389b2f4275f2170aff1f2f085334ee57a23a", privateKey: TEST_RSA }, "openssl oaep"],
      [{ input: "0dc935a2314f20adc039b514b2608f23a1c067d5ae377212e917a62baf53e537e2362ce2078c66e00257beeac72d6b8f80c2316c254c93dfbb8701a409552d068bac205d22fa17344952935b6699394d0e5916d80c031f3f969fcf9413fcc527809360165ec346f94d7c5b6e9840a5b917acabe28d4a284b731b7bcc9bceef0c", privateKey: TEST_RSA, hash: "SHA-256" }, "sha256 label-free"],
      [{ input: "5927883da27d6eb4b5b546a1d4288d471816ebdc7b12d13634dbc6993f2ba256e94f6784d9c32f7ace986d19f6593a4afe1746c19a0ac4a1e6b3ee957e466e90c6e5f0a89d0625bc4f3193916ab6615d2c791e56e104db4dd77e4234d6f063d606528ef74a3ae9c31ddde9dbc2bd0539b918eb657a2f9f451d56963bf875b9f0", privateKey: TEST_RSA, scheme: "RSAES-PKCS1-V1_5" }, "old school"],
      [{ input: "5cad8bc9e2ae62c966e4611ddc2686c3d8d86891f4337ef581418bc4685831b599ab74727bcfef43cee53831d794fb22e628eadbad44d3a71363312707168ab3fb934af87d3f6eaefa2aa6339a1c6d7f0931fda9f2d5865bd1078dea609d9e286d34ca5920e768dcc13c82ecd1ca389b2f4275f2170aff1f2f085334ee57a23a", privateKey: TEST_RSA, hash: "SHA-256" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "sm2-encrypt", name: "SM2 Encrypt", summary: "Encrypt with the Chinese SM2 elliptic-curve public-key cipher (SM3 KDF and check).", group: "crypto",
    in: [{ name: "input", kind: "long" }, { name: "publicKey", label: "Public key (hex x‖y)" }, { name: "order", kind: "choice", options: ["C1C3C2", "C1C2C3"], value: "C1C3C2" }],
    run: (i) => errOut(() => hex(sm2Encrypt(pubPoint(String(i.publicKey)), utf8(String(i.input ?? "")), i.order))),
    tests: [
      [{ input: "encryption standard", publicKey: sm2Public(BigInt("0x" + TEST_SM2_D)) }, roundTrip((c) => new TextDecoder().decode(sm2Decrypt(BigInt("0x" + TEST_SM2_D), unhex(c), "C1C3C2")), "encryption standard")],
      [{ input: "x", publicKey: "04" + "11".repeat(64) }, "Error: public key is not on the SM2 curve"],
    ],
  }),
  T({
    id: "sm2-decrypt", name: "SM2 Decrypt", summary: "Decrypt SM2 ciphertext (C1C3C2 or C1C2C3) with a private key.", group: "crypto",
    in: [{ name: "input", kind: "long", label: "Ciphertext (hex)" }, { name: "privateKey", kind: "secret", label: "Private key (hex)" }, { name: "order", kind: "choice", options: ["C1C3C2", "C1C2C3"], value: "C1C3C2" }],
    run: (i) => errOut(() => new TextDecoder().decode(sm2Decrypt(BigInt("0x" + String(i.privateKey).replace(/[^0-9a-f]/gi, "")), unhex(String(i.input)), i.order))),
    tests: [
      [{ input: "c38a027f37e8d721eedb316472330a5edac412dd09518d488e076d14cd4a87098e5c4f71ebc0851dadf386f4e95882be8440e37adf3ee026608a8e811b150800a2b31c26ecdec4de78b0c96badf3b88a0864602b56cc7d81b6de86f46c35a6a126b24964b7a7dcee3cbd0fdd", privateKey: TEST_SM2_D }, "from openssl"],
      [{ input: "c38a027f37e8d721eedb316472330a5edac412dd09518d488e076d14cd4a87098e5c4f71ebc0851dadf386f4e95882be8440e37adf3ee026608a8e811b150800a2b31c26ecdec4de78b0c96badf3b88a0864602b56cc7d81b6de86f46c35a6a126b24964b7a7dcee3cbd0fdd", privateKey: TEST_SM2_D, order: "C1C2C3" }, (o) => String(o).startsWith("Error")],
    ],
  }),
  T({
    id: "xor", name: "XOR", summary: "XOR data with a repeating key (standard, input- or output-differential, optionally null-preserving).", group: "crypto",
    in: [...binIn("input"), ...keyIn("key", "Hex"), { name: "scheme", kind: "choice", options: ["Standard", "Input differential", "Output differential"], value: "Standard" }, { name: "nullPreserving", kind: "bool", label: "Null preserving" }, outIn("Hex")],
    run: (i) => emit(xor(read(i), bytesOf(i.key, i.keyFormat), i.scheme, !!i.nullPreserving), i, "xor.bin"),
    tests: [
      [{ input: "Hello", key: "20" }, "68454c4c4f"], [{ input: "abc", key: "0102" }, "606062"],
      [{ input: "00410042", inputFormat: "Hex", key: "41", nullPreserving: true }, "00410003"], [{ input: "010203", inputFormat: "Hex", key: "ff", scheme: "Input differential" }, "fe0301"], [{ input: "010203", inputFormat: "Hex", key: "ff", scheme: "Output differential" }, "fefcff"],
    ],
  }),
  T({
    id: "xorbrute-force", name: "XOR Brute Force", summary: "Try every 1- or 2-byte XOR key and show the results (optionally only printable ones or ones containing a crib).", group: "crypto",
    in: [...binIn("input", "Hex"), { name: "keyLength", kind: "choice", options: ["1", "2"], value: "1" }, { name: "sampleLength", kind: "number", value: 100 }, { name: "sampleOffset", kind: "number", value: 0 }, { name: "printableOnly", kind: "bool", value: false }, { name: "crib", label: "Known plaintext (crib)", value: "" }],
    run: (i) => {
      const off = Math.max(0, Number(i.sampleOffset) || 0), b = read(i).slice(off, off + (Number(i.sampleLength) || 100)), kl = Number(i.keyLength) || 1, crib = String(i.crib ?? ""), out: string[] = [];
      for (let k = 0; k < 256 ** kl; k++) {
        const key = kl === 1 ? Uint8Array.of(k) : Uint8Array.of(k >> 8, k & 255), r = xor(b, key, "Standard", false);
        if (i.printableOnly && !printable(r)) continue;
        const t = latin1(r);
        if (crib && !t.includes(crib)) continue;
        out.push(`Key = ${hex(key)}: ${t}`);
      }
      return out.join("\n");
    },
    tests: [[{ input: "2a272e2e2d", crib: "hello" }, "Key = 42: hello"], [{ input: "0000", keyLength: "1", crib: "AA" }, "Key = 41: AA"], [{ input: "21", printableOnly: true }, (o) => String(o).split("Key = ").length === 99]],
  }),
  T({
    id: "sub", name: "SUB", summary: "Subtract a repeating key from each byte (mod 256).", group: "crypto",
    in: [...binIn("input"), ...keyIn("key", "Hex"), outIn("Hex")],
    run: (i) => { const k = bytesOf(i.key, i.keyFormat), b = read(i); return emit(k.length ? b.map((x, n) => (x - k[n % k.length]) & 255) : b, i, "sub.bin"); },
    tests: [[{ input: "ABC", key: "01" }, "404142"], [{ input: "0001", inputFormat: "Hex", key: "0102" }, "ffff"]],
  }),
];
