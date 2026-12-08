import { hex, unhex, type Tool } from "./kit";
import { big, bigBytes, concat, dataIn, decode, encode, fmtIn, inBytes, mk, mod, modinv, rand } from "./chef-g-p-lib";

// Russian GOST ciphers, hashes and signatures: GOST 28147-89 / Magma, Kuznyechik, GOST R 34.11-94, Streebog, GOST R 34.10.

// ---------- GOST 28147-89 / Magma ----------
const box = (s: string) => s.split(" ").map((r) => Array.from(r, (c) => parseInt(c, 16)));
/** S-boxes, row 0 = lowest nibble. Packed RFC 4357 sets are unpacked below. */
const unpack = (h: string) => { const b = unhex(h); return Array.from({ length: 8 }, (_, r) => Array.from({ length: 16 }, (_, x) => (r & 1 ? b[(r >> 1) + 4 * x] & 15 : b[(r >> 1) + 4 * x] >> 4))); };
export const SBOXES: Record<string, number[][]> = {
  "E-Z (Magma / TC26)": box("c462a5b9e8d703f1 68239a5c1e47bd0f b3582fade174c960 c821d4f670a53e9b 7f5a816d093eb42c 5df692cab78143e0 8e25691cf4b0da37 17ed05834fa69cb2"),
  "E-A (CryptoPro A)": unpack("93eeb31b67475ada3e6a1d2f292c9c9588bd8170ba31d2ac1fd3f06e70890b08a5c0e78642f245c2e65b2943fca43459cb0fc8f104787f37dd15aebd519666e4"),
  "E-B (CryptoPro B)": unpack("80e7285041c57324b200c2ab1aadf6be349b94985d265d1305d1aec79cb2bb3129731c7ae75a4142a38c07d9cfffdf06db346a6f686e80fd7619e985fe4835ec"),
  "E-C (CryptoPro C)": unpack("10838ca7b126d994c750bb602d0101859b4548dad49d5ee205fa122ff2a8240e483b97fc5e7233368fc9c651ecd7e5bba96e6a4d7aeff019661cafc333b47d78"),
  "E-D (CryptoPro D)": unpack("fb110831c6c5c00a23be8f66a40c93f86cfad21f4fe725eb5e60ae90025dbb2477a671dc9dd23a83e84b64c5d08457491599 4cb7ba33e9ad897ffd523128167e".replace(/ /g, "")),
  "E-TEST": unpack("4cde389c2989efb6ffeb56c55ec29b029875613b113f8960 03970c798aa1d55de210ad43375db38eb42c77e7cd46cafad66a201f70f41ea4ab03f22165b844d8".replace(/ /g, "")),
  "D-A (CryptoPro hash)": unpack("a57477d14ffa66e354c7424a60ecb419 82909d751d4fc90b3b122f547908a0afd13e1a38c7b181c6e65605870325ebfe9c6df86d2eabde20ba893c92f8d353bc".replace(/ /g, "")),
  "D-TEST": box("4a92d80e6b1c7f53 eb4c6dfa23810759 581da342efc7609b 7da1089fe46cb253 6c715fd84a9e03b2 4ba0721d36859cfe db413f590ae7682c 1fd057a4923e6b8c"),
};
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le32 = (n: number) => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24);
const be32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
function gostRounds(n1: number, n2: number, K: number[], S: number[][], order: number[]) {
  let a = n1, b = n2;
  for (const k of order) {
    let x = (a + K[k]) >>> 0, y = 0;
    for (let i = 0; i < 8; i++) y |= S[i][(x >>> (4 * i)) & 15] << (4 * i);
    y = ((y << 11) | (y >>> 21)) >>> 0;
    [a, b] = [(b ^ y) >>> 0, a];
  }
  return [b, a];
}
const ENC = Array.from({ length: 32 }, (_, i) => (i < 24 ? i % 8 : 7 - (i % 8))), DEC = [...ENC].reverse(), MAC16 = ENC.slice(0, 16);
/** A 64-bit block cipher: classic 28147-89 (little-endian) or Magma (big-endian, RFC 8891). */
export const gost64 = (key: Uint8Array, sbox: number[][], magma: boolean) => {
  if (key.length !== 32) throw new Error("GOST 28147 / Magma keys are 32 bytes");
  const K = Array.from({ length: 8 }, (_, i) => (magma ? u32be : u32le)(key, i * 4));
  const run = (blk: Uint8Array, order: number[]) => {
    if (magma) { const [x, y] = gostRounds(u32be(blk, 4), u32be(blk, 0), K, sbox, order); return concat(be32(y), be32(x)); }
    const [x, y] = gostRounds(u32le(blk, 0), u32le(blk, 4), K, sbox, order); return concat(le32(x), le32(y));
  };
  return { size: 8, enc: (b: Uint8Array) => run(b, ENC), dec: (b: Uint8Array) => run(b, DEC), mac16: (b: Uint8Array) => { const [x, y] = gostRounds(u32le(b, 0), u32le(b, 4), K, sbox, MAC16); return concat(le32(y), le32(x)); } };
};

