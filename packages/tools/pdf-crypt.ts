// PDF standard security handler on top of pdf-lib (which neither encrypts nor decrypts): RC4 40–128 (R2–R4), AES-128 (AESV2),
// AES-256 (R5/R6). Opens with the user or owner password; writes AES-256 (R6), AES-128 (R4) or RC4-128 (R3). AES, MD5 and SHA-2 come from @noble.
import { cbc, ecb } from "@noble/ciphers/aes.js";
import { concatBytes, randomBytes } from "@noble/ciphers/utils.js";
import { md5 } from "@noble/hashes/legacy.js";
import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFObjectStreamParser, PDFParser, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFContext, type PDFObject } from "pdf-lib";
import { rc4 } from "./chef-a-f-lib";

type Method = "None" | "RC4" | "AESV2" | "AESV3";
export type Security = { v: number; r: number; bits: number; p: number; key: Uint8Array; stm: Method; str: Method; encMeta: boolean; owner: boolean };
/** A PDF object as plain JS: names → strings, strings → bytes, dicts → objects (references followed). */
export type JS = number | string | boolean | Uint8Array | null | JS[] | { [k: string]: JS };
export function toJS(ctx: PDFContext, o: PDFObject | undefined, depth = 0): JS {
  const v = o instanceof PDFRef ? ctx.lookup(o) : o;
  if (v instanceof PDFNumber) return v.asNumber();
  if (v instanceof PDFName) return v.decodeText();
  if (v instanceof PDFString || v instanceof PDFHexString) return v.asBytes();
  if (v instanceof PDFArray) return depth > 16 ? [] : v.asArray().map((x) => toJS(ctx, x, depth + 1));
  if (v instanceof PDFDict) return depth > 16 ? {} : Object.fromEntries(v.entries().map(([k, x]) => [k.decodeText(), toJS(ctx, x, depth + 1)]));
  return v?.toString() === "true" ? true : v?.toString() === "false" ? false : null;
}

const PAD = Uint8Array.of(0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a);
const le32 = (v: number) => Uint8Array.of(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
const eq = (a: Uint8Array, b: Uint8Array, n: number) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };
const padPw = (pw: string) => { const b = Uint8Array.from([...pw].slice(0, 32), (c) => c.charCodeAt(0) & 255); return concatBytes(b, PAD.subarray(0, 32 - b.length)); };
const utf8pw = (pw: string) => new TextEncoder().encode(pw).subarray(0, 127);
const bytesOf = (o: JS | undefined) => (o instanceof Uint8Array ? o : new Uint8Array(0));
const rc4x = (key: Uint8Array, data: Uint8Array, from: number, to: number) => { for (let i = from; from <= to ? i <= to : i >= to; i += from <= to ? 1 : -1) data = rc4(i ? key.map((b) => b ^ i) : key, data); return data; };

/** Algorithm 2.A/2.B: the R5 (SHA-256) and R6 (iterated SHA-2 + AES) password hash. */
function hash6(pw: Uint8Array, salt: Uint8Array, u: Uint8Array, r: number): Uint8Array {
  let k = sha256(concatBytes(pw, salt, u));
  if (r < 6) return k;
  let e = new Uint8Array(1);
  for (let i = 0; i < 64 || e[e.length - 1] > i - 32; i++) {
    const one = concatBytes(pw, k, u), k1 = new Uint8Array(one.length * 64);
    for (let j = 0; j < 64; j++) k1.set(one, j * one.length);
    e = cbc(k.subarray(0, 16), k.subarray(16, 32), { disablePadding: true }).encrypt(k1);
    const sum = e.subarray(0, 16).reduce((a, x) => a + x, 0);
    k = sum % 3 === 0 ? sha256(e) : sum % 3 === 1 ? sha384(e) : sha512(e);
  }
  return k.subarray(0, 32);
}
const aes256raw = (key: Uint8Array, data: Uint8Array, enc: boolean) => { const c = cbc(key, new Uint8Array(16), { disablePadding: true }); return enc ? c.encrypt(data) : c.decrypt(data); };

