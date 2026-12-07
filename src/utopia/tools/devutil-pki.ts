import { ed25519 } from "@noble/curves/ed25519.js";
import { p256, p384, p521 } from "@noble/curves/nist.js";
import { md5, sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { b64, file, hex, str, unb64, utf8, type Bytes, type Tool } from "./kit";
import { bigOf, bigToBytes, bitLen, bytesToBig, cat, ch, fil, gcd, isPrime, latin1, modInv, modPow, N, nf, rand, randBig, randomPrime, S, T, txt } from "./devutil-lib";
import * as FX from "./devutil-fixtures";

// ================= ASN.1 / DER =================
type Node = { tag: number; cons: boolean; off: number; hl: number; len: number; v: Uint8Array; kids: Node[] };
export const der = (b: Uint8Array, off = 0, end = b.length, base = 0): Node[] => {
  const out: Node[] = [];
  while (off < end) {
    const tag = b[off]; let p = off + 1;
    if ((tag & 31) === 31) while (b[p++] & 0x80);
    let len = b[p++];
    if (len === 0x80) throw new Error("Indefinite-length BER isn't DER");
    if (len & 0x80) { const n = len & 0x7f; len = 0; for (let k = 0; k < n; k++) len = len * 256 + b[p++]; }
    if (p + len > end) throw new Error(`Truncated ASN.1 at offset ${base + off}`);
    const v = b.subarray(p, p + len), cons = !!(tag & 0x20);
    out.push({ tag, cons, off: base + off, hl: p - off, len, v, kids: cons ? der(v, 0, len, base + p) : [] });
    off = p + len;
  }
  return out;
};
const one = (b: Uint8Array) => der(b)[0];
const lenB = (n: number) => (n < 128 ? Uint8Array.of(n) : (() => { const x = bigToBytes(BigInt(n)); return cat(Uint8Array.of(0x80 | x.length), x); })());
const tlv = (tag: number, ...c: Uint8Array[]) => { const v = cat(...c); return cat(Uint8Array.of(tag), lenB(v.length), v); };
const SEQ = (...c: Uint8Array[]) => tlv(0x30, ...c), SET = (...c: Uint8Array[]) => tlv(0x31, ...c);
const INT = (x: bigint | number) => { let b = bigToBytes(BigInt(x)); if (b.length === 0 || b[0] & 0x80) b = cat(Uint8Array.of(0), b); return tlv(2, b); };
const BITS = (b: Uint8Array) => tlv(3, Uint8Array.of(0), b), OCTS = (b: Uint8Array) => tlv(4, b), NULL = Uint8Array.of(5, 0);
const CTX = (n: number, ...c: Uint8Array[]) => tlv(0xa0 | n, ...c);
const oidEnc = (s: string) => {
  const p = s.split(".").map(Number), out = [p[0] * 40 + p[1]];
  for (const x of p.slice(2)) { const t: number[] = []; let v = x; do t.unshift(v & 0x7f), (v = Math.floor(v / 128)); while (v); out.push(...t.map((y, i) => (i < t.length - 1 ? y | 0x80 : y))); }
  return tlv(6, Uint8Array.from(out));
};
const oidDec = (b: Uint8Array) => { const out = [Math.min(2, Math.floor(b[0] / 40)), b[0] - Math.min(2, Math.floor(b[0] / 40)) * 40]; let v = 0; for (const x of b.subarray(1)) { v = v * 128 + (x & 0x7f); if (!(x & 0x80)) (out.push(v), (v = 0)); } return out.join("."); };
const intOf = (n: Node) => bytesToBig(n.v);
const time = (n: Node) => {
  const s = latin1(n.v), m = s.match(n.tag === 0x17 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?/ : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?/)!;
  const y = n.tag === 0x17 ? (+m[1] < 50 ? 2000 : 1900) + +m[1] : +m[1];
  return new Date(Date.UTC(y, +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0))).toISOString();
};
const utcTime = (d: Date) => { const y = d.getUTCFullYear(), s = d.toISOString().replace(/[-:T]/g, "").slice(0, 14) + "Z"; return y >= 1950 && y < 2050 ? tlv(0x17, utf8(s.slice(2))) : tlv(0x18, utf8(s)); };

const OID: Record<string, string> = {
  "1.2.840.113549.1.1.1": "rsaEncryption", "1.2.840.113549.1.1.5": "sha1WithRSAEncryption", "1.2.840.113549.1.1.11": "sha256WithRSAEncryption", "1.2.840.113549.1.1.12": "sha384WithRSAEncryption",
  "1.2.840.113549.1.1.13": "sha512WithRSAEncryption", "1.2.840.113549.1.1.10": "rsassaPss", "1.2.840.10045.2.1": "id-ecPublicKey", "1.2.840.10045.3.1.7": "prime256v1", "1.3.132.0.34": "secp384r1",
  "1.3.132.0.35": "secp521r1", "1.3.132.0.10": "secp256k1", "1.2.840.10045.4.3.2": "ecdsa-with-SHA256", "1.2.840.10045.4.3.3": "ecdsa-with-SHA384", "1.2.840.10045.4.3.4": "ecdsa-with-SHA512",
  "1.3.101.112": "ED25519", "1.3.101.113": "ED448", "1.3.101.110": "X25519", "1.3.101.111": "X448", "2.5.4.3": "commonName", "2.5.4.4": "surname", "2.5.4.5": "serialNumber", "2.5.4.6": "countryName",
  "2.5.4.7": "localityName", "2.5.4.8": "stateOrProvinceName", "2.5.4.9": "streetAddress", "2.5.4.10": "organizationName", "2.5.4.11": "organizationalUnitName", "2.5.4.12": "title", "2.5.4.17": "postalCode",
  "2.5.4.42": "givenName", "2.5.4.97": "organizationIdentifier", "1.2.840.113549.1.9.1": "emailAddress", "0.9.2342.19200300.100.1.25": "domainComponent", "0.9.2342.19200300.100.1.1": "userId",
  "1.3.6.1.4.1.311.60.2.1.3": "jurisdictionCountryName", "2.5.4.15": "businessCategory",
  "2.5.29.14": "X509v3 Subject Key Identifier", "2.5.29.15": "X509v3 Key Usage", "2.5.29.17": "X509v3 Subject Alternative Name", "2.5.29.18": "X509v3 Issuer Alternative Name", "2.5.29.19": "X509v3 Basic Constraints",
  "2.5.29.31": "X509v3 CRL Distribution Points", "2.5.29.32": "X509v3 Certificate Policies", "2.5.29.35": "X509v3 Authority Key Identifier", "2.5.29.37": "X509v3 Extended Key Usage",
  "1.3.6.1.5.5.7.1.1": "Authority Information Access", "1.3.6.1.4.1.11129.2.4.2": "CT Precertificate SCTs", "1.3.6.1.4.1.11129.2.4.3": "CT Precertificate Poison", "1.2.840.113549.1.9.14": "Extension Request",
  "1.3.6.1.5.5.7.3.1": "TLS Web Server Authentication", "1.3.6.1.5.5.7.3.2": "TLS Web Client Authentication", "1.3.6.1.5.5.7.3.3": "Code Signing", "1.3.6.1.5.5.7.3.4": "E-mail Protection",
  "1.3.6.1.5.5.7.3.8": "Time Stamping", "1.3.6.1.5.5.7.3.9": "OCSP Signing", "1.3.6.1.5.5.7.48.1": "OCSP", "1.3.6.1.5.5.7.48.2": "CA Issuers", "2.23.140.1.2.1": "domain-validated", "2.23.140.1.2.2": "organization-validated",
  "2.16.840.1.101.3.4.2.1": "sha256", "2.16.840.1.101.3.4.2.2": "sha384", "2.16.840.1.101.3.4.2.3": "sha512", "1.3.14.3.2.26": "sha1", "1.2.840.113549.1.7.1": "pkcs7-data", "1.2.840.113549.1.7.2": "pkcs7-signedData",
};
const SHORT: Record<string, string> = { commonName: "CN", countryName: "C", localityName: "L", stateOrProvinceName: "ST", organizationName: "O", organizationalUnitName: "OU", emailAddress: "emailAddress", domainComponent: "DC", streetAddress: "street", serialNumber: "serialNumber", givenName: "GN", surname: "SN", title: "title", postalCode: "postalCode", userId: "UID" };
const oidName = (o: string) => OID[o] ?? o;
const TAGS: Record<number, string> = { 1: "BOOLEAN", 2: "INTEGER", 3: "BIT STRING", 4: "OCTET STRING", 5: "NULL", 6: "OBJECT", 10: "ENUMERATED", 12: "UTF8STRING", 18: "NUMERICSTRING", 19: "PRINTABLESTRING", 20: "T61STRING", 22: "IA5STRING", 23: "UTCTIME", 24: "GENERALIZEDTIME", 26: "VISIBLESTRING", 28: "UNIVERSALSTRING", 30: "BMPSTRING", 48: "SEQUENCE", 49: "SET" };
const tagName = (t: number) => { const cls = t >> 6, n = t & 31; return cls === 2 ? `cont [ ${n} ]` : cls === 1 ? `appl [ ${n} ]` : cls === 3 ? `priv [ ${n} ]` : TAGS[t] ?? TAGS[t & ~0x20] ?? `<ASN1 ${n}>`; };
const strVal = (n: Node) => (n.tag === 30 ? String.fromCharCode(...Array.from({ length: n.len / 2 }, (_, i) => (n.v[2 * i] << 8) | n.v[2 * i + 1])) : n.tag === 12 ? str(n.v) : latin1(n.v));
/** Like `openssl asn1parse`. */
const asn1Dump = (nodes: Node[], d = 0): string[] => nodes.flatMap((n) => {
  let val = "";
  if (!n.cons) {
    if (n.tag === 2 || n.tag === 10) val = ":" + (n.len ? hex(n.v).toUpperCase().replace(/^00(?=[89A-F])/, "") : "00");
    else if (n.tag === 6) val = ":" + oidName(oidDec(n.v));
    else if (n.tag === 1) val = ":" + n.v[0];
    else if (n.tag === 4) val = "[HEX DUMP]:" + hex(n.v).toUpperCase();
    else if ([12, 18, 19, 20, 22, 23, 24, 26, 30].includes(n.tag)) val = ":" + strVal(n);
  }
  const line = `${String(n.off).padStart(5)}:d=${String(d).padEnd(2)} hl=${n.hl} l=${String(n.len).padStart(4)} ${n.cons ? "cons" : "prim"}: ${tagName(n.tag).padEnd(18)}${val}`.trimEnd();
  return [line, ...asn1Dump(n.kids, d + 1)];
});