// ---------- Kuznyechik (GOST R 34.12-2015, RFC 7801) ----------
export const PI = [252, 238, 221, 17, 207, 110, 49, 22, 251, 196, 250, 218, 35, 197, 4, 77, 233, 119, 240, 219, 147, 46, 153, 186, 23, 54, 241, 187, 20, 205, 95, 193, 249, 24, 101, 90, 226, 92, 239, 33, 129, 28, 60, 66, 139, 1, 142, 79, 5, 132, 2, 174, 227, 106, 143, 160, 6, 11, 237, 152, 127, 212, 211, 31, 235, 52, 44, 81, 234, 200, 72, 171, 242, 42, 104, 162, 253, 58, 206, 204, 181, 112, 14, 86, 8, 12, 118, 18, 191, 114, 19, 71, 156, 183, 93, 135, 21, 161, 150, 41, 16, 123, 154, 199, 243, 145, 120, 111, 157, 158, 178, 177, 50, 117, 25, 61, 255, 53, 138, 126, 109, 84, 198, 128, 195, 189, 13, 87, 223, 245, 36, 169, 62, 168, 67, 201, 215, 121, 214, 246, 124, 34, 185, 3, 224, 15, 236, 222, 122, 148, 176, 188, 220, 232, 40, 80, 78, 51, 10, 74, 167, 151, 96, 115, 30, 0, 98, 68, 26, 184, 56, 130, 100, 159, 38, 65, 173, 69, 70, 146, 39, 94, 85, 47, 140, 163, 165, 125, 105, 213, 149, 59, 7, 88, 179, 64, 134, 172, 29, 247, 48, 55, 107, 228, 136, 217, 231, 137, 225, 27, 131, 73, 76, 63, 248, 254, 141, 83, 170, 144, 202, 216, 133, 97, 32, 113, 103, 164, 45, 43, 9, 91, 203, 155, 37, 208, 190, 229, 108, 82, 89, 166, 116, 210, 230, 244, 180, 192, 209, 102, 175, 194, 57, 75, 99, 182];
const PI_INV = PI.reduce((a, v, i) => ((a[v] = i), a), new Array<number>(256));
const gmul = (a: number, b: number) => { let p = 0; while (b) { if (b & 1) p ^= a; a = a & 0x80 ? ((a << 1) ^ 0x1c3) & 255 : a << 1; b >>= 1; } return p; };
const LC = [148, 32, 133, 16, 194, 192, 1, 251, 1, 192, 194, 16, 133, 32, 148, 1];
const R = (x: Uint8Array) => { const l = x.reduce((s, v, i) => s ^ gmul(v, LC[i]), 0), o = new Uint8Array(16); o[0] = l; o.set(x.subarray(0, 15), 1); return o; };
const Rinv = (x: Uint8Array) => { const o = new Uint8Array(16); o.set(x.subarray(1), 0); o[15] = x[0]; o[15] = o.reduce((s, v, i) => (i < 15 ? s ^ gmul(v, LC[i]) : s), x[0]); return o; };
const L = (x: Uint8Array) => { for (let i = 0; i < 16; i++) x = R(x); return x; };
const Linv = (x: Uint8Array) => { for (let i = 0; i < 16; i++) x = Rinv(x); return x; };
const X = (a: Uint8Array, b: Uint8Array) => a.map((v, i) => v ^ b[i]);
const LSX = (k: Uint8Array, a: Uint8Array) => L(X(k, a).map((v) => PI[v]));
export const kuznyechik = (key: Uint8Array) => {
  if (key.length !== 32) throw new Error("Kuznyechik keys are 32 bytes");
  const ks = [key.slice(0, 16), key.slice(16)];
  for (let i = 0; i < 4; i++) {
    let [a1, a0] = [ks[2 * i], ks[2 * i + 1]];
    for (let j = 1; j <= 8; j++) { const c = new Uint8Array(16); c[15] = 8 * i + j; [a1, a0] = [X(LSX(L(c), a1), a0), a1]; }
    ks.push(a1, a0);
  }
  return {
    size: 16,
    enc: (b: Uint8Array) => { let x: Uint8Array = b.slice(); for (let i = 0; i < 9; i++) x = LSX(ks[i], x); return X(ks[9], x); },
    dec: (b: Uint8Array) => { let x = X(ks[9], b); for (let i = 8; i >= 0; i--) x = X(ks[i], Linv(x).map((v) => PI_INV[v])); return x; },
  };
};

// ---------- Block modes (GOST R 34.13-2015 style) ----------
export type Block = { size: number; enc(b: Uint8Array): Uint8Array; dec(b: Uint8Array): Uint8Array };
export const MODES = ["ECB", "CBC", "CFB", "OFB", "CTR"];
export const PADS = ["PKCS5", "ZERO", "BIT", "NO"];
const pad = (d: Uint8Array, n: number, how: string) => {
  if (how === "NO") return d;
  if (how === "ZERO") return d.length % n ? concat(d, new Uint8Array(n - (d.length % n))) : d;
  if (how === "BIT") { const p = new Uint8Array(n - (d.length % n)); p[0] = 0x80; return concat(d, p); }
  const k = n - (d.length % n); return concat(d, new Uint8Array(k).fill(k));
};
const unpad = (d: Uint8Array, how: string) => {
  if (how === "PKCS5") { const k = d[d.length - 1]; if (!k || k > d.length || d.subarray(d.length - k).some((x) => x !== k)) throw new Error("Bad PKCS#5 padding (wrong key?)"); return d.subarray(0, d.length - k); }
  if (how === "BIT") { const k = d.lastIndexOf(0x80); if (k < 0 || d.subarray(k + 1).some(Boolean)) throw new Error("Bad bit padding"); return d.subarray(0, k); }
  if (how === "ZERO") { let k = d.length; while (k && !d[k - 1]) k--; return d.subarray(0, k); }
  return d;
};
export function cryptModes(c: Block, mode: string, data: Uint8Array, iv: Uint8Array, decrypt: boolean, padding: string) {
  const n = c.size, stream = mode === "CFB" || mode === "OFB" || mode === "CTR";
  if (mode !== "ECB" && iv.length !== (mode === "CTR" ? n / 2 : n)) throw new Error(`IV must be ${mode === "CTR" ? n / 2 : n} bytes for ${mode}`);
  const d = stream || decrypt ? data : pad(data, n, padding);
  if (!stream && d.length % n) throw new Error(`Data must be a multiple of ${n} bytes (choose a padding)`);
  const out = new Uint8Array(d.length);
  let reg: Uint8Array = mode === "CTR" ? concat(iv, new Uint8Array(n / 2)) : iv.slice();
  for (let o = 0; o < d.length; o += n) {
    const blk = d.subarray(o, o + n);
    if (mode === "ECB") out.set(decrypt ? c.dec(blk) : c.enc(blk), o);
    else if (mode === "CBC") { if (decrypt) { out.set(X(c.dec(blk), reg), o); reg = blk.slice(); } else { reg = c.enc(X(blk, reg)); out.set(reg, o); } }
    else {
      const g = c.enc(reg), part = blk.map((v, i) => v ^ g[i]);
      out.set(part, o);
      if (mode === "OFB") reg = g;
      else if (mode === "CFB") reg = decrypt ? blk.slice() : part.slice();
      else { reg = reg.slice(); for (let i = n - 1; i >= 0 && ++reg[i] === 256; i--) reg[i] = 0; }
    }
  }
  return decrypt && !stream ? unpad(out, padding) : out;
}

