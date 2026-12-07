// PDF standard security handler: RC4 40–128 (R2–R4), AES-128 (AESV2), AES-256 (R5/R6). Opens with the user or owner
// password; writes AES-256 (R6). RC4 is written here; AES, MD5 and SHA-2 come from @noble.
import { cbc, ecb } from "@noble/ciphers/aes.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { md5 } from "@noble/hashes/legacy.js";
import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { concat, D, N, nm, num, PStr, type Dict, type Obj } from "./pdf-core";

type Method = "None" | "RC4" | "AESV2" | "AESV3";
export type Security = { v: number; r: number; bits: number; p: number; key: Uint8Array; stm: Method; str: Method; encMeta: boolean; owner: boolean };

const PAD = Uint8Array.of(0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a);

export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = new Uint8Array(256).map((_, i) => i), out = new Uint8Array(data.length);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  for (let k = 0, i = 0, j = 0; k < data.length; k++) { i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]]; out[k] = data[k] ^ s[(s[i] + s[j]) & 255]; }
  return out;
}
const le32 = (v: number) => Uint8Array.of(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
const eq = (a: Uint8Array, b: Uint8Array, n: number) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };
const padPw = (pw: string) => { const b = Uint8Array.from([...pw].slice(0, 32), (c) => c.charCodeAt(0) & 255); return concat([b, PAD.subarray(0, 32 - b.length)]); };
const utf8pw = (pw: string) => new TextEncoder().encode(pw).subarray(0, 127);
const bytesOf = (o: Obj | undefined) => (o instanceof PStr ? o.b : new Uint8Array(0));

/** Algorithm 2.A/2.B: the R5 (SHA-256) and R6 (iterated SHA-2 + AES) password hash. */
function hash6(pw: Uint8Array, salt: Uint8Array, u: Uint8Array, r: number): Uint8Array {
  let k = sha256(concat([pw, salt, u]));
  if (r < 6) return k;
  let e = new Uint8Array(1);
  for (let i = 0; i < 64 || e[e.length - 1] > i - 32; i++) {
    const one = concat([pw, k, u]), k1 = new Uint8Array(one.length * 64);
    for (let j = 0; j < 64; j++) k1.set(one, j * one.length);
    e = cbc(k.subarray(0, 16), k.subarray(16, 32), { disablePadding: true }).encrypt(k1);
    let sum = 0;
    for (let j = 0; j < 16; j++) sum += e[j];
    k = sum % 3 === 0 ? sha256(e) : sum % 3 === 1 ? sha384(e) : sha512(e);
  }
  return k.subarray(0, 32);
}
const aes256raw = (key: Uint8Array, data: Uint8Array, enc: boolean) => { const c = cbc(key, new Uint8Array(16), { disablePadding: true }); return enc ? c.encrypt(data) : c.decrypt(data); };

