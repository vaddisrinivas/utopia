import { cbc, ecb } from "@noble/ciphers/aes.js";
import { argon2d, argon2i, argon2id } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { md5, sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { unzlibSync } from "fflate";
import { b64, hex, str, tool, unb64, unhex, utf8, type Inputs, type Tool } from "./kit";
import { bin, binIn, blockMode, Blowfish, b64url, cipherIn, concat, decode, desBlock, desKeys, fails, FORMATS, keyOf, out, outIn, random, rc4, unb64url, withDefaults, xor } from "./chef-a-f-lib";

// Ciphers, MACs, KDFs and password hashes.

const HASHES = { MD5: md5, SHA1: sha1, SHA256: sha256, SHA384: sha384, SHA512: sha512 };
type HashName = keyof typeof HASHES;
const aesBlock = (key: Uint8Array) => ({ enc: (b: Uint8Array) => ecb(key, { disablePadding: true }).encrypt(b), dec: (b: Uint8Array) => ecb(key, { disablePadding: true }).decrypt(b) });
const ivOf = (i: Inputs, n: number) => (String(i.iv ?? "").trim() ? keyOf(i, "iv") : new Uint8Array(n));

// ---- AES key wrap (RFC 3394)
const kwIn = [{ name: "key", label: "Key (hex)" }, { name: "iv", label: "IV (hex)", value: "a6a6a6a6a6a6a6a6" }, { name: "input", kind: "long" as const, label: "Input (hex)" }];
function keyWrap(i: Inputs, wrap: boolean) {
  const { enc, dec } = aesBlock(unhex(i.key)), iv = unhex(i.iv ?? "a6a6a6a6a6a6a6a6"), data = unhex(String(i.input ?? ""));
  if (iv.length !== 8) throw new Error("IV must be 8 bytes");
  if (data.length % 8 || data.length < (wrap ? 16 : 24)) throw new Error(`Input must be a multiple of 8 bytes, at least ${wrap ? 16 : 24}`);
  const n = data.length / 8 - (wrap ? 0 : 1), r = Array.from({ length: n }, (_, k) => data.slice((k + (wrap ? 0 : 1)) * 8, (k + (wrap ? 1 : 2)) * 8));
  let a = wrap ? iv : data.slice(0, 8);
  const t = (j: number, k: number) => { const v = new Uint8Array(8); new DataView(v.buffer).setUint32(4, n * j + k); return v; };
  for (let jj = 0; jj < 6; jj++) for (let kk = 1; kk <= n; kk++) {
    const j = wrap ? jj : 5 - jj, k = wrap ? kk : n + 1 - kk;
    if (wrap) { const b = enc(concat(a, r[k - 1])); a = xor(b.slice(0, 8), t(j, k)); r[k - 1] = b.slice(8); }
    else { const b = dec(concat(xor(a, t(j, k)), r[k - 1])); a = b.slice(0, 8); r[k - 1] = b.slice(8); }
  }
  if (!wrap && hex(a) !== hex(iv)) throw new Error("Unwrap failed: integrity check value does not match (wrong key or IV)");
  return hex(wrap ? concat(a, ...r) : concat(...r));
}

// ---- Argon2
const ARGON = { Argon2id: argon2id, Argon2i: argon2i, Argon2d: argon2d };
const b64n = (b: Uint8Array) => b64(b).replace(/=+$/, "");
function argonRun(i: Inputs) {
  const type = (i.type ?? "Argon2id") as keyof typeof ARGON, salt = decode(String(i.salt ?? ""), i.saltFormat ?? "UTF-8");
  const [t, m, p] = [Number(i.iterations ?? 3), Number(i.memory ?? 4096), Number(i.parallelism ?? 1)];
  const h = ARGON[type](utf8(String(i.password ?? "")), salt, { t, m, p, dkLen: Number(i.length ?? 32) });
  if (i.output === "Hex") return hex(h);
  return `$${type.toLowerCase()}$v=19$m=${m},t=${t},p=${p}$${b64n(salt)}$${b64n(h)}`;
}
function argonCompare(pw: string, enc: string) {
  const m = enc.trim().match(/^\$(argon2(?:id|i|d))\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/);
  if (!m) throw new Error("Not an encoded Argon2 hash ($argon2id$v=19$m=…,t=…,p=…$salt$hash)");
  const want = unb64(m[7]), type = ("Argon2" + m[1].slice(6)) as keyof typeof ARGON;
  const got = ARGON[type](utf8(pw), unb64(m[6]), { t: +m[4], m: +m[3], p: +m[5], version: +m[2], dkLen: want.length });
  return hex(got) === hex(want) ? `Match: ${pw}` : "No match";
}

// ---- Ascon: NIST SP 800-232 (little-endian) and the v1.2 submission (big-endian). State is five 64-bit BigInts.
const M64 = (1n << 64n) - 1n, rot = (x: bigint, n: bigint) => ((x >> n) | (x << (64n - n))) & M64;
function perm(s: bigint[], rounds: number) {
  for (let r = 12 - rounds; r < 12; r++) {
    s[2] ^= BigInt(((15 - r) << 4) | r);
    s[0] ^= s[4]; s[4] ^= s[3]; s[2] ^= s[1];
    const t = s.map((x, k) => (x ^ M64) & s[(k + 1) % 5]);
    for (let k = 0; k < 5; k++) s[k] ^= t[(k + 1) % 5];
    s[1] ^= s[0]; s[0] ^= s[4]; s[3] ^= s[2]; s[2] ^= M64;
    const R: [bigint, bigint][] = [[19n, 28n], [61n, 39n], [1n, 6n], [10n, 17n], [7n, 41n]];
    for (let k = 0; k < 5; k++) s[k] ^= rot(s[k], R[k][0]) ^ rot(s[k], R[k][1]);
  }
}
type V = { le: boolean; pad: number };
const sh = (v: V, j: number) => BigInt(v.le ? 8 * (j & 7) : 56 - 8 * (j & 7));
const getB = (s: bigint[], v: V, j: number) => Number((s[j >> 3] >> sh(v, j)) & 255n);
const xorB = (s: bigint[], v: V, j: number, b: number) => { s[j >> 3] ^= BigInt(b) << sh(v, j); };
const word = (b: Uint8Array, o: number, v: V) => { let x = 0n; for (let k = 0; k < 8; k++) x |= BigInt(b[o + k] ?? 0) << sh(v, k); return x; };
/** Absorb data (padded) into the first `rate` bytes, running p^rounds after every block; `last` = also permute after the final block. */
function absorb(s: bigint[], v: V, data: Uint8Array, rate: number, rounds: number, last = true) {
  for (let o = 0; ; o += rate) {
    const n = Math.min(rate, data.length - o);
    for (let j = 0; j < n; j++) xorB(s, v, j, data[o + j]);
    if (n < rate) { xorB(s, v, n, v.pad); if (last) perm(s, rounds); return; }
    perm(s, rounds);
  }
}
const ASCON = {
  "Ascon-AEAD128 (NIST SP 800-232)": { v: { le: true, pad: 1 }, iv: 0x00001000808c0001n, rate: 16, pb: 8, dsep: 1n << 63n },
  "Ascon-128 (v1.2)": { v: { le: false, pad: 0x80 }, iv: 0x80400c0600000000n, rate: 8, pb: 6, dsep: 1n },
};
function asconAead(i: Inputs, encrypt: boolean) {
  const a = ASCON[(i.variant ?? "Ascon-AEAD128 (NIST SP 800-232)") as keyof typeof ASCON], { v, rate } = a;
  const key = keyOf(i), nonce = keyOf(i, "nonce"), ad = decode(String(i.ad ?? ""), i.adFormat ?? "UTF-8");
  if (key.length !== 16 || nonce.length !== 16) throw new Error("Key and nonce must be 16 bytes each");
  const K = [word(key, 0, v), word(key, 8, v)], s = [a.iv, K[0], K[1], word(nonce, 0, v), word(nonce, 8, v)];
  perm(s, 12); s[3] ^= K[0]; s[4] ^= K[1];
  if (ad.length) absorb(s, v, ad, rate, a.pb);
  s[4] ^= a.dsep;
  let data = bin(i), tag: Uint8Array | undefined;
  if (!encrypt) { if (data.length < 16) throw new Error("Input too short for a tag"); tag = data.slice(-16); data = data.slice(0, -16); }
  const o = new Uint8Array(data.length);
  for (let p = 0; ; p += rate) {
    const n = Math.min(rate, data.length - p);
    for (let j = 0; j < n; j++) {
      o[p + j] = getB(s, v, j) ^ data[p + j];
      xorB(s, v, j, encrypt ? data[p + j] : o[p + j]);
    }
    if (n < rate) { xorB(s, v, n, v.pad); break; }
    perm(s, a.pb);
  }
  const f = rate / 8;
  s[f] ^= K[0]; s[f + 1] ^= K[1];
  perm(s, 12);
  const t = new Uint8Array(16);
  for (let j = 0; j < 16; j++) t[j] = getB([s[3] ^ K[0], s[4] ^ K[1]], v, j);
  if (encrypt) return out(concat(o, t), i);
  if (hex(t) !== hex(tag!)) throw new Error("Authentication failed: tag does not match");
  return out(o, i);
}
const HASHV = {
  "Ascon-Hash256 (NIST SP 800-232)": { v: { le: true, pad: 1 }, iv: 0x0000080100cc0002n },
  "Ascon-Hash (v1.2)": { v: { le: false, pad: 0x80 }, iv: 0x00400c0000000100n },
};
function asconHash(data: Uint8Array, variant: keyof typeof HASHV) {
  const { v, iv } = HASHV[variant], s = [iv, 0n, 0n, 0n, 0n], o = new Uint8Array(32);
  perm(s, 12);
  absorb(s, v, data, 8, 12);
  for (let k = 0; k < 32; k++) { if (k && !(k & 7)) perm(s, 12); o[k] = getB(s, v, k & 7); }
  return o;
}
function asconMac(key: Uint8Array, data: Uint8Array) {
  if (key.length !== 16) throw new Error("Key must be 16 bytes");
  const v = { le: false, pad: 0x80 }, s = [0x80808c0000000080n, word(key, 0, v), word(key, 8, v), 0n, 0n];
  perm(s, 12);
  absorb(s, v, data, 32, 12, false);
  s[4] ^= 1n;
  perm(s, 12);
  return Uint8Array.from({ length: 16 }, (_, j) => getB(s, v, j));
}

// ---- bcrypt (own Blowfish, EksBlowfish setup)
const BC = "./ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const bcEnc = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0), k = Math.min(3, b.length - i) + 1;
    for (let j = 0; j < k; j++) s += BC[(n >> (18 - 6 * j)) & 63];
  }
  return s;
};
const bcDec = (s: string, len: number) => {
  const v = Array.from(s, (c) => { const x = BC.indexOf(c); if (x < 0) throw new Error(`Invalid bcrypt base64 character "${c}"`); return x; }), o: number[] = [];
  for (let i = 0; i < v.length && o.length < len; i += 4) {
    const n = (v[i] << 18) | ((v[i + 1] ?? 0) << 12) | ((v[i + 2] ?? 0) << 6) | (v[i + 3] ?? 0);
    o.push(n >> 16, (n >> 8) & 255, n & 255);
  }
  return Uint8Array.from(o.slice(0, len));
};
function bcrypt(pw: string, cost: number, salt: Uint8Array, minor = "2b") {
  if (cost < 4 || cost > 31) throw new Error("Cost must be 4–31");
  const key = concat(utf8(pw), new Uint8Array(1)).slice(0, 72), bf = new Blowfish();
  bf.expand(key, salt);
  for (let n = 2 ** cost; n > 0; n--) (bf.expand(key), bf.expand(salt));
  const c = utf8("OrpheanBeholderScryDoubt"), dv = new DataView(c.buffer);
  for (let b = 0; b < 24; b += 8) {
    let l = dv.getUint32(b), r = dv.getUint32(b + 4);
    for (let k = 0; k < 64; k++) [l, r] = bf.enc(l, r);
    dv.setUint32(b, l); dv.setUint32(b + 4, r);
  }
  return `$${minor}$${String(cost).padStart(2, "0")}$${bcEnc(salt)}${bcEnc(c.slice(0, 23))}`;
}
const bcParse = (h: string) => {
  const m = h.trim().match(/^\$(2[abxy]?)\$(\d\d)\$([./A-Za-z0-9]{22})([./A-Za-z0-9]{31})$/);
  if (!m) throw new Error("Not a bcrypt hash ($2b$10$ + 53 characters)");
  return { version: m[1], cost: +m[2], salt: m[3], hash: m[4] };
};