// ---------- GOST R 34.11-94 ----------
const A94 = (y: Uint8Array) => { const o = new Uint8Array(32); o.set(y.subarray(8), 0); for (let i = 0; i < 8; i++) o[24 + i] = y[i] ^ y[8 + i]; return o; };
const P94 = (w: Uint8Array) => { const o = new Uint8Array(32); for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++) o[i + 4 * k] = w[8 * i + k]; return o; };
const PSI = (y: Uint8Array) => { const o = new Uint8Array(32); o.set(y.subarray(2), 0); for (const j of [0, 1, 2, 3, 12, 15]) (o[30] ^= y[2 * j]), (o[31] ^= y[2 * j + 1]); return o; };
const C3 = unhex("00ff00ff00ff00ffff00ff00ff00ff0000ffff00ff0000ffff000000ffff00ff");
function f94(H: Uint8Array, M: Uint8Array, S: number[][]) {
  let U = H, V = M, W = X(U, V);
  const keys = [P94(W)];
  for (let j = 2; j <= 4; j++) { U = A94(U); if (j === 3) U = X(U, C3); V = A94(A94(V)); W = X(U, V); keys.push(P94(W)); }
  const s = concat(...keys.map((k, i) => gost64(k, S, false).enc(H.subarray(8 * i, 8 * i + 8))));
  let t = s; for (let i = 0; i < 12; i++) t = PSI(t);
  t = PSI(X(M, t)); t = X(H, t);
  for (let i = 0; i < 61; i++) t = PSI(t);
  return t;
}
const add256 = (a: Uint8Array, b: Uint8Array) => { const o = new Uint8Array(a.length); for (let i = 0, c = 0; i < a.length; i++) { const s = a[i] + b[i] + c; o[i] = s & 255; c = s >> 8; } return o; };
export function gost94(msg: Uint8Array, sbox = SBOXES["D-A (CryptoPro hash)"]) {
  let H = new Uint8Array(32), sum = new Uint8Array(32);
  for (let o = 0; o < msg.length; o += 32) {
    const M = new Uint8Array(32); M.set(msg.subarray(o, o + 32));
    H = f94(H, M, sbox); sum = add256(sum, M);
  }
  const len = new Uint8Array(32); let bitsLen = msg.length * 8;
  for (let i = 0; bitsLen; i++) (len[i] = bitsLen % 256), (bitsLen = Math.floor(bitsLen / 256));
  return f94(f94(H, len, sbox), sum, sbox);
}