/** Authenticate against an /Encrypt dictionary. Throws when the password is wrong or the handler isn't supported. */
export function openSecurity(enc: Record<string, JS>, id0: Uint8Array, password: string): Security {
  if (enc.Filter !== "Standard") throw new Error(`Unsupported security handler ${enc.Filter ?? "?"} (certificate/public-key encryption can't be opened)`);
  const v = Number(enc.V) || 0, r = Number(enc.R) || 0, p = Number(enc.P) | 0, O = bytesOf(enc.O), U = bytesOf(enc.U), encMeta = enc.EncryptMetadata !== false;
  const cf = (enc.CF ?? {}) as Record<string, Record<string, JS>>, filt = cf[String(enc.StmF)];
  const method = (name: JS | undefined): Method => (v < 4 ? "RC4" : ({ AESV2: "AESV2", AESV3: "AESV3", V2: "RC4" } as const)[String(cf[String(name)]?.CFM)] ?? "None");
  const l = Number(filt?.Length ?? enc.Length ?? 40), bits = v === 1 ? 40 : l <= 32 ? l * 8 : l, base = { v, r, p, stm: method(enc.StmF), str: method(enc.StrF), encMeta };
  if (r >= 5) {
    const pw = utf8pw(password), U48 = U.subarray(0, 48), none = new Uint8Array(0);
    if (eq(hash6(pw, O.subarray(32, 40), U48, r), O, 32)) return { ...base, bits: 256, owner: true, key: aes256raw(hash6(pw, O.subarray(40, 48), U48, r), bytesOf(enc.OE).subarray(0, 32), false) };
    if (eq(hash6(pw, U.subarray(32, 40), none, r), U, 32)) return { ...base, bits: 256, owner: false, key: aes256raw(hash6(pw, U.subarray(40, 48), none, r), bytesOf(enc.UE).subarray(0, 32), false) };
    throw new Error(password ? "Wrong password" : "This PDF needs a password");
  }
  const n = r === 2 ? 5 : bits >> 3;
  const fileKey = (pw32: Uint8Array) => { let h = md5(concatBytes(pw32, O.subarray(0, 32), le32(p), id0, r >= 4 && !encMeta ? Uint8Array.of(255, 255, 255, 255) : new Uint8Array(0))); if (r >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n)); return h.subarray(0, n); };
  const userOk = (key: Uint8Array) => (r === 2 ? eq(rc4(key, PAD), U, 32) : eq(rc4x(key, md5(concatBytes(PAD, id0)), 0, 19), U, 16));
  let ok = md5(padPw(password)); // owner password → recover the user password from /O
  if (r >= 3) for (let i = 0; i < 50; i++) ok = md5(ok);
  const okey = ok.subarray(0, n), ownerKey = fileKey(r === 2 ? rc4(okey, O.subarray(0, 32)) : rc4x(okey, O.subarray(0, 32), 19, 0));
  if (userOk(ownerKey)) return { ...base, bits, owner: true, key: ownerKey };
  const userKey = fileKey(padPw(password));
  if (userOk(userKey)) return { ...base, bits, owner: false, key: userKey };
  throw new Error(password ? "Wrong password" : "This PDF needs a password");
}

/** Encrypt or decrypt one string/stream of object n (generation g). */
export function cryptBytes(sec: Security, n: number, g: number, data: Uint8Array, enc: boolean, kind: "str" | "stm"): Uint8Array {
  const m = sec[kind];
  if (m === "None") return data;
  const key = m === "AESV3" ? sec.key : md5(concatBytes(sec.key, Uint8Array.of(n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255), m === "AESV2" ? Uint8Array.of(0x73, 0x41, 0x6c, 0x54) : new Uint8Array(0))).subarray(0, Math.min(sec.key.length + 5, 16));
  if (m === "RC4") return rc4(key, data);
  if (enc) { const iv = randomBytes(16); return concatBytes(iv, cbc(key, iv).encrypt(data)); }
  if (data.length < 32) return new Uint8Array(0);
  const body = data.subarray(16, 16 + ((data.length - 16) & ~15));
  try { return cbc(key, data.subarray(0, 16)).decrypt(body); } catch { return cbc(key, data.subarray(0, 16), { disablePadding: true }).decrypt(body); }
}