// ---- ChaCha (own core, 8/12/20 rounds; 64-bit nonce = original, 96-bit = RFC 8439)
function chacha(key: Uint8Array, nonce: Uint8Array, counter: number, rounds: number, data: Uint8Array) {
  if (key.length !== 32 && key.length !== 16) throw new Error("Key must be 16 or 32 bytes");
  if (nonce.length !== 8 && nonce.length !== 12) throw new Error("Nonce must be 8 or 12 bytes");
  const w = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
  const k32 = key.length === 32 ? key : concat(key, key), c = utf8(key.length === 32 ? "expand 32-byte k" : "expand 16-byte k");
  const st = new Uint32Array(16);
  for (let j = 0; j < 4; j++) st[j] = w(c, j * 4);
  for (let j = 0; j < 8; j++) st[4 + j] = w(k32, j * 4);
  const n = nonce.length / 4;
  for (let j = 0; j < n; j++) st[16 - n + j] = w(nonce, j * 4);
  const o = new Uint8Array(data.length), x = new Uint32Array(16);
  const qr = (a: number, b: number, c2: number, d: number) => {
    const r = (v: number, s: number) => (v << s) | (v >>> (32 - s));
    x[a] += x[b]; x[d] = r(x[d] ^ x[a], 16); x[c2] += x[d]; x[b] = r(x[b] ^ x[c2], 12);
    x[a] += x[b]; x[d] = r(x[d] ^ x[a], 8); x[c2] += x[d]; x[b] = r(x[b] ^ x[c2], 7);
  };
  let ctr = counter;
  for (let p = 0; p < data.length; p += 64, ctr++) {
    st[12] = ctr >>> 0;
    if (n === 2) st[13] = Math.floor(ctr / 2 ** 32);
    x.set(st);
    for (let r = 0; r < rounds; r += 2) { qr(0, 4, 8, 12); qr(1, 5, 9, 13); qr(2, 6, 10, 14); qr(3, 7, 11, 15); qr(0, 5, 10, 15); qr(1, 6, 11, 12); qr(2, 7, 8, 13); qr(3, 4, 9, 14); }
    for (let j = 0; j < 64 && p + j < data.length; j++) o[p + j] = data[p + j] ^ (((x[j >> 2] + st[j >> 2]) >>> (8 * (j & 3))) & 255);
  }
  return o;
}