// ---------- Streebog (GOST R 34.11-2012, RFC 6986) ----------
const SA = ["8e20faa72ba0b470", "47107ddd9b505a38", "ad08b0e0c3282d1c", "d8045870ef14980e", "6c022c38f90a4c07", "3601161cf205268d", "1b8e0b0e798c13c8", "83478b07b2468764", "a011d380818e8f40", "5086e740ce47c920", "2843fd2067adea10", "14aff010bdd87508", "0ad97808d06cb404", "05e23c0468365a02", "8c711e02341b2d01", "46b60f011a83988e", "90dab52a387ae76f", "486dd4151c3dfdb9", "24b86a840e90f0d2", "125c354207487869", "092e94218d243cba", "8a174a9ec8121e5d", "4585254f64090fa0", "accc9ca9328a8950", "9d4df05d5f661451", "c0a878a0a1330aa6", "60543c50de970553", "302a1e286fc58ca7", "18150f14b9ec46dd", "0c84890ad27623e0", "0642ca05693b9f70", "0321658cba93c138", "86275df09ce8aaa8", "439da0784e745554", "afc0503c273aa42a", "d960281e9d1d5215", "e230140fc0802984", "71180a8960409a42", "b60c05ca30204d21", "5b068c651810a89e", "456c34887a3805b9", "ac361a443d1c8cd2", "561b0d22900e4669", "2b838811480723ba", "9bcf4486248d9f5d", "c3e9224312c8c1a0", "effa11af0964ee50", "f97d86d98a327728", "e4fa2054a80b329c", "727d102a548b194e", "39b008152acb8227", "9258048415eb419d", "492c024284fbaec0", "aa16012142f35760", "550b8e9e21f7a530", "a48b474f9ef5dc18", "70a6a56e2440598e", "3853dc371220a247", "1ca76e95091051ad", "0edd37c48a08a6d8", "07e095624504536c", "8d70c431ac02a736", "c83862965601dd1b", "641c314b2b8ee083"].map((h) => [parseInt(h.slice(0, 8), 16), parseInt(h.slice(8), 16)]);
const SC = ["b1085bda1ecadae9ebcb2f81c0657c1f2f6a76432e45d016714eb88d7585c4fc4b7ce09192676901a2422a08a460d31505767436cc744d23dd806559f2a64507", "6fa3b58aa99d2f1a4fe39d460f70b5d7f3feea720a232b9861d55e0f16b501319ab5176b12d699585cb561c2db0aa7ca55dda21bd7cbcd56e679047021b19bb7", "f574dcac2bce2fc70a39fc286a3d843506f15e5f529c1f8bf2ea7514b1297b7bd3e20fe490359eb1c1c93a376062db09c2b6f443867adb31991e96f50aba0ab2", "ef1fdfb3e81566d2f948e1a05d71e4dd488e857e335c3c7d9d721cad685e353fa9d72c82ed03d675d8b71333935203be3453eaa193e837f1220cbebc84e3d12e", "4bea6bacad4747999a3f410c6ca923637f151c1f1686104a359e35d7800fffbdbfcd1747253af5a3dfff00b723271a167a56a27ea9ea63f5601758fd7c6cfe57", "ae4faeae1d3ad3d96fa4c33b7a3039c02d66c4f95142a46c187f9ab49af08ec6cffaa6b71c9ab7b40af21f66c2bec6b6bf71c57236904f35fa68407a46647d6e", "f4c70e16eeaac5ec51ac86febf240954399ec6c7e6bf87c9d3473e33197a93c90992abc52d822c3706476983284a05043517454ca23c4af38886564d3a14d493", "9b1f5b424d93c9a703e7aa020c6e41414eb7f8719c36de1e89b4443b4ddbc49af4892bcb929b069069d18d2bd1a5c42f36acc2355951a8d9a47f0dd4bf02e71e", "378f5a541631229b944c9ad8ec165fde3a7d3a1b258942243cd955b7e00d0984800a440bdbb2ceb17b2b8a9aa6079c540e38dc92cb1f2a607261445183235adb", "abbedea680056f52382ae548b2e4f3f38941e71cff8a78db1fffe18a1b3361039fe76702af69334b7a1e6c303b7652f43698fad1153bb6c374b4c7fb98459ced", "7bcd9ed0efc889fb3002c6cd635afe94d8fa6bbbebab07612001802114846679 8a1d71efea48b9caefbacd1d7d476e98dea2594ac06fd85d6bcaa4cd81f32d1b".replace(" ", ""), "378ee767f11631bad21380b00449b17acda43c32bcdf1d77f82012d430219f9b5d80ef9d1891cc86e71da4aa88e12852faf417d5d9b21b9948bc924af11bd720"].map((h) => unhex(h).reverse());
const TAU = Array.from({ length: 64 }, (_, i) => (i % 8) * 8 + (i >> 3));
function LPS(s: Uint8Array) {
  const p = new Uint8Array(64);
  for (let i = 0; i < 64; i++) p[i] = PI[s[TAU[i]]];
  const o = new Uint8Array(64);
  for (let w = 0; w < 8; w++) {
    let hi = 0, lo = 0;
    for (let bit = 0; bit < 64; bit++) if ((p[w * 8 + (bit >> 3)] >> (bit & 7)) & 1) { const a = SA[63 - bit]; hi ^= a[0]; lo ^= a[1]; }
    for (let k = 0; k < 4; k++) (o[w * 8 + k] = (lo >>> (8 * k)) & 255), (o[w * 8 + 4 + k] = (hi >>> (8 * k)) & 255);
  }
  return o;
}
function gN(N: Uint8Array, h: Uint8Array, m: Uint8Array) {
  let K = LPS(X(h, N)), s = m;
  for (let i = 0; i < 12; i++) { s = LPS(X(K, s)); K = LPS(X(K, SC[i])); }
  return X(X(X(K, s), h), m);
}
export function streebog(msg: Uint8Array, size: 256 | 512 = 512) {
  let h = new Uint8Array(64).fill(size === 256 ? 1 : 0), N = new Uint8Array(64), sum = new Uint8Array(64);
  const n512 = new Uint8Array(64); n512[1] = 2;
  let o = 0;
  for (; msg.length - o >= 64; o += 64) { const m = msg.slice(o, o + 64); h = gN(N, h, m); N = add256(N, n512); sum = add256(sum, m); }
  const m = new Uint8Array(64), rest = msg.length - o; m.set(msg.subarray(o)); m[rest] = 1;
  h = gN(N, h, m);
  const bl = new Uint8Array(64); bl[0] = (rest * 8) & 255; bl[1] = (rest * 8) >> 8;
  N = add256(N, bl); sum = add256(sum, m);
  const zero = new Uint8Array(64);
  h = gN(zero, gN(zero, h, N), sum);
  return size === 256 ? h.slice(32) : h;
}