/** Authenticate against an /Encrypt dictionary. Throws when the password is wrong or the handler isn't supported. */
export function openSecurity(enc: Dict, id0: Uint8Array, password: string): Security {
  const filter = nm(enc.get("Filter"));
  if (filter !== "Standard") throw new Error(`Unsupported security handler ${filter ?? "?"} (certificate/public-key encryption can't be opened)`);
  const v = num(enc.get("V")), r = num(enc.get("R")), p = num(enc.get("P")) | 0, O = bytesOf(enc.get("O")), U = bytesOf(enc.get("U"));
  const encMeta = enc.get("EncryptMetadata") !== false;
  const cf = enc.get("CF") instanceof Map ? (enc.get("CF") as Dict) : new Map<string, Obj>();
  const method = (name: string | undefined): Method => {
    if (v < 4) return "RC4";
    if (!name || name === "Identity") return "None";
    const c = cf.get(name), m = c instanceof Map ? nm(c.get("CFM")) : undefined;
    return m === "AESV2" ? "AESV2" : m === "AESV3" ? "AESV3" : m === "V2" ? "RC4" : "None";
  };
  const stm = method(nm(enc.get("StmF"))), str = method(nm(enc.get("StrF")));
  let bits = v === 1 ? 40 : num(enc.get("Length"), 40);
  if (v >= 4) { const c = cf.get(nm(enc.get("StmF")) ?? ""); if (c instanceof Map && typeof c.get("Length") === "number") { const l = num(c.get("Length")); bits = l <= 32 ? l * 8 : l; } }
  const base = { v, r, p, stm, str, encMeta };

  if (r >= 5) {
    const pw = utf8pw(password), U48 = U.subarray(0, 48);
    if (eq(hash6(pw, O.subarray(32, 40), U48, r), O, 32))
      return { ...base, bits: 256, owner: true, key: aes256raw(hash6(pw, O.subarray(40, 48), U48, r), bytesOf(enc.get("OE")).subarray(0, 32), false) };
    if (eq(hash6(pw, U.subarray(32, 40), new Uint8Array(0), r), U, 32))
      return { ...base, bits: 256, owner: false, key: aes256raw(hash6(pw, U.subarray(40, 48), new Uint8Array(0), r), bytesOf(enc.get("UE")).subarray(0, 32), false) };
    throw new Error(password ? "Wrong password" : "This PDF needs a password");
  }
  const n = r === 2 ? 5 : bits >> 3;
  const fileKey = (pw32: Uint8Array) => {
    let h = md5(concat([pw32, O.subarray(0, 32), le32(p), id0, r >= 4 && !encMeta ? Uint8Array.of(255, 255, 255, 255) : new Uint8Array(0)]));
    if (r >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n));
    return h.subarray(0, n);
  };
  const userOk = (key: Uint8Array) => {
    if (r === 2) return eq(rc4(key, PAD), U, 32);
    let x = rc4(key, md5(concat([PAD, id0])));
    for (let i = 1; i <= 19; i++) x = rc4(key.map((b) => b ^ i), x);
    return eq(x, U, 16);
  };
  // owner password → recover the user password from /O
  let ok = md5(padPw(password));
  if (r >= 3) for (let i = 0; i < 50; i++) ok = md5(ok);
  const okey = ok.subarray(0, n);
  let upw = O.subarray(0, 32);
  if (r === 2) upw = rc4(okey, upw);
  else for (let i = 19; i >= 0; i--) upw = rc4(okey.map((b) => b ^ i), upw);
  const ownerKey = fileKey(upw);
  if (userOk(ownerKey)) return { ...base, bits, owner: true, key: ownerKey };
  const userKey = fileKey(padPw(password));
  if (userOk(userKey)) return { ...base, bits, owner: false, key: userKey };
  throw new Error(password ? "Wrong password" : "This PDF needs a password");
}

/** Encrypt or decrypt one string/stream of object n (generation g). */
export function cryptBytes(sec: Security, n: number, g: number, data: Uint8Array, enc: boolean, kind: "str" | "stm"): Uint8Array {
  const m = sec[kind];
  if (m === "None") return data;
  let key = sec.key;
  if (m !== "AESV3") {
    key = md5(concat([sec.key, Uint8Array.of(n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255), m === "AESV2" ? Uint8Array.of(0x73, 0x41, 0x6c, 0x54) : new Uint8Array(0)]));
    key = key.subarray(0, Math.min(sec.key.length + 5, 16));
  }
  if (m === "RC4") return rc4(key, data);
  if (enc) { const iv = randomBytes(16); return concat([iv, cbc(key, iv).encrypt(data)]); }
  if (data.length < 32) return new Uint8Array(0);
  const body = data.subarray(16, 16 + ((data.length - 16) & ~15));
  try { return cbc(key, data.subarray(0, 16)).decrypt(body); } catch { return cbc(key, data.subarray(0, 16), { disablePadding: true }).decrypt(body); }
}