// ================= PEM =================
type Pem = { label: string; der: Uint8Array };
const pems = (s: string): Pem[] => [...s.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g)].map((m) => ({ label: m[1], der: unb64(m[2].replace(/^[\w-]+:.*$/gm, "")) }));
export const pem = (label: string, d: Uint8Array) => `-----BEGIN ${label}-----\n${b64(d).replace(/.{64}(?=.)/g, "$&\n")}\n-----END ${label}-----`;
/** PEM text or raw DER bytes → DER objects. */
const ders = (b: Uint8Array, want?: RegExp): Pem[] => {
  const t = latin1(b.subarray(0, 64 * 1024));
  if (t.includes("-----BEGIN")) { const all = pems(latin1(b)); const hit = want ? all.filter((p) => want.test(p.label)) : all; if (!hit.length) throw new Error(`No ${want ? want.source.replace(/[\\^$()]/g, "") : "PEM"} block found`); return hit; }
  if (b[0] === 0x30) return [{ label: "DER", der: b }];
  const s = t.trim(); if (/^[A-Za-z0-9+/=\s]+$/.test(s)) return [{ label: "DER", der: unb64(s) }];
  throw new Error("Not PEM or DER");
};
const colons = (b: Uint8Array) => hex(b).toUpperCase().replace(/(..)(?=.)/g, "$1:");

// ================= Keys =================
type Curve = "P-256" | "P-384" | "P-521";
const CURVES: Record<Curve, { oid: string; c: typeof p256; ssh: string; bytes: number; h: (m: Uint8Array) => Uint8Array }> = {
  "P-256": { oid: "1.2.840.10045.3.1.7", c: p256, ssh: "nistp256", bytes: 32, h: sha256 }, "P-384": { oid: "1.3.132.0.34", c: p384, ssh: "nistp384", bytes: 48, h: sha384 }, "P-521": { oid: "1.3.132.0.35", c: p521, ssh: "nistp521", bytes: 66, h: sha512 },
};
const curveByOid = (o: string) => (Object.keys(CURVES) as Curve[]).find((k) => CURVES[k].oid === o) ?? (() => { throw new Error(`Unsupported curve ${oidName(o)}`); })();
type Rsa = { kind: "rsa"; n: bigint; e: bigint; d?: bigint; p?: bigint; q?: bigint };
type Ec = { kind: "ec"; curve: Curve; pub: Uint8Array; d?: Uint8Array };
type Ed = { kind: "ed25519"; pub: Uint8Array; seed?: Uint8Array };
type Key = Rsa | Ec | Ed;
const RSA_OID = "1.2.840.113549.1.1.1", EC_OID = "1.2.840.10045.2.1", ED_OID = "1.3.101.112";

const spki = (k: Key) =>
  k.kind === "rsa" ? SEQ(SEQ(oidEnc(RSA_OID), NULL), BITS(SEQ(INT(k.n), INT(k.e)))) : k.kind === "ec" ? SEQ(SEQ(oidEnc(EC_OID), oidEnc(CURVES[k.curve].oid)), BITS(k.pub)) : SEQ(SEQ(oidEnc(ED_OID)), BITS(k.pub));
const fromSpki = (n: Node): Key => {
  const [alg, bits] = n.kids, oid = oidDec(alg.kids[0].v), body = bits.v.subarray(1);
  if (oid === RSA_OID) { const [m, e] = one(body).kids; return { kind: "rsa", n: intOf(m), e: intOf(e) }; }
  if (oid === EC_OID) return { kind: "ec", curve: curveByOid(oidDec(alg.kids[1].v)), pub: body };
  if (oid === ED_OID) return { kind: "ed25519", pub: body };
  throw new Error(`Unsupported key type ${oidName(oid)}`);
};
const rsaPriv = (n: Node): Rsa => { const k = n.kids.map(intOf); return { kind: "rsa", n: k[1], e: k[2], d: k[3], p: k[4], q: k[5] }; };
const ecPriv = (n: Node, curve?: Curve): Ec => {
  const d = n.kids[1].v, c = curve ?? curveByOid(oidDec(n.kids.find((x) => x.tag === 0xa0)!.kids[0].v));
  return { kind: "ec", curve: c, d, pub: CURVES[c].c.getPublicKey(d, false) };
};
const pkcs8 = (n: Node): Key => {
  const alg = n.kids[1], oid = oidDec(alg.kids[0].v), body = n.kids[2].v;
  if (oid === RSA_OID) return rsaPriv(one(body));
  if (oid === EC_OID) return ecPriv(one(body), curveByOid(oidDec(alg.kids[1].v)));
  if (oid === ED_OID) { const seed = one(body).v; return { kind: "ed25519", seed, pub: ed25519.getPublicKey(seed) }; }
  throw new Error(`Unsupported key type ${oidName(oid)}`);
};
const toPkcs8 = (k: Key) => {
  if (k.kind === "rsa") {
    const { n, e, d, p, q } = k as Required<Rsa>;
    return SEQ(INT(0), SEQ(oidEnc(RSA_OID), NULL), OCTS(SEQ(INT(0), INT(n), INT(e), INT(d), INT(p), INT(q), INT(d % (p - 1n)), INT(d % (q - 1n)), INT(modInv(q, p)))));
  }
  if (k.kind === "ec") return SEQ(INT(0), SEQ(oidEnc(EC_OID), oidEnc(CURVES[k.curve].oid)), OCTS(SEQ(INT(1), OCTS(k.d!), CTX(1, BITS(k.pub)))));
  return SEQ(INT(0), SEQ(oidEnc(ED_OID)), OCTS(OCTS(k.seed!)));
};