/** GOST 28147-89 counter ("gamma") mode, as in the original standard. */
function cnt(c: ReturnType<typeof gost64>, data: Uint8Array, iv: Uint8Array) {
  if (iv.length !== 8) throw new Error("IV must be 8 bytes");
  const s = c.enc(iv), out = new Uint8Array(data.length);
  let n1 = u32le(s, 0), n2 = u32le(s, 4);
  for (let o = 0; o < data.length; o += 8) {
    n1 = (n1 + 0x01010101) >>> 0;
    n2 = ((n2 + 0x01010104 - 1) % 0xffffffff) + 1;
    const g = c.enc(concat(le32(n1), le32(n2)));
    for (let i = 0; i < 8 && o + i < data.length; i++) out[o + i] = data[o + i] ^ g[i];
  }
  return out;
}
/** GOST 28147-89 MAC (imitovstavka): 16-round CBC-MAC, first 4 bytes. */
export function gostMac(c: ReturnType<typeof gost64>, data: Uint8Array, iv: Uint8Array = new Uint8Array(8)) {
  let s: Uint8Array = iv.slice();
  const d = data.length <= 8 ? concat(data, new Uint8Array(16 - data.length)) : concat(data, new Uint8Array((8 - (data.length % 8)) % 8));
  for (let o = 0; o < d.length; o += 8) s = c.mac16(X(s, d.subarray(o, o + 8)));
  return s.slice(0, 4);
}
/** CryptoPro KEK diversification by UKM (RFC 4357 §6.5). */
function diversify(kek: Uint8Array, ukm: Uint8Array, S: number[][]) {
  let k = kek;
  for (let i = 0; i < 8; i++) {
    let s1 = 0, s2 = 0;
    for (let j = 0; j < 8; j++) { const w = u32le(k, 4 * j); if ((ukm[i] >> j) & 1) s1 = (s1 + w) >>> 0; else s2 = (s2 + w) >>> 0; }
    k = cryptModes(gost64(k, S, false), "CFB", k, concat(le32(s1), le32(s2)), false, "NO");
  }
  return k;
}
export function keyWrap(kek: Uint8Array, ukm: Uint8Array, cek: Uint8Array, S: number[][], cryptoPro: boolean) {
  if (ukm.length !== 8 || cek.length !== 32) throw new Error("UKM must be 8 bytes and the key 32 bytes");
  const c = gost64(cryptoPro ? diversify(kek, ukm, S) : kek, S, false);
  return concat(ukm, cryptModes(c, "ECB", cek, new Uint8Array(), false, "NO"), gostMac(c, cek, ukm));
}
export function keyUnwrap(kek: Uint8Array, wrapped: Uint8Array, S: number[][], cryptoPro: boolean) {
  if (wrapped.length !== 44) throw new Error("A wrapped key is 44 bytes: UKM (8) + key (32) + MAC (4)");
  const ukm = wrapped.subarray(0, 8), c = gost64(cryptoPro ? diversify(kek, ukm, S) : kek, S, false);
  const cek = cryptModes(c, "ECB", wrapped.subarray(8, 40), new Uint8Array(), true, "NO");
  if (hex(gostMac(c, cek, ukm)) !== hex(wrapped.subarray(40))) throw new Error("MAC check failed: wrong key or corrupted data");
  return cek;
}