// ---- CMAC over AES or Triple DES
const tdes = (key: Uint8Array) => {
  if (key.length !== 16 && key.length !== 24) throw new Error("Triple DES key must be 16 or 24 bytes");
  const ks = [key.slice(0, 8), key.slice(8, 16), key.length === 24 ? key.slice(16) : key.slice(0, 8)].map(desKeys);
  return { enc: (b: Uint8Array) => desBlock(ks[2], desBlock(ks[1], desBlock(ks[0], b), true)), dec: (b: Uint8Array) => desBlock(ks[0], desBlock(ks[1], desBlock(ks[2], b, true)), true) };
};
function cmac(enc: (b: Uint8Array) => Uint8Array, bs: number, msg: Uint8Array) {
  const dbl = (b: Uint8Array) => { const o = b.map((x, k) => ((x << 1) | ((b[k + 1] ?? 0) >> 7)) & 255); if (b[0] & 128) o[bs - 1] ^= bs === 16 ? 0x87 : 0x1b; return o; };
  const k1 = dbl(enc(new Uint8Array(bs))), k2 = dbl(k1), n = Math.max(1, Math.ceil(msg.length / bs)), full = msg.length && msg.length % bs === 0;
  const last = new Uint8Array(bs);
  last.set(msg.subarray((n - 1) * bs));
  if (!full) last[msg.length - (n - 1) * bs] = 0x80;
  let x: Uint8Array = new Uint8Array(bs);
  for (let k = 0; k < n - 1; k++) x = enc(xor(x, msg.subarray(k * bs, k * bs + bs)));
  return enc(xor(xor(x, last), full ? k1 : k2));
}

// ---- OpenSSL EVP_BytesToKey
function evp(pass: Uint8Array, salt: Uint8Array, bytes: number, iter: number, h: HashName) {
  const H = HASHES[h];
  let o = new Uint8Array(0), prev = new Uint8Array(0);
  while (o.length < bytes) { let d = H(concat(prev, pass, salt)); for (let k = 1; k < iter; k++) d = H(d); prev = d; o = concat(o, d); }
  return o.slice(0, bytes);
}

// ---- Fernet
function fernetKey(k: string) { const b = unb64url(String(k ?? "").trim()); if (b.length !== 32) throw new Error("Fernet key must be 32 bytes, url-safe base64"); return { sign: b.slice(0, 16), enc: b.slice(16) }; }
const fernetEnc = (key: string, msg: string, time?: number, ivHex?: string) => {
  const k = fernetKey(key), iv = ivHex?.trim() ? unhex(ivHex) : random(16), ts = new Uint8Array(8);
  new DataView(ts.buffer).setBigUint64(0, BigInt(Math.floor(time ?? Date.now() / 1000)));
  const body = concat(Uint8Array.of(0x80), ts, iv, cbc(k.enc, iv).encrypt(utf8(msg)));
  return b64(concat(body, hmac(sha256, k.sign, body))).replace(/\+/g, "-").replace(/\//g, "_");
};
function fernetDec(key: string, token: string, ttl = 0) {
  const k = fernetKey(key), t = unb64url(token.trim().replace(/=+$/, ""));
  if (t[0] !== 0x80 || t.length < 73) throw new Error("Not a Fernet token");
  const body = t.slice(0, -32);
  if (hex(hmac(sha256, k.sign, body)) !== hex(t.slice(-32))) throw new Error("Invalid token: signature does not match (wrong key?)");
  const ts = Number(new DataView(body.buffer).getBigUint64(1));
  if (ttl > 0 && Date.now() / 1000 - ts > ttl) throw new Error("Token has expired");
  return str(cbc(k.enc, body.slice(9, 25)).decrypt(body.slice(25)));
}

// ---- Flask sessions (itsdangerous: HMAC-SHA1, key = HMAC(secret, "cookie-session"))
function flaskParse(cookie: string) {
  const c = cookie.trim(), zipped = c.startsWith("."), parts = (zipped ? c.slice(1) : c).split(".");
  if (parts.length !== 3) throw new Error("Expected payload.timestamp.signature");
  let raw = unb64url(parts[0]);
  if (zipped) raw = unzlibSync(raw);
  const ts = parts[1] ? Number(unb64url(parts[1]).reduce((n, x) => n * 256 + x, 0)) : 0;
  return { payload: JSON.parse(str(raw)), timestamp: ts, signed: c.slice(0, c.lastIndexOf(".")), signature: parts[2] };
}
const flaskSig = (secret: string, value: string, salt = "cookie-session") => b64url(hmac(sha1, hmac(sha1, utf8(secret), utf8(salt)), utf8(value)));
const tsB64 = (t: number) => { const b: number[] = []; for (let n = Math.floor(t); n > 0; n = Math.floor(n / 256)) b.unshift(n % 256); return b64url(Uint8Array.from(b)); };

// ---- ECDSA signature formats
const derLen = (n: number) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]);
const derInt = (b: Uint8Array) => { let i = 0; while (i < b.length - 1 && !b[i]) i++; const v = b[i] & 128 ? concat(Uint8Array.of(0), b.slice(i)) : b.slice(i); return concat(Uint8Array.of(2, ...derLen(v.length)), v); };
function ecdsaRS(s: string, fmt: string): [Uint8Array, Uint8Array] {
  const t = s.trim();
  if (fmt === "Auto") fmt = t.startsWith("{") ? "Raw JSON" : /^30[0-9a-f]+$/i.test(t) && parseInt(t.slice(2, 4), 16) <= t.length / 2 ? "ASN.1 HEX" : /^[0-9a-f]+$/i.test(t) ? "P1363 HEX" : "JSON Web Signature";
  if (fmt === "Raw JSON") { const j = JSON.parse(t); return [unhex(j.r), unhex(j.s)]; }
  if (fmt === "P1363 HEX" || fmt === "JSON Web Signature") { const b = fmt === "P1363 HEX" ? unhex(t) : unb64url(t); if (!b.length || b.length % 2) throw new Error("Signature must be r‖s of equal length"); return [b.slice(0, b.length / 2), b.slice(b.length / 2)]; }
  const b = unhex(t);
  let p = 0;
  const len = () => { let n = b[p++]; if (n & 128) { let k = n & 127; n = 0; while (k--) n = n * 256 + b[p++]; } return n; };
  const int = () => { if (b[p++] !== 2) throw new Error("Expected an INTEGER"); const n = len(); const v = b.slice(p, p + n); p += n; let i = 0; while (i < v.length - 1 && !v[i]) i++; return v.slice(i); };
  if (b[p++] !== 0x30) throw new Error("Not an ASN.1 SEQUENCE");
  len();
  return [int(), int()];
}
function ecdsaOut(r: Uint8Array, s: Uint8Array, fmt: string) {
  const n = Math.max(r.length, s.length), pad = (b: Uint8Array) => concat(new Uint8Array(n - b.length), b);
  if (fmt === "ASN.1 HEX") { const body = concat(derInt(r), derInt(s)); return hex(concat(Uint8Array.of(0x30, ...derLen(body.length)), body)); }
  if (fmt === "P1363 HEX") return hex(concat(pad(r), pad(s)));
  if (fmt === "JSON Web Signature") return b64url(concat(pad(r), pad(s)));
  return JSON.stringify({ r: hex(r), s: hex(s) });
}