/** Permission flags (P bits) by name. */
export const PERMS: Record<string, number> = { print: 1 << 2, modify: 1 << 3, copy: 1 << 4, annotate: 1 << 5, forms: 1 << 8, accessibility: 1 << 9, assemble: 1 << 10, "print-high": 1 << 11 };
export const permList = (p: number) => Object.entries(PERMS).map(([k, bit]) => [k, (p & bit) !== 0] as const);
export type Algo = "aes-256" | "aes-128" | "rc4-128";
const hx = (b: Uint8Array) => PDFHexString.of(Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""));
type NewSec = { dict: Record<string, unknown>; sec: Security; id: Uint8Array };
/** New security (AES-256 R6 by default; AES-128 R4 or RC4-128 R3 for old readers): the /Encrypt dictionary (for context.obj) and the handler. */
export function newSecurity(userPw: string, ownerPw: string, allowed: string[] = Object.keys(PERMS), algo: Algo = "aes-256", id = randomBytes(16)): NewSec {
  const p = allowed.reduce((a, k) => a | (PERMS[k] ?? 0), 0xfffff0c0) | 0;
  if (algo !== "aes-256") {
    const r = algo === "aes-128" ? 4 : 3, m: Method = algo === "aes-128" ? "AESV2" : "RC4";
    let ok = md5(padPw(ownerPw || userPw));
    for (let i = 0; i < 50; i++) ok = md5(ok);
    const O = rc4x(ok, padPw(userPw), 0, 19);
    let key = md5(concatBytes(padPw(userPw), O, le32(p), id));
    for (let i = 0; i < 50; i++) key = md5(key);
    const U = concatBytes(rc4x(key, md5(concatBytes(PAD, id)), 0, 19), new Uint8Array(16));
    const dict = { Filter: "Standard", V: r === 4 ? 4 : 2, R: r, Length: 128, P: p, O: hx(O), U: hx(U), ...(r === 4 && { CF: { StdCF: { Type: "CryptFilter", AuthEvent: "DocOpen", CFM: "AESV2", Length: 16 } }, StmF: "StdCF", StrF: "StdCF" }) };
    return { dict, id, sec: { v: r === 4 ? 4 : 2, r, bits: 128, p, key, stm: m, str: m, encMeta: true, owner: true } };
  }
  const key = randomBytes(32), up = utf8pw(userPw), op = utf8pw(ownerPw || userPw), none = new Uint8Array(0);
  const uvs = randomBytes(8), uks = randomBytes(8), U = concatBytes(hash6(up, uvs, none, 6), uvs, uks), ovs = randomBytes(8), oks = randomBytes(8), O = concatBytes(hash6(op, ovs, U, 6), ovs, oks);
  const perms = ecb(key, { disablePadding: true }).encrypt(concatBytes(le32(p), Uint8Array.of(255, 255, 255, 255, 0x54, 0x61, 0x64, 0x62), randomBytes(4)));
  const dict = { Filter: "Standard", V: 5, R: 6, Length: 256, P: p, EncryptMetadata: true, CF: { StdCF: { Type: "CryptFilter", AuthEvent: "DocOpen", CFM: "AESV3", Length: 32 } }, StmF: "StdCF", StrF: "StdCF", O: hx(O), U: hx(U), OE: hx(aes256raw(hash6(op, oks, U, 6), key, true)), UE: hx(aes256raw(hash6(up, uks, none, 6), key, true)), Perms: hx(perms) };
  return { dict, id, sec: { v: 5, r: 6, bits: 256, p, key, stm: "AESV3", str: "AESV3", encMeta: true, owner: true } };
}