// ---------- GOST R 34.10-2001/2012 signatures ----------
type Curve = { p: bigint; a: bigint; b: bigint; q: bigint; x: bigint; y: bigint; bits: 256 | 512 };
const cv = (p: string, a: string, b: string, q: string, x: string, y: string, bits: 256 | 512): Curve => { const P = BigInt(p); return { p: P, a: a === "-3" ? P - 3n : BigInt(a), b: BigInt(b), q: BigInt(q), x: BigInt(x), y: BigInt(y), bits }; };
export const CURVES: Record<string, Curve> = {
  "CryptoPro A (tc26 256 B)": cv("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFD97", "-3", "166", "0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF6C611070995AD10045841B09B761B893", "1", "0x8D91E471E0989CDA27DF505A453F2B7635294F2DDF23E3B122ACC99C9E9F1E14", 256),
  "CryptoPro B (tc26 256 C)": cv("0x8000000000000000000000000000000000000000000000000000000000000C99", "-3", "0x3E1AF419A269A5F866A7D3C25C3DF80AE979259373FF2B182F49D4CE7E1BBC8B", "0x800000000000000000000000000000015F700CFFF1A624E5E497161BCC8A198F", "1", "0x3FA8124359F96680B83D1C3EB2C070E5C545C9858D03ECFB744BF8D717717EFC", 256),
  "CryptoPro C (tc26 256 D)": cv("0x9B9F605F5A858107AB1EC85E6B41C8AACF846E86789051D37998F7B9022D759B", "-3", "0x805A", "0x9B9F605F5A858107AB1EC85E6B41C8AA582CA3511EDDFB74F02F3A6598980BB9", "0", "0x41ECE55743711A8C3CBF3783CD08C0EE4D4DC440D4641A8F366E550DFDB3BB67", 256),
  "tc26 512 A": cv("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFDC7", "-3", "0xE8C2505DEDFC86DDC1BD0B2B6667F1DA34B82574761CB0E879BD081CFD0B6265EE3CB090F30D27614CB4574010DA90DD862EF9D4EBEE4761503190785A71C760", "0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF27E69532F48D89116FF22B8D4E0560609B4B38ABFAD2B85DCACDB1411F10B275", "3", "0x7503CFE87A836AE3A61B8816E25450E6CE5E1C93ACF1ABC1778064FDCBEFA921DF1626BE4FD036E93D75E6A50E3A41E98028FE5FC235F5B889A589CB5215F2A4", 512),
  "tc26 512 B": cv("0x8000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006F", "-3", "0x687D1B459DC841457E3E06CF6F5E2517B97C7D614AF138BCBF85DC806C4B289F3E965D2DB1416D217F8B276FAD1AB69C50F78BEE1FA3106EFB8CCBC7C5140116", "0x800000000000000000000000000000000000000000000000000000000000000149A1EC142565A545ACFDB77BD9D40CFA8B996712101BEA0EC6346C54374F25BD", "2", "0x1A8F7EDA389B094C2C071E3647A8940F3C123B697578C213BE6DD9E6C8EC7335DCB228FD1EDF4A39152CBCAAF8C0398828041055F94CEEEC7E21340780FE41BD", 512),
  "Test curve (RFC 7091)": cv("0x8000000000000000000000000000000000000000000000000000000000000431", "7", "0x5FBFF498AA938CE739B8E022FBAFEF40563F6E6A3472FC2A514C0CE9DAE23B7E", "0x8000000000000000000000000000000150FE8A1892976154C59CFC193ACCF5B3", "2", "0x08E2A8A0E65147D4BD6316030E16D19C85C97F0A9CA267122B96ABBCEA7E8FC8", 256),
};
type Pt = [bigint, bigint] | null;
const padd = (c: Curve, P: Pt, Q: Pt): Pt => {
  if (!P) return Q; if (!Q) return P;
  const { p } = c;
  if (P[0] === Q[0] && mod(P[1] + Q[1], p) === 0n) return null;
  const l = P[0] === Q[0] ? mod((3n * P[0] * P[0] + c.a) * modinv(2n * P[1], p), p) : mod((Q[1] - P[1]) * modinv(Q[0] - P[0], p), p);
  const x = mod(l * l - P[0] - Q[0], p);
  return [x, mod(l * (P[0] - x) - P[1], p)];
};
export const pmul = (c: Curve, k: bigint, P: Pt): Pt => { let R: Pt = null; for (let i = BigInt(k.toString(2).length) - 1n; i >= 0n; i--) { R = padd(c, R, R); if ((k >> i) & 1n) R = padd(c, R, P); } return R; };
export const onCurve = (c: Curve, [x, y]: [bigint, bigint]) => mod(y * y - x * x * x - c.a * x - c.b, c.p) === 0n;
const curveOf = (name: string) => { const c = CURVES[name]; if (!c) throw new Error(`Unknown curve ${name}`); return c; };
/** Digest → integer α (GOST reads hash bytes little-endian). "None" means the input already is α in hex. */
const alpha = (msg: Uint8Array, digest: string) => (digest === "None" ? big(msg) : big(streebog(msg, digest === "Streebog-512" ? 512 : 256).slice().reverse()));
export function gostSign(curve: string, d: bigint, msg: Uint8Array, digest: string, kFixed?: bigint) {
  const c = curveOf(curve), n = c.bits / 8;
  let e = mod(alpha(msg, digest), c.q); if (!e) e = 1n;
  for (;;) {
    const k = kFixed ?? mod(big(rand(n + 8)), c.q - 1n) + 1n;
    const C = pmul(c, k, [c.x, c.y])!;
    const r = mod(C[0], c.q), s = mod(r * d + k * e, c.q);
    if (r && s) return hex(concat(bigBytes(r, n), bigBytes(s, n)));
    if (kFixed) throw new Error("This nonce gives r or s = 0");
  }
}
export function gostVerify(curve: string, pub: Uint8Array, msg: Uint8Array, digest: string, sig: Uint8Array) {
  const c = curveOf(curve), n = c.bits / 8;
  if (pub.length !== 2 * n || sig.length !== 2 * n) throw new Error(`Public key and signature must each be ${2 * n} bytes (x‖y, r‖s)`);
  const Q: [bigint, bigint] = [big(pub.subarray(0, n)), big(pub.subarray(n))], r = big(sig.subarray(0, n)), s = big(sig.subarray(n));
  if (!onCurve(c, Q)) throw new Error("Public key is not on the curve");
  if (!r || !s || r >= c.q || s >= c.q) return false;
  let e = mod(alpha(msg, digest), c.q); if (!e) e = 1n;
  const v = modinv(e, c.q), C = padd(c, pmul(c, mod(s * v, c.q), [c.x, c.y]), pmul(c, mod(-r * v, c.q), Q));
  return !!C && mod(C[0], c.q) === r;
}
export const gostPublic = (curve: string, d: bigint) => { const c = curveOf(curve), P = pmul(c, d, [c.x, c.y])!; return hex(concat(bigBytes(P[0], c.bits / 8), bigBytes(P[1], c.bits / 8))); };