// ---- Analyse hash: candidate algorithms by digest length
const BY_BITS: Record<number, string[]> = {
  4: ["Fletcher-4", "Luhn algorithm", "Verhoeff algorithm"], 8: ["Fletcher-8", "CRC-8"], 16: ["BSD checksum", "CRC-16", "SYSV checksum", "Fletcher-16"],
  32: ["CRC-32", "Fletcher-32", "Adler-32"], 64: ["CRC-64", "RIPEMD-64", "SipHash"], 128: ["MD5", "MD4", "MD2", "HAVAL-128", "RIPEMD-128", "Snefru", "Tiger-128", "NTLM"],
  160: ["SHA-1", "SHA-0", "FSB-160", "HAS-160", "HAVAL-160", "RIPEMD-160", "Tiger-160"], 192: ["Tiger", "HAVAL-192"], 224: ["SHA-224", "SHA3-224", "SHA-512/224", "ECOH-224", "FSB-224", "HAVAL-224"],
  256: ["SHA-256", "SHA3-256", "SHA-512/256", "BLAKE2s-256", "BLAKE2b-256", "BLAKE3", "Keccak-256", "ECOH-256", "FSB-256", "GOST R 34.11-94", "GOST R 34.11-2012 (256)", "HAVAL-256", "PANAMA", "RIPEMD-256", "Snefru"],
  320: ["RIPEMD-320"], 384: ["SHA-384", "SHA3-384", "BLAKE2b-384", "ECOH-384", "FSB-384"], 512: ["SHA-512", "SHA3-512", "BLAKE2b-512", "GOST R 34.11-2012 (512)", "Grøstl", "JH", "MD6", "Spectral Hash", "SWIFFT", "Whirlpool"],
  1024: ["Fowler-Noll-Vo (1024)"],
};
function analyseHash(s: string) {
  const h = s.trim().replace(/\s/g, "");
  if (!/^[0-9a-f]+$/i.test(h)) throw new Error("Expected a hash in hex");
  const bits = h.length * 4, list = BY_BITS[bits];
  return `Hash length: ${h.length}\nByte length: ${h.length / 2}\nBit length:  ${bits}\n\n` + (list ? `Based on the length, this hash could have been generated by one of the following hashing functions:\n${list.join("\n")}` : "No known hashing function produces a digest of this length.");
}

const pw = { name: "password", kind: "secret" as const };
const blockTool = (id: string, name: string, cipher: "Blowfish" | "DES", encrypt: boolean, tests: Tool["tests"]): Tool => tool({
  id, name, group: "crypto", summary: `${encrypt ? "Encrypt" : "Decrypt"} with ${cipher} (64-bit blocks) in CBC, ECB, CFB, OFB or CTR mode.`,
  in: cipherIn(cipher === "DES" ? "8 bytes" : "4–56 bytes", "8 bytes (not used by ECB)", encrypt),
  run: (i) => {
    const key = keyOf(i);
    let enc, dec;
    if (cipher === "DES") { const ks = desKeys(key); enc = (b: Uint8Array) => desBlock(ks, b); dec = (b: Uint8Array) => desBlock(ks, b, true); }
    else { if (key.length < 4 || key.length > 56) throw new Error("Blowfish key must be 4–56 bytes"); const bf = new Blowfish(key); enc = (b: Uint8Array) => bf.block(b); dec = (b: Uint8Array) => bf.block(b, true); }
    return out(blockMode(enc, dec, 8, i.mode ?? "CBC", ivOf(i, 8), bin(i), encrypt), i);
  },
  tests,
});

