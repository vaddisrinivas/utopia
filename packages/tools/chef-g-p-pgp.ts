import { cfb, ecb, aeskw } from "@noble/ciphers/aes.js";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { sha1 } from "@noble/hashes/legacy.js";
import { sha224, sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { inflateSync, unzlibSync } from "fflate";
import { b64, hex, str, unb64, utf8, type Tool } from "./kit";
import { big, bigBytes, concat, mk, modinv, modpow, rand } from "./chef-g-p-lib";
import { derOid, seq, tlv } from "./chef-g-p-asn1";

// OpenPGP (RFC 4880 / RFC 6637 / LibrePGP): keys, encryption, signatures. Ed25519 + Curve25519 and RSA.

// ---------- Packets ----------
type Pkt = { tag: number; body: Uint8Array };
function readPackets(b: Uint8Array): Pkt[] {
  const out: Pkt[] = [];
  let o = 0;
  while (o < b.length) {
    const h = b[o++];
    if (!(h & 0x80)) throw new Error(`Bad packet header at offset ${o - 1}`);
    let tag: number, body: Uint8Array;
    if (h & 0x40) {
      tag = h & 63;
      const parts: Uint8Array[] = [];
      for (;;) {
        const l = b[o++];
        if (l < 192) { parts.push(b.subarray(o, (o += l))); break; }
        if (l < 224) { const n = ((l - 192) << 8) + b[o++] + 192; parts.push(b.subarray(o, (o += n))); break; }
        if (l === 255) { const n = ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; o += 4; parts.push(b.subarray(o, (o += n))); break; }
        const n = 1 << (l & 31); parts.push(b.subarray(o, (o += n))); // partial body length
      }
      body = concat(...parts);
    } else {
      tag = (h >> 2) & 15;
      const lt = h & 3;
      const n = lt === 0 ? b[o++] : lt === 1 ? (b[o++] << 8) | b[o++] : lt === 2 ? ((b[o++] << 24) | (b[o++] << 16) | (b[o++] << 8) | b[o++]) >>> 0 : b.length - o;
      body = b.subarray(o, (o += n));
    }
    if (o > b.length) throw new Error("Truncated OpenPGP packet");
    out.push({ tag, body });
  }
  return out;
}
const pkt = (tag: number, body: Uint8Array) => {
  const n = body.length, len = n < 192 ? [n] : n < 8384 ? [((n - 192) >> 8) + 192, (n - 192) & 255] : [255, n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return concat(Uint8Array.of(0xc0 | tag, ...len), body);
};
const u32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const rd32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const mpi = (b: Uint8Array) => { let i = 0; while (i < b.length && !b[i]) i++; const v = b.subarray(i), bits = v.length ? (v.length - 1) * 8 + (32 - Math.clz32(v[0])) : 0; return concat(Uint8Array.of(bits >> 8, bits & 255), v); };
const readMpi = (b: Uint8Array, o: number): [Uint8Array, number] => { const n = (((b[o] << 8) | b[o + 1]) + 7) >> 3; return [b.slice(o + 2, o + 2 + n), o + 2 + n]; };

// ---------- Armor ----------
const crc24 = (b: Uint8Array) => { let c = 0xb704ce; for (const x of b) { c ^= x << 16; for (let k = 0; k < 8; k++) c = (c << 1) & 0x1000000 ? (c << 1) ^ 0x1864cfb : c << 1; } return c & 0xffffff; };
export const armor = (type: string, data: Uint8Array) => { const c = crc24(data); return `-----BEGIN PGP ${type}-----\n\n${b64(data).match(/.{1,64}/g)!.join("\n")}\n=${b64(Uint8Array.of(c >> 16, (c >> 8) & 255, c & 255))}\n-----END PGP ${type}-----\n`; };
type Clear = { text: string; sig: Uint8Array };
function dearmor(s: string): { type: string; data: Uint8Array; clear?: Clear } {
  const t = s.replace(/\r/g, "");
  const cm = t.match(/-----BEGIN PGP SIGNED MESSAGE-----\n(?:[^\n]+\n)*\n([\s\S]*?)\n(-----BEGIN PGP SIGNATURE-----[\s\S]*?-----END PGP SIGNATURE-----)/);
  if (cm) return { type: "SIGNED MESSAGE", data: new Uint8Array(), clear: { text: cm[1].split("\n").map((l) => l.replace(/^- /, "")).join("\n"), sig: dearmor(cm[2]).data } };
  const m = t.match(/-----BEGIN PGP ([A-Z ,0-9/]+)-----\n([\s\S]*?)-----END PGP \1-----/);
  if (!m) {
    const raw = t.trim();
    if (/^[A-Za-z0-9+/=\s]+$/.test(raw) && raw.length > 16) return { type: "BINARY", data: unb64(raw) };
    throw new Error("No OpenPGP armor found");
  }
  const body = m[2].split("\n"), blank = body.indexOf("");
  const lines = (blank >= 0 && body.slice(0, blank).every((l) => /^[\w-]+: /.test(l)) ? body.slice(blank + 1) : body).filter((l) => l.trim());
  const sum = lines.length && lines[lines.length - 1].startsWith("=") ? lines.pop()!.slice(1) : undefined;
  const data = unb64(lines.join(""));
  if (sum) { const c = unb64(sum); if (((c[0] << 16) | (c[1] << 8) | c[2]) !== crc24(data)) throw new Error("Armor checksum mismatch: the text is damaged"); }
  return { type: m[1], data };
}

// ---------- Algorithms ----------
const HASH: Record<number, [string, (b: Uint8Array) => Uint8Array, string]> = { 2: ["SHA1", sha1, "1.3.14.3.2.26"], 8: ["SHA256", sha256, "2.16.840.1.101.3.4.2.1"], 9: ["SHA384", sha384, "2.16.840.1.101.3.4.2.2"], 10: ["SHA512", sha512, "2.16.840.1.101.3.4.2.3"], 11: ["SHA224", sha224, "2.16.840.1.101.3.4.2.4"] };
const hashFn = (id: number) => { const h = HASH[id]; if (!h) throw new Error(`Unsupported hash algorithm ${id}`); return h[1]; };
const KEYLEN: Record<number, number> = { 7: 16, 8: 24, 9: 32 };
const keyLen = (algo: number) => { const n = KEYLEN[algo]; if (!n) throw new Error(`Unsupported cipher ${algo} (only AES is supported)`); return n; };
const aesBlocks = (key: Uint8Array) => ({ enc: (b: Uint8Array) => ecb(key, { disablePadding: true }).encrypt(b), dec: (b: Uint8Array) => ecb(key, { disablePadding: true }).decrypt(b) });
const OID_ED = Uint8Array.of(0x2b, 0x06, 0x01, 0x04, 0x01, 0xda, 0x47, 0x0f, 0x01), OID_CV = Uint8Array.of(0x2b, 0x06, 0x01, 0x04, 0x01, 0x97, 0x55, 0x01, 0x05, 0x01);
const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------- Keys ----------
type Key = { body: Uint8Array; algo: number; created: number; fp: Uint8Array; id: string; pub: Uint8Array[]; oid?: Uint8Array; kdf?: Uint8Array; secret?: Uint8Array[]; locked?: { usage: number; rest: Uint8Array }; sub: boolean; flags?: number };
type KeyRing = { keys: Key[]; uids: string[] };
function parseKeyBody(full: Uint8Array, sub: boolean, isSecret: boolean): Key {
  if (full[0] !== 4) throw new Error(`Only version 4 keys are supported (got v${full[0]})`);
  const algo = full[5], created = rd32(full, 1);
  let o = 6, oid: Uint8Array | undefined, kdf: Uint8Array | undefined;
  const pub: Uint8Array[] = [];
  const take = () => { const [v, n] = readMpi(full, o); o = n; pub.push(v); };
  if (algo === 1 || algo === 2 || algo === 3) { take(); take(); }
  else if (algo === 18 || algo === 22 || algo === 19) { oid = full.slice(o + 1, o + 1 + full[o]); o += 1 + full[o]; take(); if (algo === 18) { kdf = full.slice(o + 1, o + 1 + full[o]); o += 1 + full[o]; } }
  else throw new Error(`Unsupported public key algorithm ${algo}`);
  const body = full.slice(0, o), fp = sha1(concat(Uint8Array.of(0x99, body.length >> 8, body.length & 255), body));
  const k: Key = { body, algo, created, fp, id: hex(fp.slice(12)), pub, oid, kdf, sub };
  if (isSecret) {
    const usage = full[o];
    if (usage === 0) k.secret = readSecretMpis(full.subarray(o + 1), algo);
    else k.locked = { usage, rest: full.slice(o + 1) };
  }
  return k;
}
const secretCount = (algo: number) => (algo === 1 || algo === 2 || algo === 3 ? 4 : 1);
const readSecretMpis = (b: Uint8Array, algo: number) => { const out: Uint8Array[] = []; let o = 0; for (let i = 0; i < secretCount(algo); i++) { const [v, n] = readMpi(b, o); out.push(v); o = n; } return out; };
function s2k(spec: Uint8Array, pass: Uint8Array, len: number): [Uint8Array, number] {
  const type = spec[0], h = hashFn(spec[1]);
  let o = 2, salt = new Uint8Array(), count = 0;
  if (type === 1 || type === 3) { salt = spec.slice(2, 10); o = 10; }
  if (type === 3) { const c = spec[10]; count = (16 + (c & 15)) << ((c >> 4) + 6); o = 11; }
  if (type !== 0 && type !== 1 && type !== 3) throw new Error(`Unsupported S2K type ${type}`);
  const sp = concat(salt, pass), out: Uint8Array[] = [];
  for (let pre = 0, got = 0; got < len; pre++) {
    const total = Math.max(count, sp.length), buf = new Uint8Array(pre + total);
    for (let i = 0; i < total; i += sp.length) buf.set(sp.subarray(0, Math.min(sp.length, total - i)), pre + i);
    const d = h(buf); out.push(d); got += d.length;
  }
  return [concat(...out).slice(0, len), o];
}
function unlock(k: Key, pass: string) {
  if (k.secret) return k;
  if (!k.locked) throw new Error("This is a public key; a private key is needed");
  const { usage, rest } = k.locked;
  if (usage !== 254 && usage !== 255) throw new Error(`Unsupported secret key protection ${usage}`);
  const cipher = rest[0], [kk, used] = s2k(rest.subarray(1), utf8(pass), keyLen(cipher));
  const iv = rest.subarray(1 + used, 1 + used + 16), plain = cfb(kk, iv).decrypt(rest.subarray(1 + used + 16));
  const mp = plain.subarray(0, plain.length - (usage === 254 ? 20 : 2));
  const ok = usage === 254 ? eq(sha1(mp), plain.subarray(plain.length - 20)) : (mp.reduce((s, x) => s + x, 0) & 0xffff) === ((plain[plain.length - 2] << 8) | plain[plain.length - 1]);
  if (!ok) throw new Error("Wrong passphrase for the private key");
  return { ...k, secret: readSecretMpis(mp, k.algo) };
}
function parseKeys(text: string): KeyRing {
  const { data } = dearmor(text), ring: KeyRing = { keys: [], uids: [] };
  let last: Key | undefined;
  for (const p of readPackets(data)) {
    if (p.tag === 6 || p.tag === 14 || p.tag === 5 || p.tag === 7) { last = parseKeyBody(p.body, p.tag === 14 || p.tag === 7, p.tag === 5 || p.tag === 7); ring.keys.push(last); }
    else if (p.tag === 13) ring.uids.push(str(p.body));
    else if (p.tag === 2 && last && p.body[0] === 4) { const f = subpackets(p.body).hashed.find((s) => s.type === 27); if (f && last.flags === undefined) last.flags = f.data[0]; }
  }
  if (!ring.keys.length) throw new Error("No OpenPGP key found");
  return ring;
}
const canEncrypt = (k: Key) => (k.algo === 18 || k.algo === 1 || k.algo === 2) && (k.flags === undefined ? k.sub || k.algo !== 18 : !!(k.flags & 0x0c));
const canSign = (k: Key) => (k.algo === 22 || k.algo === 1 || k.algo === 3 || k.algo === 19) && (k.flags === undefined ? !k.sub : !!(k.flags & 0x02));

// ---------- Signatures ----------
type Sub = { type: number; data: Uint8Array };
const readSubs = (b: Uint8Array) => { const out: Sub[] = []; let o = 0; while (o < b.length) { let l = b[o++]; if (l >= 192 && l < 255) l = ((l - 192) << 8) + b[o++] + 192; else if (l === 255) (l = rd32(b, o)), (o += 4); out.push({ type: b[o] & 127, data: b.slice(o + 1, o + l) }); o += l; } return out; };
function subpackets(sig: Uint8Array) { const hl = (sig[4] << 8) | sig[5], hashed = sig.subarray(6, 6 + hl), ul = (sig[6 + hl] << 8) | sig[7 + hl]; return { hashed: readSubs(hashed), unhashed: readSubs(sig.subarray(8 + hl, 8 + hl + ul)), hashedRaw: hashed, rest: sig.subarray(8 + hl + ul) }; }
const sub = (type: number, data: Uint8Array) => concat(Uint8Array.of(data.length + 1, type), data);
const digestInfo = (hashId: number, d: Uint8Array) => seq(seq(derOid(HASH[hashId][2]), Uint8Array.of(5, 0)), tlv(4, d));
/** Hash of data under a v4 signature's trailer. */
const sigDigest = (data: Uint8Array, sigHead: Uint8Array, hashId: number) => hashFn(hashId)(concat(data, sigHead, Uint8Array.of(4, 0xff), u32(sigHead.length)));
function makeSig(k: Key, type: number, data: Uint8Array, hashId = 8, extra: Uint8Array[] = [], when = Math.floor(Date.now() / 1000)) {
  if (!k.secret) throw new Error("The signing key is locked");
  const hashed = concat(sub(2, u32(when)), ...extra, sub(33, concat(Uint8Array.of(4), k.fp)));
  const head = concat(Uint8Array.of(4, type, k.algo, hashId, hashed.length >> 8, hashed.length & 255), hashed);
  const d = sigDigest(data, head, hashId);
  let sig: Uint8Array;
  if (k.algo === 22) { const s = ed25519.sign(d, bigBytes(big(k.secret[0]), 32)); sig = concat(mpi(s.slice(0, 32)), mpi(s.slice(32))); }
  else if (k.algo === 1 || k.algo === 3) {
    const [n] = k.pub, [dd] = k.secret, di = digestInfo(hashId, d), em = concat(Uint8Array.of(0, 1), new Uint8Array(n.length - di.length - 3).fill(0xff), Uint8Array.of(0), di);
    sig = mpi(bigBytes(modpow(big(em), big(dd), big(n)), n.length));
  } else throw new Error("Unsupported signing algorithm");
  const unhashed = sub(16, k.fp.slice(12));
  return pkt(2, concat(head, Uint8Array.of(unhashed.length >> 8, unhashed.length & 255), unhashed, d.slice(0, 2), sig));
}
function checkSig(sig: Uint8Array, data: Uint8Array, keys: Key[]): { ok: boolean; keyId: string; created?: number; hash: string } {
  if (sig[0] !== 4) throw new Error(`Only version 4 signatures are supported (got v${sig[0]})`);
  const algo = sig[2], hashId = sig[3], sp = subpackets(sig), head = sig.subarray(0, 6 + sp.hashedRaw.length);
  const issuer = [...sp.hashed, ...sp.unhashed].find((s) => s.type === 16)?.data ?? [...sp.hashed, ...sp.unhashed].find((s) => s.type === 33)?.data.slice(-8);
  const id = issuer ? hex(issuer) : "", created = sp.hashed.find((s) => s.type === 2)?.data, hash = HASH[hashId]?.[0] ?? String(hashId);
  const k = keys.find((x) => x.id === id && x.algo === algo);
  if (!k) return { ok: false, keyId: id, hash };
  const d = sigDigest(data, head, hashId), r = sp.rest.subarray(2);
  let ok = false;
  if (algo === 22) { const [a, o] = readMpi(r, 0), [b] = readMpi(r, o); ok = ed25519.verify(concat(bigBytes(big(a), 32), bigBytes(big(b), 32)), d, k.pub[0].subarray(1)); }
  else if (algo === 1 || algo === 3) { const [s] = readMpi(r, 0), [n, e] = k.pub, em = bigBytes(modpow(big(s), big(e), big(n)), n.length), di = digestInfo(hashId, d); ok = eq(em.subarray(em.length - di.length), di) && em[1] === 1 && em[em.length - di.length - 1] === 0; }
  return { ok, keyId: id, created: created ? rd32(created, 0) : undefined, hash };
}
const canonText = (s: string) => utf8(s.split(/\r?\n/).map((l) => l.replace(/[ \t]+$/, "")).join("\r\n"));

// ---------- Session keys ----------
const checksum16 = (b: Uint8Array) => { const s = b.reduce((a, x) => a + x, 0) & 0xffff; return Uint8Array.of(s >> 8, s & 255); };
const kdfParam = (k: Key) => concat(Uint8Array.of(k.oid!.length), k.oid!, Uint8Array.of(18), Uint8Array.of(k.kdf!.length), k.kdf!, utf8("Anonymous Sender    "), k.fp);
const kek = (k: Key, shared: Uint8Array) => hashFn(k.kdf![1])(concat(Uint8Array.of(0, 0, 0, 1), shared, kdfParam(k))).slice(0, keyLen(k.kdf![2]));
function pkesk(k: Key, symAlgo: number, sk: Uint8Array) {
  const m = concat(Uint8Array.of(symAlgo), sk, checksum16(sk));
  let enc: Uint8Array;
  if (k.algo === 18) {
    if (!eq(k.oid!, OID_CV)) throw new Error("Only Curve25519 ECDH keys are supported");
    const eph = rand(32), V = concat(Uint8Array.of(0x40), x25519.getPublicKey(eph)), shared = x25519.getSharedSecret(eph, k.pub[0].subarray(1));
    const padN = 8 - (m.length % 8), padded = concat(m, new Uint8Array(padN).fill(padN));
    const w = aeskw(kek(k, shared)).encrypt(padded);
    enc = concat(mpi(V), Uint8Array.of(w.length), w);
  } else {
    const n = k.pub[0], ps = new Uint8Array(n.length - m.length - 3).map(() => 0);
    for (let i = 0; i < ps.length; i++) while (!ps[i]) ps[i] = rand(1)[0];
    enc = mpi(bigBytes(modpow(big(concat(Uint8Array.of(0, 2), ps, Uint8Array.of(0), m)), big(k.pub[1]), big(n)), n.length));
  }
  return pkt(1, concat(Uint8Array.of(3), unhexId(k.id), Uint8Array.of(k.algo), enc));
}
const unhexId = (id: string) => Uint8Array.from(id.match(/../g)!, (h) => parseInt(h, 16));
function openPkesk(body: Uint8Array, k: Key): [number, Uint8Array] {
  const algo = body[9], data = body.subarray(10);
  let m: Uint8Array;
  if (algo === 18) {
    const [V, o] = readMpi(data, 0), w = data.subarray(o + 1, o + 1 + data[o]);
    const secret = bigBytes(big(k.secret![0]), 32).reverse(), shared = x25519.getSharedSecret(secret, V.subarray(1));
    const p = aeskw(kek(k, shared)).decrypt(w);
    m = p.subarray(0, p.length - p[p.length - 1]);
  } else if (algo === 1 || algo === 2) {
    const [c] = readMpi(data, 0), n = k.pub[0], d = k.secret![0];
    const em = bigBytes(modpow(big(c), big(d), big(n)), n.length);
    if (em[0] !== 0 || em[1] !== 2) throw new Error("Session key decryption failed");
    m = em.subarray(em.indexOf(0, 2) + 1);
  } else throw new Error(`Unsupported public key algorithm ${algo}`);
  const sk = m.subarray(1, m.length - 2);
  if (!eq(checksum16(sk), m.subarray(m.length - 2))) throw new Error("Session key checksum mismatch (wrong key?)");
  return [m[0], sk.slice()];
}

// ---------- OCB (RFC 7253), used by GnuPG's AEAD packets ----------
const dbl = (b: Uint8Array) => { const o = new Uint8Array(16); for (let i = 0; i < 16; i++) o[i] = ((b[i] << 1) | (i < 15 ? b[i + 1] >> 7 : 0)) & 255; if (b[0] & 0x80) o[15] ^= 0x87; return o; };
const xor = (a: Uint8Array, b: Uint8Array) => a.map((x, i) => x ^ b[i]);
const ntz = (n: number) => 31 - Math.clz32(n & -n);
export function ocb(key: Uint8Array, nonce: Uint8Array, ad: Uint8Array, data: Uint8Array, decrypt: boolean) {
  const A = aesBlocks(key), Ls = A.enc(new Uint8Array(16)), Ld = dbl(Ls), L = [dbl(Ld)];
  const Li = (i: number) => { while (L.length <= i) L.push(dbl(L[L.length - 1])); return L[i]; };
  const hashAd = () => {
    let sum = new Uint8Array(16), off = new Uint8Array(16); const full = ad.length >> 4;
    for (let i = 1; i <= full; i++) { off = xor(off, Li(ntz(i))); sum = xor(sum, A.enc(xor(ad.subarray((i - 1) * 16, i * 16), off))); }
    if (ad.length % 16) { off = xor(off, Ls); const p = new Uint8Array(16); p.set(ad.subarray(full * 16)); p[ad.length % 16] = 0x80; sum = xor(sum, A.enc(xor(p, off))); }
    return sum;
  };
  const n = new Uint8Array(16); n.set(nonce, 16 - nonce.length); n[15 - nonce.length] |= 1;
  const bottom = n[15] & 63; n[15] &= 0xc0;
  const ktop = A.enc(n), stretch = concat(ktop, xor(ktop.subarray(0, 8), ktop.subarray(1, 9)));
  let off = new Uint8Array(16);
  for (let i = 0; i < 128; i++) { const bit = bottom + i; if ((stretch[bit >> 3] >> (7 - (bit & 7))) & 1) off[i >> 3] |= 0x80 >> (i & 7); }
  const tagLen = 16, body = decrypt ? data.subarray(0, data.length - tagLen) : data, full = body.length >> 4, out = new Uint8Array(body.length);
  let check = new Uint8Array(16);
  const offs: Uint8Array[] = [];
  for (let i = 1; i <= full; i++) { off = xor(off, Li(ntz(i))); offs.push(off); }
  if (full) {
    const x = new Uint8Array(full * 16);
    offs.forEach((o, i) => x.set(xor(body.subarray(i * 16, i * 16 + 16), o), i * 16));
    const y = decrypt ? A.dec(x) : A.enc(x);
    offs.forEach((o, i) => { const r = xor(y.subarray(i * 16, i * 16 + 16), o); out.set(r, i * 16); check = xor(check, decrypt ? r : body.subarray(i * 16, i * 16 + 16)); });
  }
  if (body.length % 16) {
    off = xor(off, Ls); const pad = A.enc(off), rest = body.subarray(full * 16), r = rest.map((x, i) => x ^ pad[i]);
    out.set(r, full * 16);
    const p = new Uint8Array(16); p.set(decrypt ? r : rest); p[rest.length] = 0x80; check = xor(check, p);
  }
  const tag = xor(A.enc(xor(xor(check, off), Ld)), hashAd());
  if (decrypt) { if (!eq(tag, data.subarray(data.length - tagLen))) throw new Error("Authentication failed: wrong key or tampered message"); return out; }
  return concat(out, tag);
}
function openAead(body: Uint8Array, algo: number, sk: Uint8Array) {
  const [ver, cipher, aead, c] = body;
  if (ver !== 1 || aead !== 2) throw new Error(`Unsupported AEAD packet (version ${ver}, mode ${aead}); only OCB is supported`);
  if (cipher !== algo && algo) keyLen(cipher);
  const iv = body.subarray(4, 19), data = body.subarray(19), chunk = 1 << (c + 6), out: Uint8Array[] = [];
  const nonce = (i: number) => { const n = iv.slice(); for (let k = 0; k < 8; k++) n[7 + k] ^= Number((BigInt(i) >> BigInt(8 * (7 - k))) & 255n); return n; };
  const head = Uint8Array.of(0xd4, ver, cipher, aead, c), i64 = (n: number) => bigBytes(BigInt(n), 8);
  let o = 0, i = 0, total = 0;
  while (data.length - o > 16) {
    const len = Math.min(chunk + 16, data.length - o - 16);
    const p = ocb(sk, nonce(i), concat(head, i64(i)), data.subarray(o, o + len), true);
    out.push(p); total += p.length; o += len; i++;
  }
  ocb(sk, nonce(i), concat(head, i64(i), i64(total)), data.subarray(o), true);
  return concat(...out);
}

// ---------- Messages ----------
const literal = (data: Uint8Array, name = "msg.txt") => pkt(11, concat(Uint8Array.of(0x62, name.length), utf8(name), u32(Math.floor(Date.now() / 1000)), data));
function seipd(sk: Uint8Array, plain: Uint8Array) {
  const prefix = rand(16), pre = concat(prefix, prefix.subarray(14)), body = concat(pre, plain, Uint8Array.of(0xd3, 0x14));
  return pkt(18, concat(Uint8Array.of(1), cfb(sk, new Uint8Array(16)).encrypt(concat(body, sha1(body)))));
}
type Opened = { data: Uint8Array; filename?: string; sigs: ReturnType<typeof checkSig>[]; signed: boolean };
function readMessage(packets: Pkt[], verifyKeys: Key[]): Opened {
  const res: Opened = { data: new Uint8Array(), sigs: [], signed: false };
  const walk = (ps: Pkt[]) => {
    for (const p of ps) {
      if (p.tag === 8) walk(readPackets(p.body[0] === 0 ? p.body.subarray(1) : p.body[0] === 1 ? inflateSync(p.body.subarray(1)) : p.body[0] === 2 ? unzlibSync(p.body.subarray(1)) : (() => { throw new Error(`Unsupported compression ${p.body[0]}`); })()));
      else if (p.tag === 11) { const n = p.body[1]; res.filename = str(p.body.subarray(2, 2 + n)); res.data = p.body.slice(6 + n); }
      else if (p.tag === 4) res.signed = true;
      else if (p.tag === 2) { res.signed = true; const type = p.body[1]; res.sigs.push(checkSig(p.body, type === 1 ? canonText(str(res.data)) : res.data, verifyKeys)); }
    }
  };
  walk(packets);
  return res;
}
function decryptMessage(text: string, keys: Key[], pass: string, verifyKeys: Key[]) {
  const packets = readPackets(dearmor(text).data);
  let session: [number, Uint8Array] | undefined, lastErr = "";
  for (const p of packets.filter((x) => x.tag === 1)) {
    const id = hex(p.body.subarray(1, 9)), cands = keys.filter((k) => (id === "0000000000000000" || k.id === id) && (k.secret || k.locked));
    for (const k of cands) { try { session = openPkesk(p.body, unlock(k, pass)); break; } catch (e) { lastErr = (e as Error).message; } }
    if (session) break;
  }
  if (!session) throw new Error(lastErr || "None of the message's recipients match the private key");
  const enc = packets.find((p) => p.tag === 18 || p.tag === 20);
  if (!enc) throw new Error("No encrypted data packet found");
  let inner: Uint8Array;
  if (enc.tag === 18) {
    if (enc.body[0] !== 1) throw new Error("Unsupported SEIPD version");
    const plain = cfb(session[1], new Uint8Array(16)).decrypt(enc.body.subarray(1));
    if (!eq(plain.subarray(16, 18), plain.subarray(14, 16))) throw new Error("Decryption failed (wrong key)");
    const body = plain.subarray(0, plain.length - 20);
    if (!eq(sha1(body), plain.subarray(plain.length - 20))) throw new Error("Integrity check (MDC) failed: the message was modified");
    inner = body.subarray(18, body.length - 2);
  } else inner = openAead(enc.body, session[0], session[1]);
  return readMessage(readPackets(inner), verifyKeys);
}
function encryptMessage(plain: Uint8Array, recipients: Key[], signer?: Key) {
  const enc = recipients.filter(canEncrypt);
  if (!enc.length) throw new Error("The public key has no encryption key");
  let inner = literal(plain);
  if (signer) inner = concat(pkt(4, concat(Uint8Array.of(3, 0, 8, signer.algo), unhexId(signer.id), Uint8Array.of(1))), inner, makeSig(signer, 0, plain));
  const sk = rand(32);
  return armor("MESSAGE", concat(...enc.map((k) => pkesk(k, 9, sk)), seipd(sk, inner)));
}
const signerOf = (ring: KeyRing, pass: string) => { const k = ring.keys.find((x) => canSign(x) && (x.secret || x.locked)); if (!k) throw new Error("No private signing key found"); return unlock(k, pass); };
const sigReport = (sigs: ReturnType<typeof checkSig>[], uids: string[]) => {
  if (!sigs.length) return "No signature found";
  return sigs.map((s) => (s.ok ? `Good signature from ${uids[0] ?? "key " + s.keyId} (key ${s.keyId.toUpperCase()}, ${s.hash}${s.created ? ", made " + new Date(s.created * 1000).toISOString() : ""})` : `BAD or unverifiable signature by key ${s.keyId.toUpperCase()}`)).join("\n");
};

// ---------- Key generation ----------
function isProbablePrime(n: bigint) {
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) { if (n === p) return true; if (n % p === 0n) return false; }
  let d = n - 1n, r = 0; while (!(d & 1n)) (d >>= 1n), r++;
  for (let i = 0; i < 24; i++) {
    let x = modpow(2n + (big(rand(16)) % (n - 4n)), d, n);
    if (x === 1n || x === n - 1n) continue;
    let comp = true;
    for (let j = 1; j < r && comp; j++) { x = (x * x) % n; if (x === n - 1n) comp = false; }
    if (comp) return false;
  }
  return true;
}
const prime = (bits: number) => { for (;;) { const b = rand(bits / 8); b[0] |= 0xc0; b[b.length - 1] |= 1; let n = big(b); while (!isProbablePrime(n)) n += 2n; if (n.toString(2).length === bits) return n; } };
function newKey(kind: string, sub: boolean, when: number): Key {
  const head = (algo: number) => concat(Uint8Array.of(4), u32(when), Uint8Array.of(algo));
  let body: Uint8Array, secret: Uint8Array[];
  if (kind === "ECC Curve25519") {
    if (!sub) { const s = rand(32); body = concat(head(22), Uint8Array.of(OID_ED.length), OID_ED, mpi(concat(Uint8Array.of(0x40), ed25519.getPublicKey(s)))); secret = [s]; }
    else { const s = rand(32); s[0] &= 248; s[31] = (s[31] & 127) | 64; body = concat(head(18), Uint8Array.of(OID_CV.length), OID_CV, mpi(concat(Uint8Array.of(0x40), x25519.getPublicKey(s))), Uint8Array.of(3, 1, 8, 7)); secret = [s.slice().reverse()]; }
  } else {
    const bits = Number(kind.replace(/\D/g, "")), e = 65537n;
    let p: bigint, q: bigint, phi: bigint;
    do { p = prime(bits / 2); q = prime(bits / 2); phi = (p - 1n) * (q - 1n); } while (p === q || phi % e === 0n);
    if (p > q) [p, q] = [q, p];
    const n = p * q;
    body = concat(head(1), mpi(bigBytes(n)), mpi(bigBytes(e)));
    secret = [modinv(e, phi), p, q, modinv(p, q)].map((x) => bigBytes(x));
  }
  return { ...parseKeyBody(body, sub, false), secret };
}
function secretPacket(k: Key, pass: string) {
  const mp = concat(...k.secret!.map(mpi));
  if (!pass) return pkt(k.sub ? 7 : 5, concat(k.body, Uint8Array.of(0), mp, checksum16(mp)));
  const salt = rand(8), spec = concat(Uint8Array.of(3, 8), salt, Uint8Array.of(0xc0)), [kk] = s2k(spec, utf8(pass), 32), iv = rand(16);
  return pkt(k.sub ? 7 : 5, concat(k.body, Uint8Array.of(254, 9), spec, iv, cfb(kk, iv).encrypt(concat(mp, sha1(mp)))));
}
function generate(kind: string, name: string, email: string, pass: string) {
  const when = Math.floor(Date.now() / 1000), primary = newKey(kind, false, when), subk = newKey(kind, true, when);
  const uid = utf8(email ? `${name} <${email}>`.trim() : name);
  if (!uid.length) throw new Error("Enter a name or email");
  const keyHash = (k: Key) => concat(Uint8Array.of(0x99, k.body.length >> 8, k.body.length & 255), k.body);
  const cert = makeSig(primary, 0x13, concat(keyHash(primary), Uint8Array.of(0xb4), u32(uid.length), uid), 8, [sub(27, Uint8Array.of(0x03)), sub(11, Uint8Array.of(9, 8, 7)), sub(21, Uint8Array.of(8, 10, 9)), sub(22, Uint8Array.of(2, 1, 0)), sub(30, Uint8Array.of(1))], when);
  const bind = makeSig(primary, 0x18, concat(keyHash(primary), keyHash(subk)), 8, [sub(27, Uint8Array.of(0x0c))], when);
  const pubs = concat(pkt(6, primary.body), pkt(13, uid), cert, pkt(14, subk.body), bind);
  const secs = concat(secretPacket(primary, pass), pkt(13, uid), cert, secretPacket(subk, pass), bind);
  return { privateKey: armor("PRIVATE KEY BLOCK", secs), publicKey: armor("PUBLIC KEY BLOCK", pubs), fingerprint: hex(primary.fp).toUpperCase() };
}

// ---------- Fixtures (made with GnuPG 2.5) ----------
const ED_PUB = `-----BEGIN PGP PUBLIC KEY BLOCK-----

mDMEaxXmQBYJKwYBBAHaRw8BAQdArSicH+gnLc4XhrRZO8trNYmPIKJMnUel7JmE
saISRKK0HFRlc3QgVXNlciA8dGVzdEBleGFtcGxlLmNvbT6IrwQTFgoAVxYhBBf4
q/QtG2EtKI5hAXTEVUC0oekdBQJrFeZAGxSAAAAAAAQADm1hbnUyLDIuNSsxLjEy
LDAsMwIbAwULCQgHAgIiAgYVCgkICwIEFgIDAQIeBwIXgAAKCRB0xFVAtKHpHZ3x
AQD3nCR+EUgGcgZwu349wiHHiY1JWK32GthtF9IUFRsI8wD/U1a46w6x49KMcUqj
wk9XOfTjlLsymWMl2mYvVToMKw24OARrFeZAEgorBgEEAZdVAQUBAQdAmo6riu9x
f/ERffHRek8RUyGFDISfHXTw7fw4uA49UBADAQgHiJQEGBYKADwWIQQX+Kv0LRth
LSiOYQF0xFVAtKHpHQUCaxXmQBsUgAAAAAAEAA5tYW51MiwyLjUrMS4xMiwwLDMC
GwwACgkQdMRVQLSh6R3WYgEA3D7IVvbMqdM7jObrhZgmkSsO1oLkmCj7haqJDDzR
5SsBAL5Hv4/QWNR1KU/sEyuUJDi0g6NmznUDMoQx5y76Q30O
=Qpx/
-----END PGP PUBLIC KEY BLOCK-----`;
const ED_SEC = `-----BEGIN PGP PRIVATE KEY BLOCK-----

lFgEaxXmQBYJKwYBBAHaRw8BAQdArSicH+gnLc4XhrRZO8trNYmPIKJMnUel7JmE
saISRKIAAQCz0DolWGHCuH/R8vPZ5Dx3nsY6MrbYJFZ5+6z+P4lVDRHbtBxUZXN0
IFVzZXIgPHRlc3RAZXhhbXBsZS5jb20+iK8EExYKAFcWIQQX+Kv0LRthLSiOYQF0
xFVAtKHpHQUCaxXmQBsUgAAAAAAEAA5tYW51MiwyLjUrMS4xMiwwLDMCGwMFCwkI
BwICIgIGFQoJCAsCBBYCAwECHgcCF4AACgkQdMRVQLSh6R2d8QEA95wkfhFIBnIG
cLt+PcIhx4mNSVit9hrYbRfSFBUbCPMA/1NWuOsOsePSjHFKo8JPVzn045S7Mplj
JdpmL1U6DCsNnF0EaxXmQBIKKwYBBAGXVQEFAQEHQJqOq4rvcX/xEX3x0XpPEVMh
hQyEnx108O38OLgOPVAQAwEIBwAA/1vD7w2J7mVn3FZL1+Vuq+jlAODv2MX7lczV
Tq1JGGbgFLqIlAQYFgoAPBYhBBf4q/QtG2EtKI5hAXTEVUC0oekdBQJrFeZAGxSA
AAAAAAQADm1hbnUyLDIuNSsxLjEyLDAsMwIbDAAKCRB0xFVAtKHpHdZiAQDcPshW
9syp0zuM5uuFmCaRKw7WguSYKPuFqokMPNHlKwEAvke/j9BY1HUpT+wTK5QkOLSD
o2bOdQMyhDHnLvpDfQ4=
=yM2p
-----END PGP PRIVATE KEY BLOCK-----`;
const RSA_PUB = `-----BEGIN PGP PUBLIC KEY BLOCK-----

mI0EaxXmZAEEAN/oILBybRlQGtXGJ9vNwmb/1bKZlKuTNYkUgzVgleGN9uYF0c0f
O4xgKM0EbLuscNLNqGYB7+OYPgrVIUDDH54uHPSwJ+HtylqVGIDShjVWYCHe/lkF
AaN2mQzlrMWrnB9JxDgCFZX6z5swyW6dPnXQvtLG+ASV1jGTsMLRJWfpABEBAAG0
GlJTQSBVc2VyIDxyc2FAZXhhbXBsZS5jb20+iO0EEwEIAFcWIQRK7wodInrmyv7Q
UOkZ+8xW1Q011QUCaxXmZBsUgAAAAAAEAA5tYW51MiwyLjUrMS4xMiwwLDMCGwMF
CwkIBwICIgIGFQoJCAsCBBYCAwECHgcCF4AACgkQGfvMVtUNNdVeewQAp32Tyjt4
EYS6c2ZUbOTlu93KgTiqLkyEQ+5QB5y2HWkeNf3Uj+FDw3oiqEp9tM7A7NAtA6rg
n0ZStryx/m0rVia8wyTp6L79eexyRwqegp5DTalwNDoUVrJnwJl1InkarB7Hc2Nn
ghbebgT4XFW3SedQpIiDyNjUWJioVR5d9yS4jQRrFeZkAQQA9YeOQoR8z56sJhKi
rd68ecKbZ8n76/h3OcQxDLlVZB8bu0Dg5iAwUqJVO6fi+0y38CBOuA6uqK3M1gkS
abuoIOjaqtYy4/+tPez6LmltJOBLs3V4KxlQlBTWdyrODmo6+Z7KczLHsp1ejlMW
ffq6mTDUcEaOLG7tOKmyou0IMVcAEQEAAYjSBBgBCAA8FiEESu8KHSJ65sr+0FDp
GfvMVtUNNdUFAmsV5mQbFIAAAAAABAAObWFudTIsMi41KzEuMTIsMCwzAhsMAAoJ
EBn7zFbVDTXVG4UEAKk/ecHAUOSzoWDrKI6c84CMEqh4YSXtNfNaGXmIsvqavxsH
tPc4AyraFyW2i12TTvR1AXn6nC2QtvDmC/1HXypIFc8hYXvpQv8Uw/rf0zytR5Ig
8LzXgE8uWrTOKvzLT6J9K4FEZT55BMCWn400OafmTsdcmX9jtUW9UkQxRzxA
=MIPG
-----END PGP PUBLIC KEY BLOCK-----`;
const RSA_SEC = `-----BEGIN PGP PRIVATE KEY BLOCK-----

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
=iovC
-----END PGP PRIVATE KEY BLOCK-----`;
const MSG_ED = `-----BEGIN PGP MESSAGE-----

hF4Da83fwQ4XDMcSAQdAF0byEnYwgvfS24Ue89WU6/+LXm7izCi88x/gJwZakQEw
tU9kE2ijcD+mkUmr7clkxQaEBHyJ3ntrvYHcestHj5lKbpdze3vjuuggWIv4FWDH
1FMBCQIQKby8vwOZ9qdJTJwNGvBXoh77Rg4rVfEtiJ6dn5z0agxw4iwUQGp+8v34
beHTD53XRoj/WauOUbXeY6XleDt72C6JMXIkcM1/Wcrm70/m9Q==
=Km0A
-----END PGP MESSAGE-----`;
const MSG_RSA = `-----BEGIN PGP MESSAGE-----

hIwD+FzbxsMqGz8BA/9SbtJqnvd0iw05p108S8k7XkyO9W7QI7nUdn5ydXisZ10H
K0bVu4OhUUpbwRVNkZc4AP75zosXkSW1QXmZQKlHQCObqXRBQ5FyGnWCNhgKiF/o
GXnUVhHpMtknmwcI0siLyVMG66zHX7khZp+W49O/zIFI/iloZOX+cy56bxNT3dRT
AQkCEOCyth2IbVjoR3ORBjuEtbRArbIF7Ln4Fl5zjyUR0wOkIzrEliwxjRYqh31h
oNOtXCqHDCk/5jvHgj8V4M1kHp/b+4zKaSWmjfeMI5JkeCY=
=iwzk
-----END PGP MESSAGE-----`;
const MSG_SIGNED = `-----BEGIN PGP MESSAGE-----

owGbwMvMwCVWciTUYcvCl7KMa0SSWHP1SipKskWfhWek5uTkKxSkF3QsZmEQ42Lw
FlNkEf+x+ouudKKuRl8iI0wXKxNItbRIAwMQsDDw5SbmlRrpGOmZahvqGRrpGOgY
C8qUpBaXOKRWJOYW5KTqJefnMnBxCsD0/2Bj+MN7c5X0t90L7qv8nSlzUFDgeOW7
WbsPf/02I8057Kvf5O++jAwbSk68vj7XWCiTYeavC9XTap1XnpYvWcxgncK3xtXZ
+wMLAA==
=jOMu
-----END PGP MESSAGE-----`;
const MSG_CLEAR = `-----BEGIN PGP SIGNED MESSAGE-----
Hash: SHA512

hello pgp
-----BEGIN PGP SIGNATURE-----

iKMEARYKAEsWIQQX+Kv0LRthLSiOYQF0xFVAtKHpHQUCaxXmVxsUgAAAAAAEAA5t
YW51MiwyLjUrMS4xMiwwLDMRHHRlc3RAZXhhbXBsZS5jb20ACgkQdMRVQLSh6R0B
0gEA8T2dU0hRw53UgsjUzWLKu0rBswsR8jJXZl7Pr5q4bp4A/jkWbWKw6uv6LBhP
XRhRvto43M2SN4EWRcuRxVmvktYA
=q4WU
-----END PGP SIGNATURE-----`;
const MSG_ENCSIG = `-----BEGIN PGP MESSAGE-----

hF4Da83fwQ4XDMcSAQdAsHRNz34R8vtqvkDM1S0gXBxpJ0GwbxhyFnlFJj1mi1cw
sfgC4eOahxrbIgSZcVyCsQOWn+bP+G0SQbH0m9P7ffZo0AqslNtcGko0Q6IimIyK
1MB9AQkCEC4GukKo/DvvZ8u9GHr8awPD9dYypyYpkFajhziVtohTTmZz3resozVZ
FZNTGefDIFFpgCn2JXGRPKZI+DMJ7NAmBksk5BZYdNt7eLpeMjCRl9QjEZARAOhn
HGq6PK6EiyvwxxYfqKCOXb2weoKxIVmOAljtvkQZV3LWg13sVCznOt0615gf0bzX
4KWyDAHStB9lZ1mOI5o1TY7ZJXHJM3WI8w95PJ0csRvUYjJu6vkpwlZoGw7UuAja
cLCAd5wn5+JlFf8QS/ifzecT2F7I2xdoVcEWEMwyPe12BAabl8JyN7fjikZ6+TnG
pI0k0EUi4gW7frqECSMjk9UTsMXcfFImBXg5kjwuK9yGdOC2W4wIax4yGVYfHID9
GaUjvctLoPBRleRaP+DhH52hPzmRx+nV1vqp5yWA4Yw=
=5M+o
-----END PGP MESSAGE-----`;

// ---------- Tools ----------
const ring = (s: unknown, what: string) => { if (!String(s ?? "").trim()) throw new Error(`Paste the ${what}`); return parseKeys(String(s)); };
const msgIn = { name: "message", kind: "long" as const };
export const tools: Tool[] = [
  mk({
    id: "generate-pgpkey-pair", name: "Generate PGP Key Pair", summary: "Create an OpenPGP key pair (Ed25519/Curve25519 or RSA) with an optional passphrase.", group: "crypto",
    in: [{ name: "type", kind: "choice", options: ["ECC Curve25519", "RSA 2048", "RSA 3072", "RSA 4096"], value: "ECC Curve25519" }, { name: "name" }, { name: "email" }, { name: "passphrase", kind: "secret" }],
    run: (i) => { const g = generate(String(i.type), String(i.name ?? ""), String(i.email ?? ""), String(i.passphrase ?? "")); return `${g.privateKey}\n${g.publicKey}\nFingerprint: ${g.fingerprint}`; },
    tests: [
      [{ name: "Ada", email: "ada@example.com" }, (o) => { const s = String(o), pub = s.match(/-----BEGIN PGP PUBLIC KEY BLOCK-----[\s\S]*?-----END PGP PUBLIC KEY BLOCK-----/)![0], sec = s.match(/-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]*?-----END PGP PRIVATE KEY BLOCK-----/)![0]; const r = parseKeys(sec); return parseKeys(pub).uids[0] === "Ada <ada@example.com>" && str(decryptMessage(encryptMessage(utf8("hi"), parseKeys(pub).keys), r.keys, "", []).data) === "hi"; }],
      [{ name: "Bob", passphrase: "pw" }, (o) => { const sec = String(o).match(/-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]*?-----END PGP PRIVATE KEY BLOCK-----/)![0], r = parseKeys(sec); try { unlock(r.keys[0], "nope"); return false; } catch { return !!unlock(r.keys[0], "pw").secret; } }],
    ],
  }),
  mk({
    id: "pgpencrypt", name: "PGP Encrypt", summary: "Encrypt a message to an OpenPGP public key (armored output).", group: "crypto",
    in: [msgIn, { name: "publicKey", label: "Recipient public key", kind: "long" }],
    run: (i) => encryptMessage(utf8(String(i.message ?? "")), ring(i.publicKey, "recipient's public key").keys),
    tests: [
      [{ message: "secret note", publicKey: ED_PUB }, (o) => String(o).startsWith("-----BEGIN PGP MESSAGE-----") && str(decryptMessage(String(o), parseKeys(ED_SEC).keys, "", []).data) === "secret note"],
      [{ message: "to rsa", publicKey: RSA_PUB }, (o) => str(decryptMessage(String(o), parseKeys(RSA_SEC).keys, "secret pass", []).data) === "to rsa"],
    ],
  }),
  mk({
    id: "pgpdecrypt", name: "PGP Decrypt", summary: "Decrypt an OpenPGP message with your private key (and its passphrase).", group: "crypto",
    in: [msgIn, { name: "privateKey", label: "Private key", kind: "long" }, { name: "passphrase", kind: "secret" }],
    run: (i) => str(decryptMessage(String(i.message), ring(i.privateKey, "private key").keys, String(i.passphrase ?? ""), []).data),
    tests: [[{ message: MSG_ED, privateKey: ED_SEC }, "hello pgp"], [{ message: MSG_RSA, privateKey: RSA_SEC, passphrase: "secret pass" }, "hello pgp"]],
  }),
  mk({
    id: "pgpsign", name: "PGP Sign", summary: "Sign a message with your OpenPGP private key (armored signed message).", group: "crypto",
    in: [msgIn, { name: "privateKey", label: "Private key", kind: "long" }, { name: "passphrase", kind: "secret" }],
    run: (i) => { const r = ring(i.privateKey, "private key"), k = signerOf(r, String(i.passphrase ?? "")), m = utf8(String(i.message ?? "")); return armor("MESSAGE", concat(pkt(4, concat(Uint8Array.of(3, 0, 8, k.algo), unhexId(k.id), Uint8Array.of(1))), literal(m), makeSig(k, 0, m))); },
    tests: [
      [{ message: "signed text", privateKey: ED_SEC }, (o) => { const m = readMessage(readPackets(dearmor(String(o)).data), parseKeys(ED_PUB).keys); return str(m.data) === "signed text" && m.sigs[0].ok; }],
      [{ message: "rsa signed", privateKey: RSA_SEC, passphrase: "secret pass" }, (o) => readMessage(readPackets(dearmor(String(o)).data), parseKeys(RSA_PUB).keys).sigs[0].ok],
    ],
  }),
  mk({
    id: "pgpverify", name: "PGP Verify", summary: "Verify a signed or clear-signed OpenPGP message against the signer's public key.", group: "crypto",
    in: [msgIn, { name: "publicKey", label: "Signer's public key", kind: "long" }],
    run: (i) => {
      const r = ring(i.publicKey, "signer's public key"), a = dearmor(String(i.message));
      if (a.clear) { const sig = readPackets(a.clear.sig).find((p) => p.tag === 2)!.body; return `${sigReport([checkSig(sig, sig[1] === 1 ? canonText(a.clear.text) : utf8(a.clear.text), r.keys)], r.uids)}\n\n${a.clear.text}`; }
      const m = readMessage(readPackets(a.data), r.keys);
      return `${sigReport(m.sigs, r.uids)}\n\n${str(m.data)}`;
    },
    tests: [
      [{ message: MSG_SIGNED, publicKey: ED_PUB }, (o) => String(o).startsWith("Good signature from Test User <test@example.com> (key 74C45540B4A1E91D, SHA512") && String(o).endsWith("hello pgp")],
      [{ message: MSG_CLEAR, publicKey: ED_PUB }, (o) => String(o).startsWith("Good signature from Test User") && String(o).endsWith("hello pgp")],
      [{ message: MSG_SIGNED, publicKey: RSA_PUB }, (o) => String(o).startsWith("BAD or unverifiable signature by key 74C45540B4A1E91D")],
    ],
  }),
  mk({
    id: "pgpencrypt-and-sign", name: "PGP Encrypt and Sign", summary: "Sign with your private key and encrypt to a recipient's public key in one message.", group: "crypto",
    in: [msgIn, { name: "privateKey", label: "Your private key", kind: "long" }, { name: "passphrase", kind: "secret" }, { name: "publicKey", label: "Recipient public key", kind: "long" }],
    run: (i) => encryptMessage(utf8(String(i.message ?? "")), ring(i.publicKey, "recipient's public key").keys, signerOf(ring(i.privateKey, "private key"), String(i.passphrase ?? ""))),
    tests: [[{ message: "both", privateKey: ED_SEC, publicKey: RSA_PUB }, (o) => { const m = decryptMessage(String(o), parseKeys(RSA_SEC).keys, "secret pass", parseKeys(ED_PUB).keys); return str(m.data) === "both" && m.sigs.length === 1 && m.sigs[0].ok; }]],
  }),
  mk({
    id: "pgpdecrypt-and-verify", name: "PGP Decrypt and Verify", summary: "Decrypt a message and check the sender's signature inside it.", group: "crypto",
    in: [msgIn, { name: "privateKey", label: "Your private key", kind: "long" }, { name: "passphrase", kind: "secret" }, { name: "publicKey", label: "Sender's public key", kind: "long" }],
    run: (i) => { const pub = ring(i.publicKey, "sender's public key"), m = decryptMessage(String(i.message), ring(i.privateKey, "private key").keys, String(i.passphrase ?? ""), pub.keys); return `${m.signed ? sigReport(m.sigs, pub.uids) : "The message is not signed"}\n\n${str(m.data)}`; },
    tests: [
      [{ message: MSG_ENCSIG, privateKey: ED_SEC, publicKey: RSA_PUB }, (o) => String(o).startsWith("Good signature from RSA User <rsa@example.com>") && String(o).endsWith("hello pgp")],
      [{ message: MSG_ED, privateKey: ED_SEC, publicKey: RSA_PUB }, "The message is not signed\n\nhello pgp"],
    ],
  }),
];