// ---------- Tools ----------
const ALGS = ["GOST 28147 (1989)", "Magma (2015)", "Kuznyechik (2015)"];
const SBOX_NAMES = Object.keys(SBOXES);
const cipherIn = (decrypt: boolean) => [
  ...dataIn(decrypt ? "Hex" : "UTF-8"), { name: "key", label: "Key (hex, 32 bytes)" }, { name: "iv", label: "IV (hex)" },
  { name: "algorithm", kind: "choice" as const, options: ALGS, value: "GOST 28147 (1989)" }, { name: "sbox", label: "S-box (28147 only)", kind: "choice" as const, options: SBOX_NAMES, value: "E-A (CryptoPro A)" },
  { name: "mode", kind: "choice" as const, options: [...MODES, "CNT (28147 gamma)"], value: "ECB" }, { name: "padding", kind: "choice" as const, options: PADS, value: "PKCS5" },
  fmtIn("outputFormat", decrypt ? "UTF-8" : "Hex"),
];
const gostCrypt = (i: Record<string, unknown>, decrypt: boolean) => {
  const key = decode(i.key, "Hex"), iv = decode(i.iv, "Hex"), data = decode(i.input, String(i.inputFormat));
  const c = i.algorithm === "Kuznyechik (2015)" ? kuznyechik(key) : gost64(key, i.algorithm === "Magma (2015)" ? SBOXES["E-Z (Magma / TC26)"] : SBOXES[String(i.sbox)], i.algorithm === "Magma (2015)");
  if (String(i.mode).startsWith("CNT")) { if (c.size !== 8) throw new Error("CNT mode is for 64-bit GOST ciphers"); return encode(cnt(c as ReturnType<typeof gost64>, data, iv), String(i.outputFormat)); }
  return encode(cryptModes(c, String(i.mode), data, iv, decrypt, String(i.padding)), String(i.outputFormat));
};
const MK = "ffeeddccbbaa99887766554433221100f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff", KK = "8899aabbccddeeff0011223344556677fedcba98765432100123456789abcdef", K32 = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const T7091 = "Test curve (RFC 7091)", D7091 = "7a929ade789bb9be10ed359dd39a72c11b60961f49397eee1d19ce9891ec3b28", E7091 = "2dfbc1b372d89a1188c09c52e0eec61fce52032ab1022e8e67ece6672b043ee5";
const Q7091 = "7f2b49e270db6d90d8595bec458b50c58585ba1d4e9b788f6689dbd8e56fd80b26f1b489d6701dd185c8413a977b3cbbaf64d1c593d26627dffb101a87ff77da";
const S7091 = "41aa28d2f1ab148280cd9ed56feda41974053554a42767b83ad043fd39dc049301456c64ba4642a1653c235a98a60249bcd6d3f746b631df928014f6c5bf9c40";
const DIGESTS = ["Streebog-256", "Streebog-512", "None"];
const signIn = [...dataIn(), { name: "curve", kind: "choice" as const, options: Object.keys(CURVES), value: "CryptoPro A (tc26 256 B)" }, { name: "digest", label: "Digest (None = input is the hash, hex)", kind: "choice" as const, options: DIGESTS, value: "Streebog-256" }];
const bigHex = (s: unknown) => big(decode(s, "Hex"));