/** Permission flags (P bits) by name. */
export const PERMS: Record<string, number> = { print: 1 << 2, modify: 1 << 3, copy: 1 << 4, annotate: 1 << 5, forms: 1 << 8, accessibility: 1 << 9, assemble: 1 << 10, "print-high": 1 << 11 };
export const permList = (p: number) => Object.entries(PERMS).map(([k, bit]) => [k, (p & bit) !== 0] as const);

export type Algo = "aes-256" | "aes-128" | "rc4-128";
/** New security (AES-256 R6 by default; AES-128 R4 or RC4-128 R3 for old readers): the /Encrypt dictionary and the handler to write with. */
export function newSecurity(userPw: string, ownerPw: string, allowed: string[] = Object.keys(PERMS), algo: Algo = "aes-256", id0 = randomBytes(16)): { dict: Dict; sec: Security; id: Uint8Array } {
  let p = 0xfffff0c0;
  for (const a of allowed) p |= PERMS[a] ?? 0;
  p |= 0;
  if (algo !== "aes-256") {
    const r = algo === "aes-128" ? 4 : 3, m: Method = algo === "aes-128" ? "AESV2" : "RC4";
    let ok = md5(padPw(ownerPw || userPw));
    for (let i = 0; i < 50; i++) ok = md5(ok);
    let O = rc4(ok, padPw(userPw));
    for (let i = 1; i <= 19; i++) O = rc4(ok.map((b) => b ^ i), O);
    let key = md5(concat([padPw(userPw), O, le32(p), id0]));
    for (let i = 0; i < 50; i++) key = md5(key);
    let U = rc4(key, md5(concat([PAD, id0])));
    for (let i = 1; i <= 19; i++) U = rc4(key.map((b) => b ^ i), U);
    const dict = D({
      Filter: N("Standard"), V: r === 4 ? 4 : 2, R: r, Length: 128, P: p, O: new PStr(O, true), U: new PStr(concat([U, new Uint8Array(16)]), true),
      ...(r === 4 && { CF: D({ StdCF: D({ Type: N("CryptFilter"), AuthEvent: N("DocOpen"), CFM: N("AESV2"), Length: 16 }) }), StmF: N("StdCF"), StrF: N("StdCF") }),
    });
    return { dict, id: id0, sec: { v: r === 4 ? 4 : 2, r, bits: 128, p, key, stm: m, str: m, encMeta: true, owner: true } };
  }
  const key = randomBytes(32), up = utf8pw(userPw), op = utf8pw(ownerPw || userPw);
  const uvs = randomBytes(8), uks = randomBytes(8), U = concat([hash6(up, uvs, new Uint8Array(0), 6), uvs, uks]);
  const UE = aes256raw(hash6(up, uks, new Uint8Array(0), 6), key, true);
  const ovs = randomBytes(8), oks = randomBytes(8), O = concat([hash6(op, ovs, U, 6), ovs, oks]);
  const OE = aes256raw(hash6(op, oks, U, 6), key, true);
  const perms = ecb(key, { disablePadding: true }).encrypt(concat([le32(p), Uint8Array.of(255, 255, 255, 255, 0x54, 0x61, 0x64, 0x62), randomBytes(4)]));
  const dict = D({
    Filter: N("Standard"), V: 5, R: 6, Length: 256, P: p, EncryptMetadata: true,
    CF: D({ StdCF: D({ Type: N("CryptFilter"), AuthEvent: N("DocOpen"), CFM: N("AESV3"), Length: 32 }) }), StmF: N("StdCF"), StrF: N("StdCF"),
    O: new PStr(O, true), U: new PStr(U, true), OE: new PStr(OE, true), UE: new PStr(UE, true), Perms: new PStr(perms, true),
  });
  return { dict, id: id0, sec: { v: 5, r: 6, bits: 256, p, key, stm: "AESV3", str: "AESV3", encMeta: true, owner: true } };
}