export const tools: Tool[] = ([
  tool({
    id: "aeskey-wrap", name: "AES Key Wrap", group: "crypto", summary: "Wrap a key with AES (RFC 3394), adding an integrity check.", in: kwIn,
    run: (i) => keyWrap(i, true),
    tests: [
      [{ key: "000102030405060708090A0B0C0D0E0F", iv: "a6a6a6a6a6a6a6a6", input: "00112233445566778899AABBCCDDEEFF" }, "1fa68b0a8112b447aef34bd8fb5a7b829d3e862371d2cfe5"],
      [{ key: "000102030405060708090A0B0C0D0E0F1011121314151617", input: "00112233445566778899AABBCCDDEEFF" }, "96778b25ae6ca435f92b5b97c050aed2468ab8a17ad84e5d"],
    ],
  }),
  tool({
    id: "aeskey-unwrap", name: "AES Key Unwrap", group: "crypto", summary: "Unwrap an RFC 3394 AES-wrapped key and check its integrity.", in: kwIn,
    run: (i) => keyWrap(i, false),
    tests: [
      [{ key: "000102030405060708090A0B0C0D0E0F", iv: "a6a6a6a6a6a6a6a6", input: "1FA68B0A8112B447AEF34BD8FB5A7B829D3E862371D2CFE5" }, "00112233445566778899aabbccddeeff"],
      [{ key: "000102030405060708090A0B0C0D0E0F", input: "1FA68B0A8112B447AEF34BD8FB5A7B829D3E862371D2CFE5" }, () => fails(() => keyWrap({ key: "00".repeat(16), input: "1FA68B0A8112B447AEF34BD8FB5A7B829D3E862371D2CFE5" }, false))],
    ],
  }),
  tool({
    id: "argon2", name: "Argon2", group: "crypto", summary: "Hash a password with Argon2 (id, i or d), the memory-hard password hash.",
    in: [pw, { name: "salt", value: "somesalt" }, { name: "saltFormat", label: "Salt format", kind: "choice", options: FORMATS, value: "UTF-8" }, { name: "iterations", kind: "number", value: 3 },
      { name: "memory", label: "Memory (KiB)", kind: "number", value: 4096 }, { name: "parallelism", kind: "number", value: 1 }, { name: "length", label: "Hash length (bytes)", kind: "number", value: 32 },
      { name: "type", kind: "choice", options: Object.keys(ARGON), value: "Argon2id" }, { name: "output", kind: "choice", options: ["Encoded hash", "Hex"], value: "Encoded hash" }],
    run: argonRun,
    tests: [
      [{ password: "password", salt: "somesalt", iterations: 2, memory: 65536, parallelism: 4, length: 24, type: "Argon2i" }, "$argon2i$v=19$m=65536,t=2,p=4$c29tZXNhbHQ$RdescudvJCsgt3ub+b+dWRWJTmaaJObG"],
      [{ password: "password", salt: "somesalt", iterations: 2, memory: 65536, parallelism: 4, length: 24, type: "Argon2i", output: "Hex" }, "45d7ac72e76f242b20b77b9bf9bf9d5915894e669a24e6c6"],
    ],
  }),
  tool({
    id: "argon2-compare", name: "Argon2 Compare", group: "crypto", summary: "Check a password against an encoded Argon2 hash.",
    in: [pw, { name: "hash", label: "Encoded hash" }], run: (i) => argonCompare(String(i.password ?? ""), String(i.hash ?? "")),
    tests: [
      [{ password: "password", hash: "$argon2i$v=19$m=65536,t=2,p=4$c29tZXNhbHQ$RdescudvJCsgt3ub+b+dWRWJTmaaJObG" }, "Match: password"],
      [{ password: "Password", hash: "$argon2i$v=19$m=65536,t=2,p=4$c29tZXNhbHQ$RdescudvJCsgt3ub+b+dWRWJTmaaJObG" }, "No match"],
    ],
  }),
  ...([true, false] as const).map((enc) => tool({
    id: enc ? "ascon-encrypt" : "ascon-decrypt", name: enc ? "Ascon Encrypt" : "Ascon Decrypt", group: "crypto",
    summary: enc ? "Authenticated encryption with Ascon (the NIST lightweight standard); output is ciphertext + 16-byte tag." : "Decrypt and verify Ascon ciphertext + tag.",
    in: [{ name: "key", label: "Key (16 bytes)" }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" }, { name: "nonce", label: "Nonce (16 bytes)" },
      { name: "nonceFormat", label: "Nonce format", kind: "choice", options: FORMATS, value: "Hex" }, { name: "ad", label: "Associated data" }, { name: "adFormat", label: "Associated data format", kind: "choice", options: FORMATS, value: "UTF-8" },
      { name: "variant", kind: "choice", options: Object.keys(ASCON), value: "Ascon-AEAD128 (NIST SP 800-232)" }, ...binIn("input", enc ? "UTF-8" : "Hex"), outIn(enc ? "Hex" : "UTF-8")],
    run: (i) => asconAead(i, enc),
    tests: enc ? [
      [{ key: "000102030405060708090a0b0c0d0e0f", nonce: "101112131415161718191a1b1c1d1e1f", input: "" }, "4f9c278211bec9316bf68f46ee8b2ec6"],
      [{ key: "000102030405060708090a0b0c0d0e0f", nonce: "000102030405060708090a0b0c0d0e0f", input: "", variant: "Ascon-128 (v1.2)" }, "e355159f292911f794cb1432a0103a8a"],
    ] : [
      [{ key: "000102030405060708090a0b0c0d0e0f", nonce: "101112131415161718191a1b1c1d1e1f", input: "4f9c278211bec9316bf68f46ee8b2ec6" }, ""],
      [{ key: "000102030405060708090a0b0c0d0e0f", nonce: "101112131415161718191a1b1c1d1e1f", input: "4f9c278211bec9316bf68f46ee8b2ec6" }, () => { const k = { key: "0f".repeat(16), nonce: "a0".repeat(16), ad: "hdr", output: "UTF-8" }; const c = asconAead({ ...k, input: "Hello, Ascon! A message over two blocks.", output: "Hex" }, true) as string; return asconAead({ ...k, input: c, inputFormat: "Hex" }, false) === "Hello, Ascon! A message over two blocks." && fails(() => asconAead({ ...k, ad: "hdX", input: c, inputFormat: "Hex" }, false)); }],
    ],
  })),
  tool({
    id: "ascon-hash", name: "Ascon Hash", group: "crypto", summary: "256-bit Ascon hash (NIST SP 800-232 Ascon-Hash256, or the v1.2 Ascon-Hash).",
    in: [...binIn(), { name: "variant", kind: "choice", options: Object.keys(HASHV), value: "Ascon-Hash256 (NIST SP 800-232)" }],
    run: (i) => hex(asconHash(bin(i), (i.variant ?? "Ascon-Hash256 (NIST SP 800-232)") as keyof typeof HASHV)),
    tests: [
      [{ input: "" }, "0b3be5850f2f6b98caf29f8fdea89b64a1fa70aa249b8f839bd53baa304d92b2"],
      [{ input: "", variant: "Ascon-Hash (v1.2)" }, "7346bc14f036e87ae03d0997913088f5f68411434b3cf8b54fa796a80d251f91"],
    ],
  }),
  tool({
    id: "ascon-mac", name: "Ascon MAC", group: "crypto", summary: "128-bit message authentication code with Ascon-Mac and a 16-byte key.",
    in: [{ name: "key", label: "Key (16 bytes)" }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" }, ...binIn()],
    run: (i) => hex(asconMac(keyOf(i), bin(i))),
    tests: [
      [{ key: "000102030405060708090a0b0c0d0e0f", input: "" }, "eb1af688825d66bf2d53e135f9323315"],
      [{ key: "000102030405060708090a0b0c0d0e0f", input: "00010203", inputFormat: "Hex" }, (o) => typeof o === "string" && /^[0-9a-f]{32}$/.test(o) && o !== "eb1af688825d66bf2d53e135f9323315"],
    ],
  }),
  tool({
    id: "basic-auth-generator", name: "Basic Auth Generator", group: "network", summary: "Build an HTTP Basic Authorization header from a username and password.",
    in: [{ name: "username" }, pw], run: (i) => `Authorization: Basic ${b64(utf8(`${i.username ?? ""}:${i.password ?? ""}`))}`,
    tests: [[{ username: "Aladdin", password: "open sesame" }, "Authorization: Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ=="], [{ username: "", password: "" }, "Authorization: Basic Og=="]],
  }),
  tool({
    id: "bcrypt", name: "Bcrypt", group: "crypto", summary: "Hash a password with bcrypt at a chosen cost.",
    in: [pw, { name: "rounds", label: "Cost (rounds = 2^cost)", kind: "number", value: 10 }, { name: "salt", hint: "22 bcrypt-base64 characters; blank = random" }, { name: "version", kind: "choice", options: ["2b", "2a", "2y"], value: "2b" }],
    run: (i) => bcrypt(String(i.password ?? ""), Number(i.rounds ?? 10), String(i.salt ?? "").trim() ? bcDec(String(i.salt).trim(), 16) : random(16), i.version ?? "2b"),
    tests: [
      [{ password: "U*U", rounds: 5, salt: "CCCCCCCCCCCCCCCCCCCCC.", version: "2a" }, "$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW"],
      [{ password: "", rounds: 6, salt: "DCq7YPn5Rq63x1Lad4cll.", version: "2a" }, "$2a$06$DCq7YPn5Rq63x1Lad4cll.TV4S6ytwfsfvkgY8jIucDrjc8deX1s."],
      [{ password: "x", rounds: 4 }, (o) => typeof o === "string" && /^\$2b\$04\$[./A-Za-z0-9]{53}$/.test(o)],
    ],
  }),
  tool({
    id: "bcrypt-compare", name: "Bcrypt Compare", group: "crypto", summary: "Check a password against a bcrypt hash.",
    in: [pw, { name: "hash" }],
    run: (i) => { const h = bcParse(String(i.hash ?? "")); return bcrypt(String(i.password ?? ""), h.cost, bcDec(h.salt, 16), h.version) === String(i.hash).trim() ? `Match: ${i.password}` : "No match"; },
    tests: [
      [{ password: "U*U", hash: "$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW" }, "Match: U*U"],
      [{ password: "U*V", hash: "$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW" }, "No match"],
    ],
  }),
  tool({
    id: "bcrypt-parse", name: "Bcrypt Parse", group: "crypto", summary: "Split a bcrypt hash into version, cost, salt and hash.",
    in: [{ name: "hash" }], run: (i) => { const h = bcParse(String(i.hash ?? "")); return { ...h, rounds: 2 ** h.cost, saltHex: hex(bcDec(h.salt, 16)) }; },
    tests: [
      [{ hash: "$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW" }, { version: "2a", cost: 5, salt: "CCCCCCCCCCCCCCCCCCCCC.", hash: "E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW", rounds: 32, saltHex: "10410410410410410410410410410410" }],
      [{ hash: "$2y$12$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW" }, (o) => (o as { rounds: number }).rounds === 4096 && fails(() => bcParse("$2a$05$short"))],
    ],
  }),
  blockTool("blowfish-encrypt", "Blowfish Encrypt", "Blowfish", true, [
    [{ key: "0000000000000000", mode: "ECB", input: "0000000000000000", inputFormat: "Hex", output: "Hex" }, "4ef997456198dd78b0d4acb28aa5ebe3"],
    [{ key: "0123456789abcdef", iv: "0000000000000000", mode: "CBC", input: "Hello, World!" }, "8cd2ef88a532492052d6260a4573b612"],
  ]),
  blockTool("blowfish-decrypt", "Blowfish Decrypt", "Blowfish", false, [
    [{ key: "0123456789abcdef", iv: "0000000000000000", mode: "CBC", input: "8cd2ef88a532492052d6260a4573b612" }, "Hello, World!"],
    [{ key: "0000000000000000", mode: "ECB", input: "4ef997456198dd78b0d4acb28aa5ebe3", output: "Hex" }, "0000000000000000"],
  ]),
  tool({
    id: "cha-cha", name: "ChaCha", group: "crypto", summary: "Encrypt or decrypt with the ChaCha stream cipher (20, 12 or 8 rounds).",
    in: [{ name: "key", hint: "32 or 16 bytes" }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" }, { name: "nonce", hint: "12 bytes (RFC 8439) or 8 bytes" },
      { name: "nonceFormat", label: "Nonce format", kind: "choice", options: FORMATS, value: "Hex" }, { name: "counter", kind: "number", value: 0 }, { name: "rounds", kind: "choice", options: ["20", "12", "8"], value: "20" },
      ...binIn("input", "UTF-8"), outIn("Hex")],
    run: (i) => out(chacha(keyOf(i), keyOf(i, "nonce"), Number(i.counter ?? 0), Number(i.rounds ?? 20), bin(i)), i),
    tests: [
      [{ key: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", nonce: "000000000000004a00000000", counter: 1, input: "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it." },
        "6e2e359a2568f98041ba0728dd0d6981e97e7aec1d4360c20a27afccfd9fae0bf91b65c5524733ab8f593dabcd62b3571639d624e65152ab8f530c359f0861d807ca0dbf500d6a6156a38e088a22b65e52bc514d16ccf806818ce91ab77937365af90bbf74a35be6b40b8eedf2785e42874d"],
      // RFC 8439 §2.3.2 block function vector: keystream at counter 1
      [{ key: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", nonce: "000000090000004a00000000", counter: 1, input: "00".repeat(16), inputFormat: "Hex" }, "10f1e7e4d13b5915500fdd1fa32071c4"],
      // original ChaCha20 (8-byte nonce), all-zero key: draft-agl-tls-chacha20poly1305 vector
      [{ key: "00".repeat(32), nonce: "0000000000000000", input: "00".repeat(16), inputFormat: "Hex" }, "76b8e0ada0f13d90405d6ae55386bd28"],
    ],
  }),
  ...([true, false] as const).map((enc) => tool({
    id: enc ? "cipher-saber2-encrypt" : "cipher-saber2-decrypt", name: enc ? "CipherSaber2 Encrypt" : "CipherSaber2 Decrypt", group: "crypto",
    summary: enc ? "CipherSaber-2: RC4 keyed with passphrase + a random 10-byte IV, key schedule repeated N times." : "Decrypt CipherSaber-2 (the first 10 bytes are the IV).",
    in: [{ name: "key", label: "Passphrase", kind: "secret" }, { name: "rounds", kind: "number", value: 20 }, ...binIn("input", enc ? "UTF-8" : "Hex"), outIn(enc ? "Hex" : "UTF-8"),
      ...(enc ? [{ name: "iv", label: "IV (10 bytes hex, blank = random)" }] : [])],
    run: (i) => {
      const key = utf8(String(i.key ?? "")), d = bin(i), r = Number(i.rounds ?? 20);
      if (enc) { const iv = String(i.iv ?? "").trim() ? unhex(i.iv) : random(10); return out(concat(iv, rc4(concat(key, iv), d, r)), i); }
      if (d.length < 10) throw new Error("Input shorter than the 10-byte IV");
      return out(rc4(concat(key, d.slice(0, 10)), d.slice(10), r), i);
    },
    tests: enc ? [
      [{ key: "secret", input: "Hello, World!", iv: "00010203040506070809" }, "00010203040506070809409443a3b92d325ded4b6f96cd"],
      [{ key: "secret", input: "Hi", iv: "00010203040506070809", rounds: 1 }, "00010203040506070809db1c"],
    ] : [
      [{ key: "secret", input: "00010203040506070809409443a3b92d325ded4b6f96cd" }, "Hello, World!"],
      [{ key: "secret", input: "00010203040506070809db1c", rounds: 1 }, "Hi"],
    ],
  })),
  tool({
    id: "cmac", name: "CMAC", group: "crypto", summary: "Cipher-based MAC (RFC 4493) with AES or Triple DES.",
    in: [{ name: "key" }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" }, { name: "cipher", kind: "choice", options: ["AES", "Triple DES"], value: "AES" }, ...binIn()],
    run: (i) => { const key = keyOf(i), c = i.cipher === "Triple DES" ? [tdes(key).enc, 8] as const : [aesBlock(key).enc, 16] as const; return hex(cmac(c[0], c[1], bin(i))); },
    tests: [
      [{ key: "2b7e151628aed2a6abf7158809cf4f3c", input: "" }, "bb1d6929e95937287fa37d129b756746"],
      [{ key: "2b7e151628aed2a6abf7158809cf4f3c", input: "6bc1bee22e409f96e93d7e117393172a", inputFormat: "Hex" }, "070a16b46b4d4144f79bdd9dd04a287c"],
      [{ key: "2b7e151628aed2a6abf7158809cf4f3c", input: "6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411", inputFormat: "Hex" }, "dfa66747de9ae63030ca32611497c827"],
      [{ key: "0123456789abcdef23456789abcdef01456789abcdef0123", cipher: "Triple DES", input: "Hello" }, "bdcf591f009ec89b"],
    ],
  }),
  tool({
    id: "derive-evpkey", name: "Derive EVP Key", group: "crypto", summary: "OpenSSL's EVP_BytesToKey: derive a key from a passphrase and salt.",
    in: [{ name: "passphrase", kind: "secret" }, { name: "size", label: "Key size (bits)", kind: "number", value: 128 }, { name: "iterations", kind: "number", value: 1 },
      { name: "hash", kind: "choice", options: Object.keys(HASHES), value: "MD5" }, { name: "salt", label: "Salt (hex)" }],
    run: (i) => hex(evp(utf8(String(i.passphrase ?? "")), unhex(String(i.salt ?? "")), Math.ceil(Number(i.size ?? 128) / 8), Number(i.iterations ?? 1), (i.hash ?? "MD5") as HashName)),
    tests: [
      [{ passphrase: "password", size: 256 }, "5f4dcc3b5aa765d61d8327deb882cf992b95990a9151374abd8ff8c5a7a0fe08"],
      [{ passphrase: "password", size: 128, iterations: 3, hash: "SHA256", salt: "0102030405060708" }, "aff532e82bbd59a24bb16c7a7372c626"],
    ],
  }),
  tool({
    id: "derive-hkdfkey", name: "Derive HKDF Key", group: "crypto", summary: "HKDF (RFC 5869): extract-and-expand key material into a key of any length.",
    in: [...binIn("input", "Hex", "Input key material"), { name: "salt", label: "Salt (hex)" }, { name: "info", label: "Info (hex)" }, { name: "hash", kind: "choice", options: ["SHA256", "SHA384", "SHA512", "SHA1"], value: "SHA256" }, { name: "length", label: "Length (bytes)", kind: "number", value: 32 }],
    run: (i) => hex(hkdf(HASHES[(i.hash ?? "SHA256") as HashName], bin(i), String(i.salt ?? "").trim() ? unhex(i.salt) : undefined, unhex(String(i.info ?? "")), Number(i.length ?? 32))),
    tests: [
      [{ input: "0b".repeat(22), inputFormat: "Hex", salt: "000102030405060708090a0b0c", info: "f0f1f2f3f4f5f6f7f8f9", length: 42 }, "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"],
      [{ input: "0b".repeat(22), inputFormat: "Hex", length: 42 }, "8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8"],
    ],
  }),
  blockTool("desencrypt", "DES Encrypt", "DES", true, [
    [{ key: "133457799BBCDFF1", mode: "ECB", input: "0123456789ABCDEF", inputFormat: "Hex" }, "85e813540f0ab405fdf2e174492922f8"],
    [{ key: "0123456789abcdef", iv: "1122334455667788", input: "Hello, World!" }, "7653bf153a0811865b5f50c9ed7e22a7"],
    [{ key: "0123456789abcdef", iv: "0000000000000000", mode: "OFB", input: "Hello, World!" }, "9db1239b4f441d5a391385e46e"],
    [{ key: "0123456789abcdef", iv: "0000000000000000", mode: "CFB", input: "Hello, World!" }, "9db1239b4f441d5a656c50c3a3"],
  ]),
  blockTool("desdecrypt", "DES Decrypt", "DES", false, [
    [{ key: "0123456789abcdef", iv: "1122334455667788", input: "7653bf153a0811865b5f50c9ed7e22a7" }, "Hello, World!"],
    [{ key: "0123456789abcdef", iv: "0000000000000000", mode: "CFB", input: "9db1239b4f441d5a656c50c3a3" }, "Hello, World!"],
  ]),
  tool({
    id: "ecdsasignature-conversion", name: "ECDSA Signature Conversion", group: "crypto", summary: "Convert an ECDSA signature between ASN.1 DER, P1363 (r‖s), JWS and JSON {r, s}.",
    in: [{ name: "signature", kind: "long" }, { name: "from", kind: "choice", options: ["Auto", "ASN.1 HEX", "P1363 HEX", "JSON Web Signature", "Raw JSON"], value: "Auto" },
      { name: "to", kind: "choice", options: ["ASN.1 HEX", "P1363 HEX", "JSON Web Signature", "Raw JSON"], value: "P1363 HEX" }],
    run: (i) => ecdsaOut(...ecdsaRS(String(i.signature ?? ""), i.from ?? "Auto"), i.to ?? "P1363 HEX"),
    tests: [
      [{ signature: "3045022100c7360f2a6e2ee22ef32a731ca4642987825f3a39b178f0a6dcef390b1d04aa63022078c62a1c5b7f814b7c56274deccd9f662e2642c2afe8379ea889e8c18df65173" },
        "c7360f2a6e2ee22ef32a731ca4642987825f3a39b178f0a6dcef390b1d04aa6378c62a1c5b7f814b7c56274deccd9f662e2642c2afe8379ea889e8c18df65173"],
      [{ signature: "xzYPKm4u4i7zKnMcpGQph4JfOjmxePCm3O85Cx0EqmN4xiocW3-BS3xWJ03szZ9mLiZCwq_oN56oiejBjfZRcw", to: "ASN.1 HEX" },
        "3045022100c7360f2a6e2ee22ef32a731ca4642987825f3a39b178f0a6dcef390b1d04aa63022078c62a1c5b7f814b7c56274deccd9f662e2642c2afe8379ea889e8c18df65173"],
      [{ signature: "{\"r\":\"80\",\"s\":\"01\"}", to: "ASN.1 HEX" }, "300702020080020101"],
      [{ signature: "gAE", from: "JSON Web Signature", to: "Raw JSON" }, "{\"r\":\"80\",\"s\":\"01\"}"],
    ],
  }),
  tool({
    id: "encryption", name: "Encrypt / Decrypt Text", group: "crypto", summary: "Passphrase encryption compatible with OpenSSL/CryptoJS (\"Salted__\", MD5 key derivation): AES-256-CBC, Triple DES or RC4.",
    in: [{ name: "mode", kind: "choice", options: ["Encrypt", "Decrypt"], value: "Encrypt" }, { name: "algorithm", kind: "choice", options: ["AES", "TripleDES", "RC4"], value: "AES" }, { name: "secret", kind: "secret" }, { name: "text", kind: "long" }],
    run: (i) => {
      const alg = i.algorithm ?? "AES", pass = utf8(String(i.secret ?? "")), [kl, il] = alg === "AES" ? [32, 16] : alg === "TripleDES" ? [24, 8] : [32, 0];
      const crypt = (salt: Uint8Array, d: Uint8Array, e: boolean) => {
        const kv = evp(pass, salt, kl + il, 1, "MD5"), key = kv.slice(0, kl), iv = kv.slice(kl);
        if (alg === "RC4") return rc4(key, d);
        const b = alg === "AES" ? aesBlock(key) : tdes(key);
        return blockMode(b.enc, b.dec, il, "CBC", iv, d, e);
      };
      if (i.mode === "Decrypt") {
        const d = unb64(String(i.text ?? ""));
        if (str(d.slice(0, 8)) !== "Salted__") throw new Error("Not OpenSSL salted ciphertext (should start U2FsdGVkX1)");
        return str(crypt(d.slice(8, 16), d.slice(16), false));
      }
      const salt = random(8);
      return b64(concat(utf8("Salted__"), salt, crypt(salt, utf8(String(i.text ?? "")), true)));
    },
    tests: [
      [{ mode: "Decrypt", secret: "secret", text: "U2FsdGVkX18BAgMEBQYHCD/D6BgyIgRAnRZosFKUgkc=" }, "Hello, World!"],
      [{ mode: "Encrypt", algorithm: "TripleDES", secret: "pw", text: "round trip ✓" }, (o) => typeof o === "string" && o.startsWith("U2FsdGVkX1")],
    ],
  }),
  ...([true, false] as const).map((enc) => tool({
    id: enc ? "fernet-encrypt" : "fernet-decrypt", name: enc ? "Fernet Encrypt" : "Fernet Decrypt", group: "crypto",
    summary: enc ? "Make a Fernet token (AES-128-CBC + HMAC-SHA256, timestamped) from a message." : "Verify and decrypt a Fernet token.",
    in: enc ? [{ name: "key", label: "Key (url-safe base64)", kind: "secret" }, { name: "input", kind: "long" }, { name: "time", label: "Timestamp (Unix s, blank = now)", kind: "number" }, { name: "iv", label: "IV (hex, blank = random)" }]
      : [{ name: "key", label: "Key (url-safe base64)", kind: "secret" }, { name: "input", kind: "long", label: "Token" }, { name: "ttl", label: "Max age in seconds (0 = any)", kind: "number", value: 0 }],
    run: (i) => (enc ? fernetEnc(String(i.key ?? ""), String(i.input ?? ""), i.time === undefined || i.time === "" ? undefined : Number(i.time), i.iv) : fernetDec(String(i.key ?? ""), String(i.input ?? ""), Number(i.ttl ?? 0))),
    tests: enc ? [
      [{ key: "cw_0x689RpI-jtRR7oE8h_eQsKImvJapLeSbXpwF4e4=", input: "hello", time: 499162800, iv: "000102030405060708090a0b0c0d0e0f" }, "gAAAAAAdwJ6wAAECAwQFBgcICQoLDA0ODy021cpGVWKZ_eEwCGM4BLLF_5CV9dOPmrhuVUPgJobwOz7JcbmrR64jVmpU4IwqDA=="],
      [{ key: "cw_0x689RpI-jtRR7oE8h_eQsKImvJapLeSbXpwF4e4=", input: "" }, (o) => fernetDec("cw_0x689RpI-jtRR7oE8h_eQsKImvJapLeSbXpwF4e4=", String(o)) === ""],
    ] : [
      [{ key: "cw_0x689RpI-jtRR7oE8h_eQsKImvJapLeSbXpwF4e4=", input: "gAAAAAAdwJ6wAAECAwQFBgcICQoLDA0ODy021cpGVWKZ_eEwCGM4BLLF_5CV9dOPmrhuVUPgJobwOz7JcbmrR64jVmpU4IwqDA==" }, "hello"],
      [{ key: "cw_0x689RpI-jtRR7oE8h_eQsKImvJapLeSbXpwF4e4=", input: "gAAAAAAdwJ6wAAECAwQFBgcICQoLDA0ODy021cpGVWKZ_eEwCGM4BLLF_5CV9dOPmrhuVUPgJobwOz7JcbmrR64jVmpU4IwqDA==" }, () => fails(() => fernetDec("cw_0x689RpI-jtRR7oE8h_eQsKImvJapLeSbXpwF4e4=", "gAAAAAAdwJ6wAAECAwQFBgcICQoLDA0ODy021cpGVWKZ_eEwCGM4BLLF_5CV9dOPmrhuVUPgJobwOz7JcbmrR64jVmpU4IwqDA==", 60))],
    ],
  })),
  tool({
    id: "flask-session-decode", name: "Flask Session Decode", group: "network", summary: "Read the JSON inside a Flask session cookie (no secret needed).",
    in: [{ name: "cookie", kind: "long" }], run: (i) => { const p = flaskParse(String(i.cookie ?? "")); return { payload: p.payload, timestamp: p.timestamp, issued: new Date(p.timestamp * 1000).toISOString() }; },
    tests: [
      [{ cookie: "eyJsb2dnZWRfaW4iOmZhbHNlfQ.XDuWxQ.E2Pyb6x3w-NODuflHoGnZOEpbH8" }, { payload: { logged_in: false }, timestamp: 1547409093, issued: "2019-01-13T19:51:33.000Z" }],
      [{ cookie: ".eJyrVkpUslLySM3JyVfSUUpSsjKsBQA1oQVN.Zy-sAA.sig" }, (o) => JSON.stringify((o as { payload: unknown }).payload) === "{\"a\":\"Hello\",\"b\":1}"],
    ],
  }),
  tool({
    id: "flask-session-sign", name: "Flask Session Sign", group: "network", summary: "Sign a JSON payload as a Flask session cookie with a secret key.",
    in: [{ name: "payload", kind: "long", value: "{}" }, { name: "secret", kind: "secret" }, { name: "salt", value: "cookie-session" }, { name: "time", label: "Timestamp (Unix s, blank = now)", kind: "number" }],
    run: (i) => {
      const v = `${b64url(utf8(JSON.stringify(JSON.parse(String(i.payload ?? "{}")))))}.${tsB64(i.time === undefined || i.time === "" ? Date.now() / 1000 : Number(i.time))}`;
      return `${v}.${flaskSig(String(i.secret ?? ""), v, i.salt ?? "cookie-session")}`;
    },
    tests: [
      [{ payload: "{\"logged_in\": true}", secret: "CHANGEME", time: 1547409146 }, "eyJsb2dnZWRfaW4iOnRydWV9.XDuW-g.cPCkFmmeB7qNIcN-ReiN72r0hvU"],
      [{ payload: "{\"logged_in\":false}", secret: "CHANGEME", time: 1547409093 }, "eyJsb2dnZWRfaW4iOmZhbHNlfQ.XDuWxQ.E2Pyb6x3w-NODuflHoGnZOEpbH8"],
    ],
  }),
  tool({
    id: "flask-session-verify", name: "Flask Session Verify", group: "network", summary: "Check a Flask session cookie's signature against a secret key.",
    in: [{ name: "cookie", kind: "long" }, { name: "secret", kind: "secret" }, { name: "salt", value: "cookie-session" }],
    run: (i) => { const p = flaskParse(String(i.cookie ?? "")), ok = flaskSig(String(i.secret ?? ""), p.signed, i.salt ?? "cookie-session") === p.signature; return { valid: ok, payload: p.payload, timestamp: p.timestamp }; },
    tests: [
      [{ cookie: "eyJsb2dnZWRfaW4iOmZhbHNlfQ.XDuWxQ.E2Pyb6x3w-NODuflHoGnZOEpbH8", secret: "CHANGEME" }, { valid: true, payload: { logged_in: false }, timestamp: 1547409093 }],
      [{ cookie: "eyJsb2dnZWRfaW4iOmZhbHNlfQ.XDuWxQ.E2Pyb6x3w-NODuflHoGnZOEpbH8", secret: "changeme" }, { valid: false, payload: { logged_in: false }, timestamp: 1547409093 }],
    ],
  }),
  tool({
    id: "analyse-hash", name: "Analyse Hash", group: "crypto", summary: "Guess which algorithms could have produced a hash, from its length.",
    in: [{ name: "hash" }], run: (i) => analyseHash(String(i.hash ?? "")),
    tests: [
      [{ hash: "5f4dcc3b5aa765d61d8327deb882cf99" }, "Hash length: 32\nByte length: 16\nBit length:  128\n\nBased on the length, this hash could have been generated by one of the following hashing functions:\nMD5\nMD4\nMD2\nHAVAL-128\nRIPEMD-128\nSnefru\nTiger-128\nNTLM"],
      [{ hash: "abcdef" }, "Hash length: 6\nByte length: 3\nBit length:  24\n\nNo known hashing function produces a digest of this length."],
    ],
  }),
] as Tool[]).map(withDefaults);