export const tools: Tool[] = [
  mk({
    id: "gostencrypt", name: "GOST Encrypt", summary: "Encrypt with GOST 28147-89, Magma or Kuznyechik in ECB/CBC/CFB/OFB/CTR (or the old CNT gamma mode).", group: "crypto",
    in: cipherIn(false), run: (i) => gostCrypt(i, false),
    tests: [
      [{ input: "fedcba9876543210", inputFormat: "Hex", key: MK, algorithm: "Magma (2015)", padding: "NO" }, "4ee901e5c2d8ca3d"],
      [{ input: "1122334455667700ffeeddccbbaa9988", inputFormat: "Hex", key: KK, algorithm: "Kuznyechik (2015)", padding: "NO" }, "7f679d90bebc24305a468d42b9d4edcd"],
      [{ input: "0102030405060708090a0b0c0d0e0f10", inputFormat: "Hex", key: K32, iv: "0001020304050607", mode: "CFB" }, "cb2289f974ed3edc3603b542d37002af"],
      [{ input: "0102030405060708090a0b0c0d0e0f10", inputFormat: "Hex", key: K32, iv: "0001020304050607", mode: "CNT (28147 gamma)" }, "5db108c6e2f2fa5c6bc4be5f720c32c2"],
      [{ input: "0102030405060708", inputFormat: "Hex", key: K32, padding: "NO" }, "27ca957f6426a1e4"],
    ],
  }),
  mk({
    id: "gostdecrypt", name: "GOST Decrypt", summary: "Decrypt GOST 28147-89, Magma or Kuznyechik ciphertext.", group: "crypto",
    in: cipherIn(true), run: (i) => gostCrypt(i, true),
    tests: [
      [{ input: "4ee901e5c2d8ca3d", key: MK, algorithm: "Magma (2015)", padding: "NO", outputFormat: "Hex" }, "fedcba9876543210"],
      [{ input: "7f679d90bebc24305a468d42b9d4edcd", key: KK, algorithm: "Kuznyechik (2015)", padding: "NO", outputFormat: "Hex" }, "1122334455667700ffeeddccbbaa9988"],
      [{ input: gostCrypt({ input: "Hello, GOST!", inputFormat: "UTF-8", key: KK, iv: "00112233445566778899aabbccddeeff", algorithm: "Kuznyechik (2015)", mode: "CBC", padding: "PKCS5", outputFormat: "Hex" }, false), key: KK, iv: "00112233445566778899aabbccddeeff", algorithm: "Kuznyechik (2015)", mode: "CBC" }, "Hello, GOST!"],
    ],
  }),
  mk({
    id: "gosthash", name: "GOST Hash", summary: "GOST R 34.11-94 or Streebog (GOST R 34.11-2012, 256/512-bit) digests.", group: "crypto",
    in: [...dataIn(), { name: "algorithm", kind: "choice", options: ["Streebog-256", "Streebog-512", "GOST R 34.11-94 (CryptoPro)", "GOST R 34.11-94 (test params)"], value: "Streebog-256" }],
    run: (i) => { const b = inBytes(i), a = String(i.algorithm); return hex(a.startsWith("Streebog") ? streebog(b, a.endsWith("512") ? 512 : 256) : gost94(b, SBOXES[a.includes("test") ? "D-TEST" : "D-A (CryptoPro hash)"])); },
    tests: [
      [{ input: "" }, "3f539a213e97c802cc229d474c6aa32a825a360b2a933a949fd925208d9ce1bb"],
      [{ input: "012345678901234567890123456789012345678901234567890123456789012", algorithm: "Streebog-512" }, "1b54d01a4af5b9d5cc3d86d68d285462b19abc2475222f35c085122be4ba1ffa00ad30f8767b3a82384c6574f024c311e2a481332b08ef7f41797891c1646f48"],
      [{ input: "abc", algorithm: "GOST R 34.11-94 (CryptoPro)" }, "b285056dbf18d7392d7677369524dd14747459ed8143997e163b2986f92fd42c"],
      [{ input: "", algorithm: "GOST R 34.11-94 (test params)" }, "ce85b99cc46752fffee35cab9a7b0278abb4c2d2055cff685af4912c49490f8d"],
    ],
  }),
  mk({
    id: "gostkey-wrap", name: "GOST Key Wrap", summary: "Wrap a 32-byte key with a key-encryption key (RFC 4357, plain or CryptoPro).", group: "crypto",
    in: [{ name: "key", label: "Key to wrap (hex, 32 bytes)" }, { name: "kek", label: "Key-encryption key (hex, 32 bytes)" }, { name: "ukm", label: "UKM (hex, 8 bytes)" }, { name: "variant", kind: "choice", options: ["CryptoPro", "Plain"], value: "CryptoPro" }, { name: "sbox", kind: "choice", options: SBOX_NAMES, value: "E-A (CryptoPro A)" }],
    run: (i) => hex(keyWrap(decode(i.kek, "Hex"), decode(i.ukm, "Hex"), decode(i.key, "Hex"), SBOXES[String(i.sbox)], i.variant === "CryptoPro")),
    tests: [
      [{ key: K32, kek: K32, ukm: "0102030405060708" }, "010203040506070862c914ba56f8edb0604e43876ee652ea8a7d40a170e0647fa810a0ca10ffe8cbfaf40cb6"],
      [{ key: K32, kek: K32, ukm: "0102030405060708", variant: "Plain" }, (o) => String(o).startsWith("0102030405060708") && String(o).slice(16, 32) === hex(gost64(decode(K32, "Hex"), SBOXES["E-A (CryptoPro A)"], false).enc(decode("0001020304050607", "Hex")))],
    ],
  }),
  mk({
    id: "gostkey-unwrap", name: "GOST Key Unwrap", summary: "Unwrap a GOST-wrapped key and check its MAC.", group: "crypto",
    in: [{ name: "wrapped", label: "Wrapped key (hex, 44 bytes)" }, { name: "kek", label: "Key-encryption key (hex, 32 bytes)" }, { name: "variant", kind: "choice", options: ["CryptoPro", "Plain"], value: "CryptoPro" }, { name: "sbox", kind: "choice", options: SBOX_NAMES, value: "E-A (CryptoPro A)" }],
    run: (i) => hex(keyUnwrap(decode(i.kek, "Hex"), decode(i.wrapped, "Hex"), SBOXES[String(i.sbox)], i.variant === "CryptoPro")),
    tests: [
      [{ wrapped: "010203040506070862c914ba56f8edb0604e43876ee652ea8a7d40a170e0647fa810a0ca10ffe8cbfaf40cb6", kek: K32 }, K32],
      [{ wrapped: hex(keyWrap(decode(K32, "Hex"), decode("aabbccddeeff0011", "Hex"), decode(MK, "Hex"), SBOXES["E-B (CryptoPro B)"], false)), kek: K32, variant: "Plain", sbox: "E-B (CryptoPro B)" }, MK],
    ],
  }),
  mk({
    id: "gostsign", name: "GOST Sign", summary: "Sign with GOST R 34.10-2012 / 2001 elliptic-curve signatures; output r‖s in hex.", group: "crypto",
    in: [...signIn, { name: "privateKey", label: "Private key d (hex)", kind: "secret" }, { name: "nonce", label: "Fixed nonce k (hex, testing only; blank = random)" }],
    run: (i) => gostSign(String(i.curve), bigHex(i.privateKey), inBytes(i), String(i.digest), i.nonce ? bigHex(i.nonce) : undefined),
    tests: [
      [{ input: E7091, inputFormat: "Hex", curve: T7091, digest: "None", privateKey: D7091, nonce: "77105c9b20bcd3122823c8cf6fcc7b956de33814e95b7fe64fed924594dceab3" }, S7091],
      [{ input: "hello", privateKey: "1234567890abcdef" }, (o) => gostVerify("CryptoPro A (tc26 256 B)", unhex(gostPublic("CryptoPro A (tc26 256 B)", 0x1234567890abcdefn)), new TextEncoder().encode("hello"), "Streebog-256", unhex(String(o)))],
    ],
  }),
  mk({
    id: "gostverify", name: "GOST Verify", summary: "Check a GOST R 34.10 signature (r‖s) against a public key (x‖y).", group: "crypto",
    in: [...signIn, { name: "publicKey", label: "Public key x‖y (hex)" }, { name: "signature", label: "Signature r‖s (hex)" }],
    run: (i) => (gostVerify(String(i.curve), decode(i.publicKey, "Hex"), inBytes(i), String(i.digest), decode(i.signature, "Hex")) ? "Verified OK" : "Verification failure"),
    tests: [
      [{ input: E7091, inputFormat: "Hex", curve: T7091, digest: "None", publicKey: Q7091, signature: S7091 }, "Verified OK"],
      [{ input: E7091.replace(/^2d/, "2e"), inputFormat: "Hex", curve: T7091, digest: "None", publicKey: Q7091, signature: S7091 }, "Verification failure"],
    ],
  }),
];