// ---- OpenSSH wire format ----
const u32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const sstr = (b: Uint8Array | string) => { const x = typeof b === "string" ? utf8(b) : b; return cat(u32(x.length), x); };
const mpint = (x: bigint) => { let b = x === 0n ? new Uint8Array() : bigToBytes(x); if (b.length && b[0] & 0x80) b = cat(Uint8Array.of(0), b); return sstr(b); };
const reader = (b: Uint8Array) => { let p = 0; const r = { u32: () => ((b[p++] << 24) | (b[p++] << 16) | (b[p++] << 8) | b[p++]) >>> 0, bytes: (n: number) => b.subarray(p, (p += n)), str: () => r.bytes(r.u32()), text: () => str(r.str()), big: () => bytesToBig(r.str()), left: () => b.length - p }; return r; };
const sshType = (k: Key) => (k.kind === "rsa" ? "ssh-rsa" : k.kind === "ed25519" ? "ssh-ed25519" : `ecdsa-sha2-${CURVES[k.curve].ssh}`);
const sshBlob = (k: Key) => (k.kind === "rsa" ? cat(sstr("ssh-rsa"), mpint(k.e), mpint(k.n)) : k.kind === "ed25519" ? cat(sstr("ssh-ed25519"), sstr(k.pub)) : cat(sstr(sshType(k)), sstr(CURVES[k.curve].ssh), sstr(k.pub)));
const sshCurve = (name: string) => (Object.keys(CURVES) as Curve[]).find((c) => CURVES[c].ssh === name) ?? (() => { throw new Error(`Unsupported SSH curve ${name}`); })();
const fromSshBlob = (b: Uint8Array): Key => {
  const r = reader(b), t = r.text();
  if (t === "ssh-rsa") { const e = r.big(); return { kind: "rsa", e, n: r.big() }; }
  if (t === "ssh-ed25519") return { kind: "ed25519", pub: r.str() };
  if (t.startsWith("ecdsa-sha2-")) return { kind: "ec", curve: sshCurve(r.text()), pub: r.str() };
  throw new Error(`Unsupported SSH key type ${t}`);
};
const sshPrivParse = (d: Uint8Array): { key: Key; comment: string } => {
  const magic = "openssh-key-v1\0";
  if (latin1(d.subarray(0, magic.length)) !== magic) throw new Error("Not an OpenSSH private key");
  const r = reader(d.subarray(magic.length));
  if (r.text() !== "none") throw new Error("This key has a passphrase; remove it first (ssh-keygen -p)");
  r.str(); r.str(); r.u32(); r.str();
  const p = reader(r.str()); p.u32(); p.u32();
  const t = p.text(); let key: Key;
  if (t === "ssh-ed25519") { const pub = p.str(); key = { kind: "ed25519", pub, seed: p.str().subarray(0, 32) }; }
  else if (t === "ssh-rsa") { const n = p.big(), e = p.big(), dd = p.big(); p.big(); const pp = p.big(), q = p.big(); key = { kind: "rsa", n, e, d: dd, p: pp, q }; }
  else if (t.startsWith("ecdsa-sha2-")) { const c = sshCurve(p.text()), pub = p.str(); key = { kind: "ec", curve: c, pub, d: bigToBytes(p.big(), CURVES[c].bytes) }; }
  else throw new Error(`Unsupported SSH key type ${t}`);
  return { key, comment: p.text() };
};
const sshPrivWrite = (k: Key, comment: string) => {
  const chk = rand(4);
  let body = cat(chk, chk, sstr(sshType(k)));
  if (k.kind === "ed25519") body = cat(body, sstr(k.pub), sstr(cat(k.seed!, k.pub)));
  else if (k.kind === "rsa") { const { n, e, d, p, q } = k as Required<Rsa>; body = cat(body, mpint(n), mpint(e), mpint(d), mpint(modInv(q, p)), mpint(p), mpint(q)); }
  else body = cat(body, sstr(CURVES[k.curve].ssh), sstr(k.pub), mpint(bytesToBig(k.d!)));
  body = cat(body, sstr(comment));
  const pad = Uint8Array.from({ length: (8 - (body.length % 8)) % 8 }, (_, i) => i + 1);
  const all = cat(utf8("openssh-key-v1\0"), sstr("none"), sstr("none"), sstr(""), u32(1), sstr(sshBlob(k)), sstr(cat(body, pad)));
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64(all).replace(/.{70}(?=.)/g, "$&\n")}\n-----END OPENSSH PRIVATE KEY-----\n`;
};
const sshPubLine = (k: Key, comment: string) => `${sshType(k)} ${b64(sshBlob(k))}${comment ? " " + comment : ""}`;
const keyBits = (k: Key) => (k.kind === "rsa" ? bitLen(k.n) : k.kind === "ed25519" ? 256 : +k.curve.slice(2));

/** Any private key file: PKCS#8, PKCS#1, SEC1 or OpenSSH (unencrypted). */
const privKey = (b: Uint8Array): { key: Key; comment?: string } => {
  const t = latin1(b);
  if (/ENCRYPTED/.test(t) || /Proc-Type: 4,ENCRYPTED/.test(t)) throw new Error("This key is encrypted; decrypt it first");
  const p = ders(b, /PRIVATE KEY$/)[0];
  if (p.label === "OPENSSH PRIVATE KEY") return sshPrivParse(p.der);
  const n = one(p.der);
  if (p.label === "RSA PRIVATE KEY") return { key: rsaPriv(n) };
  if (p.label === "EC PRIVATE KEY") return { key: ecPriv(n) };
  return { key: pkcs8(n) };
};
/** A public key from SPKI PEM, an RSA PUBLIC KEY, a certificate, an SSH public line, or a private key. */
const pubKey = (b: Uint8Array): Key => {
  const t = latin1(b).trim(), ssh = t.match(/^(ssh-(?:rsa|ed25519)|ecdsa-sha2-nistp\d+)\s+([A-Za-z0-9+/=]+)/);
  if (ssh) return fromSshBlob(unb64(ssh[2]));
  if (/PRIVATE KEY-----/.test(t)) return privKey(b).key;
  const p = ders(b, /PUBLIC KEY|CERTIFICATE$|^DER$/)[0], n = one(p.der);
  if (p.label === "RSA PUBLIC KEY") return { kind: "rsa", n: intOf(n.kids[0]), e: intOf(n.kids[1]) };
  if (p.label === "CERTIFICATE" || (n.kids[0].tag === 0x30 && n.kids[0].kids.length > 5)) return fromSpki(tbsFields(n).spki);
  return fromSpki(n);
};

// ---- RSA (PKCS#1 v1.5) ----
const DIGEST_INFO: Record<string, string> = { sha1: "3021300906052b0e03021a05000414", sha256: "3031300d060960864801650304020105000420", sha384: "3041300d060960864801650304020205000430", sha512: "3051300d060960864801650304020305000440" };
const HASH: Record<string, (m: Uint8Array) => Uint8Array> = { sha1, sha256, sha384, sha512 };
const emsa = (h: string, m: Uint8Array, k: number) => { const t = cat(Uint8Array.from(DIGEST_INFO[h].match(/../g)!.map((x) => parseInt(x, 16))), HASH[h](m)); return cat(Uint8Array.of(0, 1), new Uint8Array(k - t.length - 3).fill(255), Uint8Array.of(0), t); };
const rsaSign = (k: Required<Rsa>, m: Uint8Array, h = "sha256") => {
  const len = Math.ceil(bitLen(k.n) / 8), x = bytesToBig(emsa(h, m, len));
  const m1 = modPow(x, k.d % (k.p - 1n), k.p), m2 = modPow(x, k.d % (k.q - 1n), k.q), hh = (modInv(k.q, k.p) * (m1 - m2 + k.p)) % k.p; // CRT
  return bigToBytes(m2 + hh * k.q, len);
};
const rsaVerify = (k: Rsa, m: Uint8Array, sig: Uint8Array, h = "sha256") => { const len = Math.ceil(bitLen(k.n) / 8); return sig.length === len && hex(bigToBytes(modPow(bytesToBig(sig), k.e, k.n), len)) === hex(emsa(h, m, len)); };
export const rsaGen = (bits: number): Required<Rsa> => {
  const e = 65537n, ok = (p: bigint) => gcd(e, p - 1n) === 1n;
  for (;;) {
    const p = randomPrime(bits >> 1, ok, 8), q = randomPrime(bits - (bits >> 1), ok, 8), n = p * q;
    if (p === q || bitLen(n) !== bits) continue;
    const l = ((p - 1n) * (q - 1n)) / gcd(p - 1n, q - 1n);
    return { kind: "rsa", n, e, d: modInv(e, l), p: p > q ? p : q, q: p > q ? q : p };
  }
};

/** SHA-256 signature in OpenSSL's format (PKCS#1 v1.5, DER ECDSA, pure Ed25519). */
const signWith = (k: Key, m: Uint8Array, h = "sha256") => {
  if (k.kind === "rsa") { if (!k.d) throw new Error("Need a private key"); return rsaSign(k as Required<Rsa>, m, h); }
  if (k.kind === "ec") return CURVES[k.curve].c.sign(HASH[h](m), k.d!, { prehash: false, format: "der", lowS: false });
  return ed25519.sign(m, k.seed!);
};
const verifyWith = (k: Key, m: Uint8Array, sig: Uint8Array, h = "sha256") => {
  try {
    if (k.kind === "rsa") return rsaVerify(k, m, sig, h);
    if (k.kind === "ec") return CURVES[k.curve].c.verify(sig, HASH[h](m), k.pub, { prehash: false, format: "der", lowS: false });
    return ed25519.verify(sig, m, k.pub);
  } catch { return false; }
};
const SIG_ALG: Record<string, [string, string]> = {
  "1.2.840.113549.1.1.5": ["rsa", "sha1"], "1.2.840.113549.1.1.11": ["rsa", "sha256"], "1.2.840.113549.1.1.12": ["rsa", "sha384"], "1.2.840.113549.1.1.13": ["rsa", "sha512"],
  "1.2.840.10045.4.3.2": ["ec", "sha256"], "1.2.840.10045.4.3.3": ["ec", "sha384"], "1.2.840.10045.4.3.4": ["ec", "sha512"], "1.3.101.112": ["ed25519", ""],
};
/** Check the signature on a certificate or CSR (outer SEQUENCE of tbs, alg, sig) with a key. */
const sigOk = (outer: Node, raw: Uint8Array, k: Key) => {
  const [tbs, alg, sig] = outer.kids, a = SIG_ALG[oidDec(alg.kids[0].v)];
  if (!a || a[0] !== k.kind) return false;
  return verifyWith(k, raw.subarray(tbs.off, tbs.off + tbs.hl + tbs.len), sig.v.subarray(1), a[1]); // node offsets are absolute within `raw`
};
const describeKey = (k: Key) => (k.kind === "rsa" ? { algorithm: "RSA", bits: bitLen(k.n), exponent: Number(k.e) } : k.kind === "ec" ? { algorithm: `EC ${k.curve}`, bits: keyBits(k) } : { algorithm: "Ed25519", bits: 256 });

// ================= X.509 =================
const name = (n: Node) => n.kids.flatMap((rdn) => rdn.kids.map((av) => { const o = oidName(oidDec(av.kids[0].v)); return `${SHORT[o] ?? o}=${strVal(av.kids[1])}`; })).join(", ");
const gn = (n: Node) => { const t = n.tag & 31; return t === 2 ? `DNS:${latin1(n.v)}` : t === 1 ? `email:${latin1(n.v)}` : t === 6 ? `URI:${latin1(n.v)}` : t === 7 ? `IP:${n.v.length === 4 ? n.v.join(".") : hex(n.v).replace(/(.{4})(?=.)/g, "$1:")}` : t === 4 ? `DirName:${name(n.kids[0])}` : `other:${hex(n.v)}`; };
const KU = ["Digital Signature", "Non Repudiation", "Key Encipherment", "Data Encipherment", "Key Agreement", "Certificate Sign", "CRL Sign", "Encipher Only", "Decipher Only"];
const extensions = (list: Node[]) => Object.fromEntries(list.map((e) => {
  const oid = oidDec(e.kids[0].v), crit = e.kids[1].tag === 1 && e.kids[1].v[0] !== 0, v = one(e.kids[e.kids.length - 1].v); let val: unknown;
  switch (oid) {
    case "2.5.29.17": case "2.5.29.18": val = v.kids.map(gn); break;
    case "2.5.29.19": val = `CA:${v.kids[0]?.tag === 1 && v.kids[0].v[0] ? "TRUE" : "FALSE"}${v.kids.find((x) => x.tag === 2) ? `, pathlen:${intOf(v.kids.find((x) => x.tag === 2)!)}` : ""}`; break;
    case "2.5.29.15": { const bits = v.v.subarray(1), names = KU.filter((_, i) => bits[i >> 3] & (0x80 >> (i & 7))); val = names; break; }
    case "2.5.29.37": val = v.kids.map((x) => oidName(oidDec(x.v))); break;
    case "2.5.29.14": val = colons(v.v); break;
    case "2.5.29.35": val = v.kids.filter((x) => (x.tag & 31) === 0).map((x) => colons(x.v))[0] ?? ""; break;
    case "1.3.6.1.5.5.7.1.1": val = v.kids.map((ad) => `${oidName(oidDec(ad.kids[0].v))} - ${gn(ad.kids[1])}`); break;
    case "2.5.29.31": val = v.kids.flatMap((dp) => dp.kids.flatMap((x) => x.kids.flatMap((y) => y.kids.map(gn)))); break;
    case "2.5.29.32": val = v.kids.map((p) => oidName(oidDec(p.kids[0].v))); break;
    default: val = hex(e.kids[e.kids.length - 1].v);
  }
  return [oidName(oid) + (crit ? " (critical)" : ""), val];
}));
const tbsFields = (cert: Node) => {
  const t = cert.kids[0].kids, off = t[0].tag === 0xa0 ? 1 : 0;
  return { version: off ? Number(intOf(t[0].kids[0])) + 1 : 1, serial: t[off], sigAlg: t[off + 1], issuer: t[off + 2], validity: t[off + 3], subject: t[off + 4], spki: t[off + 5], exts: t.find((x) => x.tag === 0xa3)?.kids[0].kids ?? [] };
};
const x509 = (d: Uint8Array) => {
  const c = one(d), f = tbsFields(c), key = fromSpki(f.spki), nb = time(f.validity.kids[0]), na = time(f.validity.kids[1]);
  const selfSigned = name(f.issuer) === name(f.subject);
  return {
    version: f.version, serial: hex(f.serial.v).replace(/^00(?=.)/, ""), signatureAlgorithm: oidName(oidDec(f.sigAlg.kids[0].v)), issuer: name(f.issuer), subject: name(f.subject),
    notBefore: nb, notAfter: na, daysLeft: Math.floor((Date.parse(na) - Date.now()) / 864e5), publicKey: describeKey(key), extensions: extensions(f.exts), selfSigned,
    ...(selfSigned && { signatureValid: sigOk(c, d, key) }), sha256: colons(sha256(d)), sha1: colons(sha1(d)),
  };
};
const csr = (d: Uint8Array) => {
  const c = one(d), [ver, subj, pk, attrs] = c.kids[0].kids, key = fromSpki(pk);
  const req = attrs?.kids.find((a) => oidDec(a.kids[0].v) === "1.2.840.113549.1.9.14");
  return { version: Number(intOf(ver)) + 1, subject: name(subj), publicKey: describeKey(key), extensions: req ? extensions(req.kids[1].kids[0].kids) : {}, signatureAlgorithm: oidName(oidDec(c.kids[1].kids[0].v)), signatureValid: sigOk(c, d, key) };
};
const selfSigned = (k: Key, cn: string, days: number) => {
  const alg = k.kind === "rsa" ? SEQ(oidEnc("1.2.840.113549.1.1.11"), NULL) : k.kind === "ec" ? SEQ(oidEnc("1.2.840.10045.4.3.2")) : SEQ(oidEnc(ED_OID));
  const nm = SEQ(SET(SEQ(oidEnc("2.5.4.3"), tlv(0x0c, utf8(cn))))), now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const san = /^\d+\.\d+\.\d+\.\d+$/.test(cn) ? tlv(0x87, Uint8Array.from(cn.split(".").map(Number))) : tlv(0x82, utf8(cn));
  const ski = sha1(one(spki(k)).kids[1].v.subarray(1)), serial = randBig(63) | 1n;
  const exts = CTX(3, SEQ(SEQ(oidEnc("2.5.29.14"), OCTS(OCTS(ski))), SEQ(oidEnc("2.5.29.19"), tlv(1, Uint8Array.of(255)), OCTS(SEQ(tlv(1, Uint8Array.of(255))))),
    SEQ(oidEnc("2.5.29.15"), tlv(1, Uint8Array.of(255)), OCTS(tlv(3, Uint8Array.of(2, 0xa4)))), SEQ(oidEnc("2.5.29.37"), OCTS(SEQ(oidEnc("1.3.6.1.5.5.7.3.1"), oidEnc("1.3.6.1.5.5.7.3.2")))), SEQ(oidEnc("2.5.29.17"), OCTS(SEQ(san)))));
  const tbs = SEQ(CTX(0, INT(2)), INT(serial), alg, nm, SEQ(utcTime(now), utcTime(new Date(now.getTime() + days * 864e5))), nm, spki(k), exts);
  return SEQ(tbs, alg, BITS(signWith(k, tbs)));
};
const newKey = (kind: string): Key => {
  if (kind === "ed25519") { const seed = ed25519.utils.randomSecretKey(); return { kind: "ed25519", seed, pub: ed25519.getPublicKey(seed) }; }
  if (kind in CURVES) { const c = CURVES[kind as Curve].c, d = c.utils.randomSecretKey(); return { kind: "ec", curve: kind as Curve, d, pub: c.getPublicKey(d, false) }; }
  return rsaGen(Number(kind.replace(/\D/g, "")));
};

// ================= OpenPGP (RFC 4880 / 9580) =================
const PGP_ALG: Record<number, string> = { 1: "RSA", 2: "RSA (encrypt)", 3: "RSA (sign)", 16: "Elgamal", 17: "DSA", 18: "ECDH", 19: "ECDSA", 22: "EdDSA", 25: "X25519", 26: "X448", 27: "Ed25519", 28: "Ed448" };
const PGP_CURVE: Record<string, string> = { "1.3.6.1.4.1.11591.15.1": "Ed25519", "1.3.6.1.4.1.3029.1.5.1": "Curve25519", "1.2.840.10045.3.1.7": "P-256", "1.3.132.0.34": "P-384", "1.3.132.0.35": "P-521", "1.3.36.3.3.2.8.1.1.7": "brainpoolP256r1", "1.3.6.1.4.1.11591.15.2": "Ed448" };
const dearmor = (b: Uint8Array) => {
  const t = latin1(b); if (!t.includes("-----BEGIN PGP")) return b;
  const body = t.split(/-----BEGIN PGP [A-Z ]+-----/)[1].split(/-----END/)[0].replace(/\r/g, "").split(/\n\s*\n/).slice(1).join("\n").split("\n").filter((l) => !l.startsWith("=")).join("");
  return unb64(body);
};
const packets = (b: Uint8Array) => {
  const out: { tag: number; body: Uint8Array }[] = []; let p = 0;
  while (p < b.length) {
    const h = b[p++]; if (!(h & 0x80)) throw new Error("Not OpenPGP data");
    let tag: number, body: Uint8Array;
    if (h & 0x40) {
      tag = h & 63; const parts: Uint8Array[] = [];
      for (;;) {
        const o = b[p++];
        if (o < 192) { parts.push(b.subarray(p, (p += o))); break; }
        if (o < 224) { const l = ((o - 192) << 8) + b[p++] + 192; parts.push(b.subarray(p, (p += l))); break; }
        if (o === 255) { const l = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0; p += 4; parts.push(b.subarray(p, (p += l))); break; }
        parts.push(b.subarray(p, (p += 1 << (o & 31)))); // partial body
      }
      body = cat(...parts);
    } else {
      tag = (h >> 2) & 15; const lt = h & 3, n = [1, 2, 4, 0][lt];
      let l = 0; for (let k = 0; k < n; k++) l = l * 256 + b[p++];
      if (lt === 3) l = b.length - p;
      body = b.subarray(p, (p += l));
    }
    out.push({ tag, body });
  }
  return out;
};
const pgpKey = (body: Uint8Array) => {
  const v = body[0], created = ((body[1] << 24) | (body[2] << 16) | (body[3] << 8) | body[4]) >>> 0, alg = body[5];
  let p = v >= 5 ? 10 : 6, bits: number | undefined, curve: string | undefined;
  const mpi = () => { const n = (body[p] << 8) | body[p + 1]; p += 2; const x = body.subarray(p, (p += (n + 7) >> 3)); return { n, x }; };
  const oid = () => { const l = body[p++]; const o = oidDec(body.subarray(p, (p += l))); curve = PGP_CURVE[o] ?? o; };
  if (alg <= 3) { bits = mpi().n; if (v < 5) mpi(); }
  else if (v >= 5) { if (alg === 19 || alg === 22 || alg === 18) oid(); }
  else if (alg === 17) { bits = mpi().n; mpi(); mpi(); mpi(); }
  else if (alg === 16) { bits = mpi().n; mpi(); mpi(); }
  else if (alg === 19 || alg === 22) { oid(); mpi(); }
  else if (alg === 18) { oid(); mpi(); p += body[p] + 1; }
  else p += { 25: 32, 26: 56, 27: 32, 28: 57 }[alg] ?? 0;
  if (v >= 5) p = 10 + (((body[6] << 24) | (body[7] << 16) | (body[8] << 8) | body[9]) >>> 0); // v5/v6 give the key material length
  const pub = body.subarray(0, p);
  const fp = v === 4 ? sha1(cat(Uint8Array.of(0x99, pub.length >> 8, pub.length & 255), pub)) : sha256(cat(Uint8Array.of(v === 6 ? 0x9b : 0x9a), u32(pub.length), pub));
  const F = hex(fp).toUpperCase();
  return { version: v, fingerprint: F, keyId: v === 4 ? F.slice(-16) : F.slice(0, 16), algorithm: `${PGP_ALG[alg] ?? `algorithm ${alg}`}${curve ? ` (${curve})` : bits ? ` ${bits}` : ""}`, created: new Date(created * 1000).toISOString(), createdAt: created };
};
const sigInfo = (b: Uint8Array) => {
  const v = b[0]; if (v !== 4 && v !== 5 && v !== 6) return null;
  const type = b[1], wide = v >= 5, hl = wide ? ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]) >>> 0 : (b[4] << 8) | b[5], start = wide ? 8 : 6;
  const ul = wide ? ((b[start + hl] << 24) | (b[start + hl + 1] << 16) | (b[start + hl + 2] << 8) | b[start + hl + 3]) >>> 0 : (b[start + hl] << 8) | b[start + hl + 1];
  const sub = cat(b.subarray(start, start + hl), b.subarray(start + hl + (wide ? 4 : 2), start + hl + (wide ? 4 : 2) + ul));
  const info: { type: number; expires?: number; flags?: number; created?: number; issuer?: string } = { type };
  for (let p = 0; p < sub.length; ) {
    let l = sub[p++];
    if (l >= 192 && l < 255) l = ((l - 192) << 8) + sub[p++] + 192; else if (l === 255) { l = ((sub[p] << 24) | (sub[p + 1] << 16) | (sub[p + 2] << 8) | sub[p + 3]) >>> 0; p += 4; }
    const t = sub[p] & 0x7f, d = sub.subarray(p + 1, p + l), n32 = () => ((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0;
    if (t === 2) info.created = n32(); else if (t === 9) info.expires = n32(); else if (t === 27) info.flags = d[0]; else if (t === 16) info.issuer = hex(d).toUpperCase(); else if (t === 33) info.issuer = hex(d.subarray(1)).toUpperCase();
    p += l;
  }
  return info;
};
const usage = (f?: number) => (f === undefined ? undefined : [f & 1 && "certify", f & 2 && "sign", f & 12 && "encrypt", f & 32 && "authenticate"].filter(Boolean).join(", "));
const pgpInfo = (b: Uint8Array) => {
  type K = ReturnType<typeof pgpKey> & { type: string; expires?: string; usage?: string; best?: number };
  const keys: K[] = [], userIds: string[] = [];
  for (const { tag, body } of packets(dearmor(b))) {
    if (tag === 6 || tag === 5) keys.push({ type: tag === 5 ? "secret primary" : "primary", ...pgpKey(body) });
    else if (tag === 14 || tag === 7) keys.push({ type: tag === 7 ? "secret subkey" : "subkey", ...pgpKey(body) });
    else if (tag === 13) userIds.push(str(body));
    else if (tag === 2 && keys.length) {
      const s = sigInfo(body), k = keys[keys.length - 1], primary = keys.filter((x) => !x.type.includes("sub")).pop()!;
      if (!s || (s.issuer && !primary.fingerprint.endsWith(s.issuer) && !primary.fingerprint.startsWith(s.issuer)) || ![0x10, 0x11, 0x12, 0x13, 0x18, 0x1f].includes(s.type) || (k.type.includes("sub") ? s.type !== 0x18 : s.type === 0x18)) continue;
      if ((s.created ?? 0) < (k.best ?? -1)) continue; // newest self-signature wins
      k.best = s.created ?? 0;
      k.expires = s.expires ? new Date((k.createdAt + s.expires) * 1000).toISOString() : "never";
      if (s.flags !== undefined) k.usage = usage(s.flags);
    }
  }
  if (!keys.length) throw new Error("No OpenPGP key found");
  return { keys: keys.map(({ createdAt, best, ...k }) => (void createdAt, void best, { ...k, expires: k.expires ?? "never" })), userIds };
};

// ================= Factoring =================
const rho = (n: bigint): bigint => { // Pollard–Brent
  if (n % 2n === 0n) return 2n;
  for (let c = 1n; ; c++) {
    let y = 2n, g = 1n, r = 1n, q = 1n, x = 0n, ys = 0n;
    const f = (v: bigint) => (v * v + c) % n;
    while (g === 1n) {
      x = y; for (let i = 0n; i < r; i++) y = f(y);
      for (let k = 0n; k < r && g === 1n; k += 128n) { ys = y; for (let i = 0n; i < 128n && i < r - k; i++) (y = f(y)), (q = (q * (x > y ? x - y : y - x)) % n); g = gcd(q, n); }
      r *= 2n;
    }
    if (g === n) do (ys = f(ys)), (g = gcd(x > ys ? x - ys : ys - x, n)); while (g === 1n);
    if (g !== n) return g;
  }
};
export const factor = (n: bigint): bigint[] => {
  const out: bigint[] = [];
  for (const p of [2n, 3n, 5n]) while (n % p === 0n) (out.push(p), (n /= p));
  for (let p = 7n; p < 10000n && p * p <= n; p += 2n) while (n % p === 0n) (out.push(p), (n /= p));
  const go = (m: bigint): void => { if (m === 1n) return; if (isPrime(m)) { out.push(m); return; } const d = rho(m); go(d); go(m / d); };
  go(n);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
};

const bytesIn = (i: Record<string, unknown>, k = "input") => (i[k] as Bytes).data;
const pemFile = (n: string, s: string) => file(n, s + "\n", "application/x-pem-file");

export const tools: Tool[] = [
  T("security.asn1-parse", "ASN.1 Parse", "crypto", "Dump the ASN.1 structure of a PEM or DER object, like openssl asn1parse.", [fil("input"), ch("form", ["auto", "PEM", "DER"])],
    (i) => { const b = bytesIn(i), f = S(i.form, "auto"); const d = f === "DER" ? b : f === "PEM" ? pems(latin1(b))[0]?.der ?? (() => { throw new Error("No PEM block found"); })() : ders(b)[0].der; return asn1Dump(der(d)).join("\n"); },
    [[{ input: file("c.pem", FX.EC_CERT), form: "PEM" }, FX.EC_CERT_ASN1], [{ input: file("k.der", pems(FX.ED_KEY)[0].der), form: "auto" },
      "    0:d=0  hl=2 l=  46 cons: SEQUENCE\n    2:d=1  hl=2 l=   1 prim: INTEGER           :00\n    5:d=1  hl=2 l=   5 cons: SEQUENCE\n    7:d=2  hl=2 l=   3 prim: OBJECT            :ED25519\n   12:d=1  hl=2 l=  34 prim: OCTET STRING      [HEX DUMP]:04207FF9F1B749A15CA8F8E685410B9D76B2DB49C9275C4094E3143B4E5212060DDF"]]),
  T("security.x509-info", "Inspect X.509 Certificate", "crypto", "Decode a certificate (or chain): subject, issuer, validity, SANs, key, extensions, fingerprints.", [fil("input")],
    (i) => { const all = ders(bytesIn(i), /CERTIFICATE$|^DER$/).map((p) => x509(p.der)); return all.length === 1 ? all[0] : all; },
    [[{ input: file("c.pem", FX.EC_CERT) }, (o) => { const { daysLeft, ...r } = o as Record<string, unknown>; return typeof daysLeft === "number" && JSON.stringify(r) === JSON.stringify({
      version: 3, serial: "1234abcd", signatureAlgorithm: "ecdsa-with-SHA256", issuer: "CN=test.example, O=Acme Inc, C=US", subject: "CN=test.example, O=Acme Inc, C=US", notBefore: "2026-12-06T22:29:28.000Z", notAfter: "2027-12-06T22:29:28.000Z",
      publicKey: { algorithm: "EC P-256", bits: 256 }, extensions: { "X509v3 Subject Key Identifier": "58:12:CA:12:27:00:8F:B8:5A:F5:4D:AC:98:09:85:CB:73:C4:96:21", "X509v3 Basic Constraints (critical)": "CA:TRUE", "X509v3 Subject Alternative Name": ["DNS:test.example", "DNS:www.test.example", "IP:127.0.0.1"] },
      selfSigned: true, signatureValid: true, sha256: "12:59:95:31:ED:4F:97:AD:2F:5E:97:45:82:06:CD:5D:80:3B:B3:B0:72:B1:A8:74:2F:6E:FA:FF:91:F8:46:B2", sha1: "8F:B7:C2:63:41:0B:FC:8E:5A:EF:B7:BB:33:DE:82:18:C0:ED:03:2E" }); }],
      [{ input: file("c.der", pems(FX.EC_CERT)[0].der) }, (o) => (o as { serial: string }).serial === "1234abcd"]]),
  T("security.cert-fingerprint", "Certificate Fingerprint", "crypto", "SHA-256 or SHA-1 fingerprint of a certificate (PEM or DER).", [fil("input"), ch("algo", ["sha256", "sha1"])],
    (i) => ders(bytesIn(i), /CERTIFICATE$|^DER$/).map((p) => colons((S(i.algo) === "sha1" ? sha1 : sha256)(p.der))).join("\n"),
    [[{ input: file("c.pem", FX.EC_CERT), algo: "sha256" }, "12:59:95:31:ED:4F:97:AD:2F:5E:97:45:82:06:CD:5D:80:3B:B3:B0:72:B1:A8:74:2F:6E:FA:FF:91:F8:46:B2"], [{ input: file("c.pem", FX.EC_CERT), algo: "sha1" }, "8F:B7:C2:63:41:0B:FC:8E:5A:EF:B7:BB:33:DE:82:18:C0:ED:03:2E"]]),
  T("security.cert-pubkey", "Public Key from Certificate", "crypto", "Extract a certificate's public key as PEM.", [fil("input")],
    (i) => pem("PUBLIC KEY", spki(fromSpki(tbsFields(one(ders(bytesIn(i), /CERTIFICATE$|^DER$/)[0].der)).spki))),
    [[{ input: file("c.pem", FX.EC_CERT) }, FX.EC_PUB]]),
  T("security.csr-info", "Inspect CSR", "crypto", "Decode a certificate signing request and check its signature.", [fil("input")], (i) => csr(ders(bytesIn(i), /REQUEST$|^DER$/)[0].der),
    [[{ input: file("r.csr", FX.CSR) }, { version: 1, subject: "CN=csr.example, O=Acme", publicKey: { algorithm: "EC P-256", bits: 256 }, extensions: { "X509v3 Subject Alternative Name": ["DNS:csr.example"] }, signatureAlgorithm: "ecdsa-with-SHA256", signatureValid: true }]]),
  T("security.ec-key", "Generate EC Private Key", "crypto", "A new elliptic-curve private key (PKCS#8 PEM).", [ch("curve", ["P-256", "P-384", "P-521"])],
    (i) => { const c = (S(i.curve, "P-256") in CURVES ? S(i.curve, "P-256") : "P-256") as Curve; return pemFile(`ec-${c.toLowerCase()}.pem`, pem("PRIVATE KEY", toPkcs8(newKey(c)))); },
    [[{ curve: "P-256" }, (o) => { const k = privKey((o as Bytes).data).key as Ec; return k.curve === "P-256" && hex(p256.getPublicKey(k.d!, false)) === hex(k.pub) && verifyWith(k, utf8("x"), signWith(k, utf8("x"))); }],
      [{ curve: "P-521" }, (o) => (privKey((o as Bytes).data).key as Ec).curve === "P-521"]]),
  T("security.ed25519-key", "Generate Ed25519 Private Key", "crypto", "A new Ed25519 private key (PKCS#8 PEM).", [],
    () => pemFile("ed25519.pem", pem("PRIVATE KEY", toPkcs8(newKey("ed25519")))),
    [[{}, (o) => { const k = privKey((o as Bytes).data).key as Ed; return k.kind === "ed25519" && k.seed!.length === 32 && /^-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEI/.test(str((o as Bytes).data)); }]]),
  T("security.rsa-key", "Generate RSA Private Key", "crypto", "A new RSA private key (PKCS#8 PEM, e = 65537). 4096-bit keys take a while on a phone.", [ch("bits", ["2048", "3072", "4096"])],
    (i) => pemFile(`rsa-${S(i.bits, "2048")}.pem`, pem("PRIVATE KEY", toPkcs8(newKey(S(i.bits, "2048"))))),
    [[{ bits: "2048" }, (o) => { const k = privKey((o as Bytes).data).key as Required<Rsa>; return bitLen(k.n) === 2048 && k.p * k.q === k.n && isPrime(k.p) && isPrime(k.q) && rsaVerify(k, utf8("hi"), rsaSign(k, utf8("hi"))); }]]),
  T("security.privkey-pubkey", "Public Key from Private Key", "crypto", "Derive the PEM public key from an unencrypted private key (PKCS#8, PKCS#1, SEC1 or OpenSSH).", [fil("input")],
    (i) => pem("PUBLIC KEY", spki(privKey(bytesIn(i)).key)),
    [[{ input: file("k.pem", FX.RSA_KEY) }, FX.RSA_PUB], [{ input: file("k.pem", FX.RSA_KEY_PKCS1) }, FX.RSA_PUB], [{ input: file("k.pem", FX.EC_KEY) }, FX.EC_PUB], [{ input: file("k.pem", FX.EC_KEY_SEC1) }, FX.EC_PUB], [{ input: file("k.pem", FX.ED_KEY) }, FX.ED_PUB]]),
  T("security.self-signed-cert", "Self-Signed Certificate", "crypto", "A new key plus a self-signed certificate (key.pem, cert.pem) for local HTTPS; the name also goes in the SAN.", [txt("cn", "localhost", { label: "Common name" }), nf("days", 365), ch("key", ["P-256", "RSA 2048", "RSA 3072", "RSA 4096", "ed25519"])],
    (i) => {
      const cn = S(i.cn, "localhost").trim() || "localhost", k = newKey(S(i.key, "P-256"));
      return [pemFile("key.pem", pem("PRIVATE KEY", toPkcs8(k))), pemFile("cert.pem", pem("CERTIFICATE", selfSigned(k, cn, Math.max(1, N(i.days, 365)))))];
    },
    [[{ cn: "dev.local", days: 30, key: "P-256" }, (o) => {
      const [kf, cf] = o as Bytes[], c = x509(pems(str(cf.data))[0].der), k = privKey(kf.data).key as Ec;
      return c.subject === "CN=dev.local" && c.selfSigned && c.signatureValid === true && (c.extensions["X509v3 Subject Alternative Name"] as string[])[0] === "DNS:dev.local" && Math.round((Date.parse(c.notAfter) - Date.parse(c.notBefore)) / 864e5) === 30 && hex((pubKey(cf.data) as Ec).pub) === hex(k.pub);
    }], [{ cn: "10.0.0.2", days: 1, key: "ed25519" }, (o) => { const c = x509(pems(str((o as Bytes[])[1].data))[0].der); return c.signatureValid === true && (c.extensions["X509v3 Subject Alternative Name"] as string[])[0] === "IP:10.0.0.2"; }]]),
  T("security.sign", "Sign File (RSA/EC/Ed25519)", "crypto", "SHA-256 signature of a file with a PEM private key (same bytes as openssl dgst -sha256 -sign).", [fil("input"), fil("key", undefined, { label: "Private key" })],
    (i) => { const f = i.input as Bytes; return file(`${f.name}.sig`, signWith(privKey(bytesIn(i, "key")).key, f.data)); },
    [[{ input: file("msg.txt", "sign me"), key: file("k.pem", FX.RSA_KEY) }, file("msg.txt.sig", unb64(FX.RSA_SIG_B64))], [{ input: file("msg.txt", "sign me"), key: file("k.pem", FX.ED_KEY) }, file("msg.txt.sig", unb64(FX.ED_SIG_B64))],
      [{ input: file("msg.txt", "sign me"), key: file("k.pem", FX.EC_KEY_SEC1) }, (o) => verifyWith(pubKey(utf8(FX.EC_PUB)), utf8("sign me"), (o as Bytes).data)]]),
  T("security.verify", "Verify Signature (RSA/EC/Ed25519)", "crypto", "Check a SHA-256 signature with a PEM public key or certificate.", [fil("input"), fil("pubkey", undefined, { label: "Public key or certificate" }), fil("sig", undefined, { label: "Signature" })],
    (i) => { const sig = bytesIn(i, "sig"), raw = /^[A-Za-z0-9+/=\s]+$/.test(latin1(sig)) && sig.length > 60 ? unb64(latin1(sig)) : sig; return verifyWith(pubKey(bytesIn(i, "pubkey")), bytesIn(i), raw) ? "Verified OK" : "Verification failure"; },
    [[{ input: file("m", "sign me"), pubkey: file("p.pem", FX.EC_PUB), sig: file("s", unb64(FX.EC_SIG_B64)) }, "Verified OK"], [{ input: file("m", "sign me"), pubkey: file("c.pem", FX.EC_CERT), sig: file("s", FX.EC_SIG_B64) }, "Verified OK"],
      [{ input: file("m", "sign me!"), pubkey: file("p.pem", FX.RSA_PUB), sig: file("s", unb64(FX.RSA_SIG_B64)) }, "Verification failure"], [{ input: file("m", "sign me"), pubkey: file("p.pem", FX.RSA_PUB), sig: file("s", unb64(FX.RSA_SIG_B64)) }, "Verified OK"],
      [{ input: file("m", "sign me"), pubkey: file("p.pem", FX.ED_PUB), sig: file("s", unb64(FX.ED_SIG_B64)) }, "Verified OK"]]),
  T("security.ssh-fingerprint", "SSH Key Fingerprint", "crypto", "Bits, SHA256 fingerprint, comment and type of SSH public keys (like ssh-keygen -l).", [fil("input"), ch("hash", ["sha256", "md5"])],
    (i) => {
      const t = latin1(bytesIn(i));
      const keys = t.includes("OPENSSH PRIVATE KEY") ? [(() => { const k = privKey(bytesIn(i)); return { blob: sshBlob(k.key), comment: k.comment ?? "" }; })()]
        : t.split(/\r?\n/).map((l) => l.trim().match(/(?:^|\s)((?:ssh-(?:rsa|ed25519)|ecdsa-sha2-nistp\d+))\s+([A-Za-z0-9+/=]+)\s*(.*)$/)).filter(Boolean).map((m) => ({ blob: unb64(m![2]), comment: m![3] }));
      if (!keys.length) throw new Error("No SSH public key found");
      return keys.map(({ blob, comment }) => {
        const k = fromSshBlob(blob), fp = S(i.hash) === "md5" ? "MD5:" + hex(md5(blob)).replace(/(..)(?=.)/g, "$1:") : "SHA256:" + b64(sha256(blob)).replace(/=+$/, "");
        return `${keyBits(k)} ${fp} ${comment || "no comment"} (${k.kind === "rsa" ? "RSA" : k.kind === "ed25519" ? "ED25519" : "ECDSA"})`;
      }).join("\n");
    },
    [[{ input: file("k.pub", FX.SSH_ED_PUB) }, "256 SHA256:nktEdKX+mGcIAMIY+UO3Y9R8IbpuXfRozPaqJHC83n8 me@phone (ED25519)"],
      [{ input: file("keys", `${FX.SSH_EC_PUB}\n${FX.SSH_RSA_PUB}`) }, "256 SHA256:S97TD6FotFPYGIw4vwmaC//xx6wIPoLtogyt7ftWFmc ec (ECDSA)\n1024 SHA256:F63vryprnX1Du65UWGD1wKvNJnfxGq7q1hMCjk6si98 r (RSA)"],
      [{ input: file("k.pub", FX.SSH_EC_PUB), hash: "md5" }, "256 MD5:7d:34:68:00:b0:33:7f:46:73:3f:a6:1f:45:b8:34:7f ec (ECDSA)"], [{ input: file("id", FX.SSH_ED_PRIV) }, "256 SHA256:nktEdKX+mGcIAMIY+UO3Y9R8IbpuXfRozPaqJHC83n8 me@phone (ED25519)"]]),
  T("security.ssh-keygen", "Generate SSH Key Pair", "crypto", "A new SSH key pair without a passphrase (id_<type> and id_<type>.pub).", [ch("type", ["ed25519", "ecdsa", "rsa"]), txt("comment", "")],
    (i) => {
      const t = S(i.type, "ed25519"), k = newKey(t === "ecdsa" ? "P-256" : t === "rsa" ? "3072" : "ed25519"), c = S(i.comment);
      return [file(`id_${t}`, sshPrivWrite(k, c), "application/x-pem-file"), file(`id_${t}.pub`, sshPubLine(k, c) + "\n", "text/plain")];
    },
    [[{ type: "ed25519", comment: "phone" }, (o) => { const [pr, pu] = o as Bytes[], k = sshPrivParse(pems(str(pr.data))[0].der); return k.comment === "phone" && sshPubLine(k.key, "phone") + "\n" === str(pu.data) && hex(ed25519.getPublicKey((k.key as Ed).seed!)) === hex((k.key as Ed).pub); }],
      [{ type: "ecdsa" }, (o) => { const [pr, pu] = o as Bytes[], k = sshPrivParse(pems(str(pr.data))[0].der).key as Ec; return str(pu.data).startsWith("ecdsa-sha2-nistp256 ") && hex(p256.getPublicKey(k.d!, false)) === hex(k.pub); }]]),
  T("security.ssh-pubkey", "SSH Public Key from Private", "crypto", "The public half of an SSH (or PEM) private key, as an authorized_keys line.", [fil("input")],
    (i) => { const k = privKey(bytesIn(i)); return sshPubLine(k.key, k.comment ?? ""); },
    [[{ input: file("id", FX.SSH_ED_PRIV) }, FX.SSH_ED_PUB], [{ input: file("id", FX.SSH_EC_PRIV) }, FX.SSH_EC_PUB], [{ input: file("id", FX.SSH_RSA_PRIV) }, FX.SSH_RSA_PUB]]),
  T("security.pgp-key-info", "Inspect PGP Key", "crypto", "Key IDs, fingerprints, algorithms, user IDs, usage and expiry of an OpenPGP key (armored or binary).", [fil("input")], (i) => pgpInfo(bytesIn(i)),
    [[{ input: file("k.asc", FX.PGP_ED) }, { keys: [{ type: "primary", version: 4, fingerprint: "B070015DA04A1DBA1791A950F440456C6919AC6E", keyId: "F440456C6919AC6E", algorithm: "EdDSA (Ed25519)", created: "2026-12-06T22:29:44.000Z", expires: "2028-01-01T17:00:00.000Z", usage: "certify, sign" }], userIds: ["Test User <test@example.com>"] }],
      [{ input: file("k.asc", FX.PGP_RSA) }, { keys: [{ type: "primary", version: 4, fingerprint: "9A8B9D4AE78C0695C9AF4B8D60B2E5517474CD0D", keyId: "60B2E5517474CD0D", algorithm: "RSA 1024", created: "2026-12-06T22:29:51.000Z", expires: "never", usage: "certify, sign" },
        { type: "subkey", version: 4, fingerprint: "7259FCA9DE839AC1531706834EEDF05F3F572ABB", keyId: "4EEDF05F3F572ABB", algorithm: "RSA 1024", created: "2026-12-06T22:29:51.000Z", expires: "2027-06-30T15:59:59.000Z", usage: "encrypt" }], userIds: ["Rsa Person <r@x.org>"] }]]),
  T("util.prime-check", "Is It Prime?", "number", "Primality test of an integer of any size (Miller–Rabin), like openssl prime.", [txt("n", "2147483647")],
    (i) => { const n = bigOf(i.n); return `${n.toString(16).toUpperCase()} (${n}) is ${isPrime(n) ? "" : "not "}prime`; },
    [[{ n: "2147483647" }, "7FFFFFFF (2147483647) is prime"], [{ n: "561" }, "231 (561) is not prime"], [{ n: "170141183460469231731687303715884105727" }, "7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF (170141183460469231731687303715884105727) is prime"], [{ n: "3317044064679887385961981" }, "2BE6951ADC5B22410A5FD (3317044064679887385961981) is not prime"]]),
  T("util.prime-generate", "Generate Prime", "number", "A random prime with exactly N bits.", [nf("bits", 64)],
    (i) => { const b = N(i.bits, 64); if (b < 2 || b > 4096) throw new Error("Bits must be 2–4096"); return randomPrime(b).toString(); },
    [[{ bits: 128 }, (o) => { const p = BigInt(String(o)); return bitLen(p) === 128 && isPrime(p); }], [{ bits: 3 }, (o) => ["5", "7"].includes(String(o))]]),
  T("util.factor", "Prime Factorization", "number", "Prime factors of an integer (trial division, then Pollard–Brent rho).", [txt("n", "360")],
    (i) => { const n = bigOf(i.n); if (n < 1n) throw new Error("Give a positive integer"); return `${n}: ${factor(n).join(" ")}`.trim(); },
    [[{ n: "360" }, "360: 2 2 2 3 3 5"], [{ n: "1" }, "1:"], [{ n: "600851475143" }, "600851475143: 71 839 1471 6857"], [{ n: "18446744073709551617" }, "18446744073709551617: 274177 67280421310721"], [{ n: "1000000016000000063" }, "1000000016000000063: 1000000007 1000000009"]]),
];