/** Run every string and stream of the top-level objects through the cipher (in place). */
function cryptAll(ctx: PDFContext, sec: Security, enc: boolean, only?: Set<string>, skip?: PDFRef) {
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if ((only && !only.has(ref.toString())) || ref === skip) continue;
    const n = ref.objectNumber, g = ref.generationNumber;
    const walk = (x: PDFObject): PDFObject => {
      if (x instanceof PDFString || x instanceof PDFHexString) return hx(cryptBytes(sec, n, g, x.asBytes(), enc, "str"));
      if (x instanceof PDFArray) x.asArray().forEach((y, i) => x.set(i, walk(y)));
      if (x instanceof PDFDict) for (const [k, y] of x.entries()) x.set(k, walk(y));
      return x;
    };
    if (!(o instanceof PDFStream)) { walk(o); continue; }
    const t = o.dict.get(PDFName.of("Type")), raw = o.getContents();
    walk(o.dict);
    if (t === PDFName.of("XRef") || (t === PDFName.of("Metadata") && !sec.encMeta)) continue;
    ctx.assign(ref, PDFRawStream.of(o.dict, cryptBytes(sec, n, g, raw, enc, "stm")));
  }
}

/** Save `doc` encrypted (no object streams: their strings would need object-level keys). */
export async function saveEncrypted(doc: PDFDocument, s: NewSec): Promise<Uint8Array> {
  await doc.flush();
  const ctx = doc.context;
  cryptAll(ctx, s.sec, true);
  ctx.trailerInfo.Encrypt = ctx.register(ctx.obj(s.dict as never));
  ctx.trailerInfo.ID = ctx.obj([hx(s.id), hx(s.id)]);
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

export type Opened = { doc: PDFDocument; sec?: Security; enc?: Record<string, JS> };
/** Load with pdf-lib, decrypting an encrypted file (object streams included) when the password fits. `auth = false` only reads /Encrypt. */
export async function loadPdf(bytes: Uint8Array, password = "", auth = true): Promise<Opened> {
  try { return { doc: await PDFDocument.load(bytes, { updateMetadata: false }) }; } catch (e) { if (!/is encrypted/.test((e as Error).message)) throw e; }
  const P = PDFParser.prototype as unknown as { parseIndirectObjectHeader(): PDFRef }, header = P.parseIndirectObjectHeader, forStream = PDFObjectStreamParser.forStream;
  const top = new Set<string>();
  let last: PDFRef | undefined, sec: Security | undefined;
  P.parseIndirectObjectHeader = function (this: unknown) { last = header.call(this); top.add(last.toString()); return last; };
  PDFObjectStreamParser.forStream = (s, t) => { const n = last?.objectNumber ?? 0, g = last?.generationNumber ?? 0; return forStream(sec ? PDFRawStream.of(s.dict, cryptBytes(sec, n, g, s.contents, false, "stm")) : PDFRawStream.of(s.dict.context.obj({ N: 0, First: 0 }), new Uint8Array(0)), t); };
  try {
    const ctx = await PDFParser.forBytesWithOptions(bytes).parseDocument(), enc = toJS(ctx, ctx.trailerInfo.Encrypt) as Record<string, JS>, id = toJS(ctx, ctx.trailerInfo.ID);
    if (!auth) return { doc: await PDFDocument.create(), enc };
    sec = openSecurity(enc, bytesOf(Array.isArray(id) ? id[0] : undefined), password);
    top.clear();
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }), c = doc.context, encRef = c.trailerInfo.Encrypt;
    cryptAll(c, sec, false, top, encRef instanceof PDFRef ? encRef : undefined);
    c.trailerInfo.Encrypt = undefined;
    return { doc, sec, enc };
  } finally { P.parseIndirectObjectHeader = header; PDFObjectStreamParser.forStream = forStream; }
}
