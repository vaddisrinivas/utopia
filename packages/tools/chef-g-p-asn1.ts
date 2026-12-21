import { UserError } from "@utopia/util/say";
import { p256, p384, p521 } from "@noble/curves/nist.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { md5, sha1 } from "@noble/hashes/legacy.js";
import { sha224, sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { b64, hex, isBytes, str, unb64, unhex, type Bytes, type Tool } from "./kit";
import { big, bigBytes, concat, mk, modpow } from "./chef-g-p-lib";
import { chef } from "./cc";
import ParseX509CertificateBundles from "cyberchef/src/core/operations/ParseX509CertificateBundles.mjs";
import JWKToPem from "cyberchef/src/core/operations/JWKToPem.mjs";
import PEMToJWK from "cyberchef/src/core/operations/PEMToJWK.mjs";
import ParseX509CRL from "cyberchef/src/core/operations/ParseX509CRL.mjs";

// ASN.1 / DER: parsing, OIDs, PEM, JWK, PDF signatures; X.509 certificates and CRLs via CyberChef (jsrsasign).

const cc = async (Op: Parameters<typeof chef>[0], s: string) => String(await chef(Op, s)).trimEnd();

// ---------- DER parsing ----------
export type Node = { cls: number; cons: boolean; tag: number; start: number; hl: number; len: number; v: Uint8Array; der: Uint8Array; kids?: Node[] };
export function parseDer(b: Uint8Array, off = 0, end = b.length, depth = 0): Node[] {
  const out: Node[] = [];
  while (off < end) {
    if (depth && b[off] === 0 && b[off + 1] === 0) break; // end-of-contents for indefinite lengths
    const start = off, t = b[off++];
    let tag = t & 31;
    if (tag === 31) { tag = 0; let x; do { x = b[off++]; tag = tag * 128 + (x & 127); } while (x & 128); }
    if (off >= end + 1) throw new UserError("Truncated DER at offset {a0}", { a0: start });
    let len = b[off++], indef = false;
    if (len === 0x80) indef = true;
    else if (len & 0x80) { const n = len & 0x7f; if (n > 6) throw new UserError("Length too long at offset {a0}", { a0: start }); len = 0; for (let k = 0; k < n; k++) len = len * 256 + b[off++]; }
    const hl = off - start, cons = !!(t & 0x20);
    let kids: Node[] | undefined, vend: number;
    if (indef) {
      if (!cons) throw new UserError("Indefinite length on a primitive at offset {a0}", { a0: start });
      kids = parseDer(b, off, end, depth + 1);
      vend = kids.length ? kids[kids.length - 1].start + kids[kids.length - 1].hl + kids[kids.length - 1].len : off;
      len = vend - off; vend += 2;
    } else {
      vend = off + len;
      if (vend > end) throw new UserError("Length {a0} at offset {a1} runs past the end of the data", { a0: len, a1: start });
      if (cons) kids = parseDer(b, off, vend, depth + 1);
    }
    out.push({ cls: t >> 6, cons, tag, start, hl, len, v: b.subarray(off, off + len), der: b.subarray(start, vend), kids });
    off = vend;
  }
  return out;
}
export const der1 = (b: Uint8Array) => { const n = parseDer(b); if (!n.length) throw new UserError("No ASN.1 data"); return n[0]; };
const isU = (n: Node | undefined, tag: number) => !!n && n.cls === 0 && n.tag === tag;
const ctx = (n: Node | undefined, tag: number) => !!n && n.cls === 2 && n.tag === tag;

// ---------- OIDs ----------
export const oidDecode = (b: Uint8Array) => {
  const parts: bigint[] = []; let v = 0n;
  for (const x of b) { v = (v << 7n) | BigInt(x & 127); if (!(x & 128)) (parts.push(v), (v = 0n)); }
  if (!parts.length) throw new UserError("Empty OID");
  const f = parts[0], first = f < 40n ? [0n, f] : f < 80n ? [1n, f - 40n] : [2n, f - 80n];
  return [...first, ...parts.slice(1)].join(".");
};
export const oidEncode = (s: string) => {
  const p = s.trim().split(".").map((x) => { if (!/^\d+$/.test(x)) throw new UserError("Not an OID: {a0}", { a0: s }); return BigInt(x); });
  if (p.length < 2 || p[0] > 2n || (p[0] < 2n && p[1] > 39n)) throw new UserError("Not a valid OID: {a0}", { a0: s });
  const arcs = [p[0] * 40n + p[1], ...p.slice(2)], out: number[] = [];
  for (const a of arcs) { const g: number[] = [Number(a & 127n)]; let x = a >> 7n; while (x) { g.unshift(Number(x & 127n) | 128); x >>= 7n; } out.push(...g); }
  return Uint8Array.from(out);
};
export const OIDS: Record<string, string> = {
  "1.2.840.113549.1.1.1": "rsaEncryption", "1.2.840.113549.1.1.5": "sha1WithRSAEncryption", "1.2.840.113549.1.1.11": "sha256WithRSAEncryption", "1.2.840.113549.1.1.12": "sha384WithRSAEncryption", "1.2.840.113549.1.1.13": "sha512WithRSAEncryption", "1.2.840.113549.1.1.10": "RSASSA-PSS", "1.2.840.113549.1.1.4": "md5WithRSAEncryption",
  "1.2.840.10045.2.1": "ecPublicKey", "1.2.840.10045.3.1.7": "prime256v1 (P-256)", "1.3.132.0.34": "secp384r1 (P-384)", "1.3.132.0.35": "secp521r1 (P-521)", "1.3.132.0.10": "secp256k1", "1.2.840.10045.4.3.2": "ecdsa-with-SHA256", "1.2.840.10045.4.3.3": "ecdsa-with-SHA384", "1.2.840.10045.4.3.4": "ecdsa-with-SHA512", "1.2.840.10045.4.1": "ecdsa-with-SHA1",
  "1.3.101.110": "X25519", "1.3.101.111": "X448", "1.3.101.112": "Ed25519", "1.3.101.113": "Ed448", "1.2.840.10040.4.1": "dsa",
  "1.3.14.3.2.26": "sha1", "2.16.840.1.101.3.4.2.1": "sha256", "2.16.840.1.101.3.4.2.2": "sha384", "2.16.840.1.101.3.4.2.3": "sha512", "2.16.840.1.101.3.4.2.4": "sha224", "1.2.840.113549.2.5": "md5",
  "2.5.4.3": "CN", "2.5.4.4": "SN", "2.5.4.5": "serialNumber", "2.5.4.6": "C", "2.5.4.7": "L", "2.5.4.8": "ST", "2.5.4.9": "street", "2.5.4.10": "O", "2.5.4.11": "OU", "2.5.4.12": "title", "2.5.4.42": "GN", "1.2.840.113549.1.9.1": "emailAddress", "0.9.2342.19200300.100.1.25": "DC", "0.9.2342.19200300.100.1.1": "UID",
  "2.5.29.14": "subjectKeyIdentifier", "2.5.29.15": "keyUsage", "2.5.29.17": "subjectAltName", "2.5.29.18": "issuerAltName", "2.5.29.19": "basicConstraints", "2.5.29.20": "cRLNumber", "2.5.29.21": "cRLReason", "2.5.29.31": "cRLDistributionPoints", "2.5.29.32": "certificatePolicies", "2.5.29.35": "authorityKeyIdentifier", "2.5.29.37": "extKeyUsage", "1.3.6.1.5.5.7.1.1": "authorityInfoAccess", "1.3.6.1.4.1.11129.2.4.2": "signedCertificateTimestampList",
  "1.3.6.1.5.5.7.3.1": "serverAuth", "1.3.6.1.5.5.7.3.2": "clientAuth", "1.3.6.1.5.5.7.3.3": "codeSigning", "1.3.6.1.5.5.7.3.4": "emailProtection", "1.3.6.1.5.5.7.3.8": "timeStamping", "1.3.6.1.5.5.7.3.9": "OCSPSigning", "1.3.6.1.5.5.7.48.1": "OCSP", "1.3.6.1.5.5.7.48.2": "caIssuers", "2.23.140.1.2.1": "domain-validated", "2.23.140.1.2.2": "organization-validated",
  "1.2.840.113549.1.7.1": "data", "1.2.840.113549.1.7.2": "signedData", "1.2.840.113549.1.9.3": "contentType", "1.2.840.113549.1.9.4": "messageDigest", "1.2.840.113549.1.9.5": "signingTime", "1.2.840.113549.1.9.16.2.47": "signingCertificateV2", "1.2.840.113549.1.9.15": "smimeCapabilities",
  "1.2.643.2.2.3": "GOST R 34.10-2001 with GOST R 34.11-94", "1.2.643.7.1.1.1.1": "GOST R 34.10-2012 256", "1.2.643.7.1.1.1.2": "GOST R 34.10-2012 512",
};
const oidName = (o: string) => (OIDS[o] ? `${o} (${OIDS[o]})` : o);

// ---------- Value rendering ----------
const TAGS: Record<number, string> = { 1: "BOOLEAN", 2: "INTEGER", 3: "BIT STRING", 4: "OCTET STRING", 5: "NULL", 6: "OBJECT IDENTIFIER", 10: "ENUMERATED", 12: "UTF8String", 16: "SEQUENCE", 17: "SET", 18: "NumericString", 19: "PrintableString", 20: "T61String", 22: "IA5String", 23: "UTCTime", 24: "GeneralizedTime", 26: "VisibleString", 28: "UniversalString", 30: "BMPString" };
const bmp = (b: Uint8Array) => String.fromCharCode(...Array.from({ length: b.length >> 1 }, (_, i) => (b[2 * i] << 8) | b[2 * i + 1]));
export const time = (n: Node) => {
  const s = str(n.v), m = n.tag === 23 ? s.match(/^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?Z$/) : s.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\.\d+)?Z$/);
  if (!m) return s;
  const y = n.tag === 23 ? (+m[1] >= 50 ? 1900 : 2000) + +m[1] : +m[1];
  return `${y}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] ?? "00"} UTC`;
};
const intStr = (b: Uint8Array) => { if (!b.length) return "0"; const v = big(b), neg = b[0] & 0x80; return (neg ? v - (1n << BigInt(b.length * 8)) : v).toString(); };
export const strVal = (n: Node) => (n.tag === 30 ? bmp(n.v) : str(n.v));
function render(n: Node): string {
  if (n.cls !== 0) return n.cons ? "" : hex(n.v);
  switch (n.tag) {
    case 1: return n.v[0] ? "TRUE" : "FALSE";
    case 2: case 10: return n.v.length > 8 ? `0x${hex(n.v)} (${n.v.length * 8 - (n.v[0] === 0 ? 8 : 0)} bit)` : intStr(n.v);
    case 3: return `unused bits ${n.v[0]}: ${hex(n.v.subarray(1))}`;
    case 4: return hex(n.v);
    case 5: return "";
    case 6: return oidName(oidDecode(n.v));
    case 23: case 24: return time(n);
    case 12: case 18: case 19: case 20: case 22: case 26: case 30: return strVal(n);
    default: return hex(n.v);
  }
}
export function dump(nodes: Node[], depth = 0, tryNested = true): string {
  return nodes.map((n) => {
    const name = n.cls === 0 ? TAGS[n.tag] ?? `UNIVERSAL ${n.tag}` : `[${["UNIVERSAL ", "APPLICATION ", "", "PRIVATE "][n.cls]}${n.tag}]`;
    const pad = "  ".repeat(depth), head = `${pad}${name}${n.cons ? "" : " " + render(n)}`.trimEnd();
    if (n.kids) return [head, dump(n.kids, depth + 1, tryNested)].filter(Boolean).join("\n");
    // OCTET/BIT STRINGs often wrap more DER; show it when it parses cleanly.
    if (tryNested && (isU(n, 4) || isU(n, 3)) && n.v.length > 2) {
      const inner = isU(n, 3) ? n.v.subarray(1) : n.v;
      try { const k = parseDer(inner); if (k.length && k.reduce((s, x) => s + x.der.length, 0) === inner.length && k[0].cons) return `${pad}${name} (encapsulates)\n${dump(k, depth + 1)}`; } catch { /* plain bytes */ }
    }
    return head;
  }).join("\n");
}

// ---------- DER building ----------
const lenBytes = (n: number) => (n < 128 ? [n] : (() => { const b: number[] = []; while (n) (b.unshift(n & 255), (n = Math.floor(n / 256))); return [0x80 | b.length, ...b]; })());
export const tlv = (tag: number, ...c: Uint8Array[]) => { const v = concat(...c); return concat(Uint8Array.from([tag, ...lenBytes(v.length)]), v); };
export const seq = (...c: Uint8Array[]) => tlv(0x30, ...c);
export const derInt = (b: Uint8Array) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; const v = b.subarray(i); return tlv(2, v[0] & 0x80 ? concat(Uint8Array.of(0), v) : v); };
export const derOid = (s: string) => tlv(6, oidEncode(s));
const bitStr = (b: Uint8Array) => tlv(3, Uint8Array.of(0), b);
const octet = (b: Uint8Array) => tlv(4, b);

// ---------- PEM ----------
export const pemBlocks = (s: string) => [...s.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g)].map((m) => ({ label: m[1], der: unb64(m[2].replace(/^[\w-]+:.*$/gm, "")) }));
export const toPem = (label: string, der: Uint8Array) => `-----BEGIN ${label}-----\n${b64(der).match(/.{1,64}/g)!.join("\n")}\n-----END ${label}-----`;
/** DER from PEM text, hex or base64. */
const derFrom = (s: string, fmt: string): Uint8Array[] => {
  if (fmt === "PEM" || (fmt === "Auto" && s.includes("-----BEGIN"))) { const b = pemBlocks(s); if (!b.length) throw new UserError("No PEM block found"); return b.map((x) => x.der); }
  if (fmt === "Hex" || (fmt === "Auto" && /^[\s0-9a-f:]+$/i.test(s))) return [unhex(s.replace(/[^0-9a-f]/gi, ""))];
  return [unb64(s)];
};

// ---------- JWK ----------
const b64u = (b: Uint8Array) => b64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => unb64(String(s ?? "").replace(/-/g, "+").replace(/_/g, "/"));
const OKP: Record<string, string> = { Ed25519: "1.3.101.112", X25519: "1.3.101.110", Ed448: "1.3.101.113", X448: "1.3.101.111" };
const okpOf = (oid: string) => Object.entries(OKP).find(([, o]) => o === oid)?.[0];
/** RSA and EC keys go through CyberChef (jsrsasign); OKP keys (Ed25519/X25519/…), which it lacks, are a fixed DER shape. */
async function jwkToPem(j: Record<string, string>) {
  if (j.kty !== "OKP") return (await cc(JWKToPem, JSON.stringify(j))).replace(/\r/g, "");
  const o = OKP[j.crv]; if (!o) throw new UserError("Unsupported curve {a0}", { a0: j.crv });
  if (j.d) return toPem("PRIVATE KEY", seq(derInt(Uint8Array.of(0)), seq(derOid(o)), octet(octet(unb64u(j.d)))));
  return toPem("PUBLIC KEY", seq(seq(derOid(o)), bitStr(unb64u(j.x))));
}
async function pemToJwk(label: string, d: Uint8Array): Promise<Record<string, string>> {
  const n = der1(d), algo = label === "PUBLIC KEY" ? oidDecode(n.kids![0].kids![0].v) : label === "PRIVATE KEY" ? oidDecode(n.kids![1].kids![0].v) : "", okp = okpOf(algo);
  if (!okp) return JSON.parse(await cc(PEMToJWK, toPem(label, d)));
  if (label === "PUBLIC KEY") return { kty: "OKP", crv: okp, x: b64u(n.kids![1].v.subarray(1)) };
  const k = der1(n.kids![2].v).v, j: Record<string, string> = { kty: "OKP", crv: okp, d: b64u(k) };
  if (okp === "Ed25519") j.x = b64u(ed25519.getPublicKey(k));
  return j;
}

// ---------- X.509 ----------
const dn = (n: Node) => n.kids!.map((set) => set.kids!.map((a) => `${OIDS[oidDecode(a.kids![0].v)] ?? oidDecode(a.kids![0].v)}=${strVal(a.kids![1])}`).join("+")).join(", ");

// ---------- Signatures (for PDF/CMS) ----------
const DIGESTS: Record<string, (b: Uint8Array) => Uint8Array> = { "1.3.14.3.2.26": sha1, "2.16.840.1.101.3.4.2.1": sha256, "2.16.840.1.101.3.4.2.2": sha384, "2.16.840.1.101.3.4.2.3": sha512, "2.16.840.1.101.3.4.2.4": sha224, "1.2.840.113549.2.5": md5 };
const SIG_HASH: Record<string, string> = { "1.2.840.113549.1.1.5": "1.3.14.3.2.26", "1.2.840.113549.1.1.11": "2.16.840.1.101.3.4.2.1", "1.2.840.113549.1.1.12": "2.16.840.1.101.3.4.2.2", "1.2.840.113549.1.1.13": "2.16.840.1.101.3.4.2.3", "1.2.840.10045.4.1": "1.3.14.3.2.26", "1.2.840.10045.4.3.2": "2.16.840.1.101.3.4.2.1", "1.2.840.10045.4.3.3": "2.16.840.1.101.3.4.2.2", "1.2.840.10045.4.3.4": "2.16.840.1.101.3.4.2.3" };
const ints = (n: Node) => n.kids!.filter((k) => isU(k, 2)).map((k) => bigBytes(big(k.v)));
/** Verify a signature over data with an X.509 SubjectPublicKeyInfo. */
export function verifyWith(spki: Node, sigAlg: string, digestOid: string, data: Uint8Array, sig: Uint8Array) {
  const algo = oidDecode(spki.kids![0].kids![0].v), key = spki.kids![1].v.subarray(1), h = DIGESTS[SIG_HASH[sigAlg] ?? digestOid];
  if (!h) throw new UserError("Unsupported digest {a0}", { a0: oidName(digestOid) });
  const digest = h(data);
  if (algo === "1.2.840.113549.1.1.1") {
    const [n, e] = ints(der1(key)), m = bigBytes(modpow(big(sig), big(e), big(n)), n.length);
    // EMSA-PKCS1-v1_5: 00 01 FF.. 00 DigestInfo
    const k = m.indexOf(0, 2);
    if (m[0] !== 0 || m[1] !== 1 || k < 10 || m.subarray(2, k).some((x) => x !== 0xff)) return false;
    const di = der1(m.subarray(k + 1));
    return hex(di.kids![1].v) === hex(digest);
  }
  if (algo === "1.2.840.10045.2.1") {
    const c = ({ "1.2.840.10045.3.1.7": p256, "1.3.132.0.34": p384, "1.3.132.0.35": p521 } as Record<string, typeof p256>)[oidDecode(spki.kids![0].kids![1].v)];
    if (!c) throw new UserError("Unsupported EC curve");
    return c.verify(sig, digest, key, { prehash: false, format: "der", lowS: false });
  }
  if (algo === "1.3.101.112") return ed25519.verify(sig, data, key);
  throw new UserError("Unsupported key algorithm {a0}", { a0: oidName(algo) });
}

function pdfSignatures(pdf: Uint8Array) {
  const text = Array.from(pdf, (x) => String.fromCharCode(x)).join(""), out: Record<string, unknown>[] = [];
  for (const m of text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)) {
    const [a, b, c, d] = m.slice(1).map(Number);
    const cm = text.slice(a + b, c).match(/^<([0-9a-fA-F\s]*)>$/);
    if (!cm) { out.push({ error: "Could not find the /Contents hex string for this /ByteRange" }); continue; }
    const p7 = der1(unhex(cm[1].replace(/\s/g, "")));
    if (oidDecode(p7.kids![0].v) !== "1.2.840.113549.1.7.2") { out.push({ error: "Contents is not a PKCS#7 SignedData" }); continue; }
    const sd = p7.kids![1].kids![0].kids!, certs = (sd.find((x) => ctx(x, 0))?.kids ?? []);
    const si = sd[sd.length - 1].kids![0].kids!;
    const sid = si[1], digestOid = oidDecode(si[2].kids![0].v), attrs = si.find((x) => ctx(x, 0)), sigAlgNode = si[attrs ? 4 : 3], sigVal = si[attrs ? 5 : 4].v;
    const signer = certs.find((ct) => {
      const t = ct.kids![0].kids!, off = ctx(t[0], 0) ? 1 : 0;
      if (isU(sid, 16)) return hex(t[off].v) === hex(sid.kids![1].v) && hex(t[off + 2].der) === hex(sid.kids![0].der);
      const ski = (t.find((x) => ctx(x, 3))?.kids?.[0]?.kids ?? []).find((e) => oidDecode(e.kids![0].v) === "2.5.29.14");
      return !!ski && hex(der1(ski.kids![ski.kids!.length - 1].v).v) === hex(sid.v);
    });
    const signedBytes = concat(pdf.subarray(a, a + b), pdf.subarray(c, c + d)), docDigest = DIGESTS[digestOid]?.(signedBytes);
    const attr = (oid: string) => attrs?.kids!.find((x) => oidDecode(x.kids![0].v) === oid)?.kids![1].kids![0];
    const md = attr("1.2.840.113549.1.9.4"), st = attr("1.2.840.113549.1.9.5");
    const integrity = !!docDigest && !!md && hex(md.v) === hex(docDigest);
    let valid = false, why = "";
    if (signer) {
      const tbs = signer.kids![0].kids!, spki = tbs[ctx(tbs[0], 0) ? 6 : 5];
      const content = attrs ? concat(Uint8Array.of(0x31), attrs.der.subarray(1)) : signedBytes;
      try { valid = verifyWith(spki, oidDecode(sigAlgNode.kids![0].v), digestOid, content, sigVal); } catch (e) { why = (e as Error).message; }
    } else why = "signer certificate not included";
    const tbs = signer?.kids![0].kids!, off = tbs && ctx(tbs[0], 0) ? 1 : 0;
    out.push({
      signer: tbs ? dn(tbs[off + 4]) : "unknown", issuer: tbs ? dn(tbs[off + 2]) : undefined, signingTime: st ? time(st) : undefined,
      certificateValid: tbs ? `${time(tbs[off + 3].kids![0])} to ${time(tbs[off + 3].kids![1])}` : undefined,
      digest: OIDS[digestOid] ?? digestOid, documentIntact: integrity, signatureValid: valid, ...(why && { note: why }),
      coversWholeFile: a === 0 && c + d === pdf.length, chainTrusted: "not checked (no trust store on device)",
    });
  }
  if (!out.length) throw new UserError("No signatures found (no /ByteRange in this PDF)");
  return out.map((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)));
}

// ---------- Fixtures (generated with OpenSSL) ----------
const EC_CERT = `-----BEGIN CERTIFICATE-----
MIIB0jCCAXmgAwIBAgICEjQwCgYIKoZIzj0EAwIwPDELMAkGA1UEBhMCR0IxFDAS
BgNVBAoMC1V0b3BpYSBUZXN0MRcwFQYDVQQDDA5VdG9waWEgVGVzdCBDQTAeFw0y
NjEyMDYyMjQ0NDFaFw0zNjEyMDMyMjQ0NDFaMDwxCzAJBgNVBAYTAkdCMRQwEgYD
VQQKDAtVdG9waWEgVGVzdDEXMBUGA1UEAwwOVXRvcGlhIFRlc3QgQ0EwWTATBgcq
hkjOPQIBBggqhkjOPQMBBwNCAATj7QxmHMX9/gOHohpKIFxNC3NMpHNZ4RIYEJxP
PrHHPhWCp7qR1FWmrJxu49veCg5PsLfWXdWaFQCLh5ysWgTUo2swaTAdBgNVHQ4E
FgQUI1LaysQSJDyxcMKcXx9veTH3plowJwYDVR0RBCAwHoILZXhhbXBsZS5jb22C
D3d3dy5leGFtcGxlLmNvbTAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB
/zAKBggqhkjOPQQDAgNHADBEAiAYgZUQ+wW0uiZHChcmgbVUXdgxBN5os6NlwBzj
o6DTowIgS2/R7uEslZpzEXPhOi2bhwm+KYHwMoVu6sjukb3oTXc=
-----END CERTIFICATE-----`;
const RSA_CERT = `-----BEGIN CERTIFICATE-----
MIIB8DCCAVmgAwIBAgIBBzANBgkqhkiG9w0BAQsFADAkMREwDwYDVQQDDAhSU0Eg
TGVhZjEPMA0GA1UECgwGVXRvcGlhMB4XDTI2MTIwNjIyNDQ0MVoXDTI3MTIwNjIy
NDQ0MVowJDERMA8GA1UEAwwIUlNBIExlYWYxDzANBgNVBAoMBlV0b3BpYTCBnzAN
BgkqhkiG9w0BAQEFAAOBjQAwgYkCgYEA33ea5topIeU8lgNXsfCY2u9Yhziz7b2p
NIOF66tO9i7DiSAc73mBp8zlbqsuXPxPNa5RNucpYJcxvCKWEqLFdHwatFFMxeVZ
hG2tqS1At2/rw8hf4FiYgtBh/ilrPVMuNxevhhZ833MzqWkCernsZk/O7enYmAyD
9sxd/FAZJ7ECAwEAAaMyMDAwHQYDVR0OBBYEFKORvJMfJ0EFcMFhQxOUOY7kcpZi
MA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADgYEA03Fgmsjr78qzgkOa
tUwcSFHslTC1XYHTw3o9XVRRHWL39+7MLVLCjJklYSYEG2mqae2BuTbielvT9DPe
N/YX5vXW/C8JI4F6jAUjWmmO2E9k8XgR9h1iuk9BLhj7ZodOVHD7EphennbTMoPH
IfJGmd9Z+FfKaTfg6Is+kgHAR1w=
-----END CERTIFICATE-----`;
const EC_CRL = `-----BEGIN X509 CRL-----
MIH6MIGhAgEBMAoGCCqGSM49BAMCMDwxCzAJBgNVBAYTAkdCMRQwEgYDVQQKDAtV
dG9waWEgVGVzdDEXMBUGA1UEAwwOVXRvcGlhIFRlc3QgQ0EXDTI2MTIwNjIyNDQ0
MVoXDTI3MDEwNTIyNDQ0MVowIzAhAgIKCxcNMjQwMTAxMDAwMDAwWjAMMAoGA1Ud
FQQDCgEBoA8wDTALBgNVHRQEBAICEAAwCgYIKoZIzj0EAwIDSAAwRQIgUA47cNg6
ehNJVFiNou3FOtRf1tBMQrtHI1IWwuPoB4oCIQDXInEmLLG6gVUpYlfvQpZ0Wtxh
mwSvqfB1XV4aNUvPdQ==
-----END X509 CRL-----`;
const EC_PUB = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE4+0MZhzF/f4Dh6IaSiBcTQtzTKRz
WeESGBCcTz6xxz4Vgqe6kdRVpqycbuPb3goOT7C31l3VmhUAi4ecrFoE1A==
-----END PUBLIC KEY-----`;
const EC_SEC1 = `-----BEGIN EC PRIVATE KEY-----
MHcCAQEEIDEoX+6juwBtOtnrlHt8EnDgnwLCOuiVpg5HJL4QokHQoAoGCCqGSM49
AwEHoUQDQgAE4+0MZhzF/f4Dh6IaSiBcTQtzTKRzWeESGBCcTz6xxz4Vgqe6kdRV
pqycbuPb3goOT7C31l3VmhUAi4ecrFoE1A==
-----END EC PRIVATE KEY-----`;
const ED_KEY = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIB24WO5ZBi/lx/jteRVoqrLZKLVKeFEMvM8yhlAEnsqU
-----END PRIVATE KEY-----`;
const RSA_PUB = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDfd5rm2ikh5TyWA1ex8Jja71iH
OLPtvak0g4Xrq072LsOJIBzveYGnzOVuqy5c/E81rlE25ylglzG8IpYSosV0fBq0
UUzF5VmEba2pLUC3b+vDyF/gWJiC0GH+KWs9Uy43F6+GFnzfczOpaQJ6uexmT87t
6diYDIP2zF38UBknsQIDAQAB
-----END PUBLIC KEY-----`;
const SIGNED_PDF = "JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbXS9Db3VudCAwPj5lbmRvYmoKMyAwIG9iajw8L1R5cGUvU2lnL0ZpbHRlci9BZG9iZS5QUEtMaXRlL1N1YkZpbHRlci9hZGJlLnBrY3M3LmRldGFjaGVkL05hbWUoVXRvcGlhIFNpZ25lcikvQnl0ZVJhbmdlWzAwMDAwMDAwMDAgMDAwMDAwMDI0OSAwMDAwMDAxODkxIDAwMDAwMDAwMzhdL0NvbnRlbnRzPDMwODIwMzI5MDYwOTJhODY0ODg2ZjcwZDAxMDcwMmEwODIwMzFhMzA4MjAzMTYwMjAxMDEzMTBkMzAwYjA2MDk2MDg2NDgwMTY1MDMwNDAyMDEzMDBiMDYwOTJhODY0ODg2ZjcwZDAxMDcwMWEwODIwMWQ2MzA4MjAxZDIzMDgyMDE3OWEwMDMwMjAxMDIwMjAyMTIzNDMwMGEwNjA4MmE4NjQ4Y2UzZDA0MDMwMjMwM2MzMTBiMzAwOTA2MDM1NTA0MDYxMzAyNDc0MjMxMTQzMDEyMDYwMzU1MDQwYTBjMGI1NTc0NmY3MDY5NjEyMDU0NjU3Mzc0MzExNzMwMTUwNjAzNTUwNDAzMGMwZTU1NzQ2ZjcwNjk2MTIwNTQ2NTczNzQyMDQzNDEzMDFlMTcwZDMyMzYzMTMyMzAzNjMyMzIzNDM0MzQzMTVhMTcwZDMzMzYzMTMyMzAzMzMyMzIzNDM0MzQzMTVhMzAzYzMxMGIzMDA5MDYwMzU1MDQwNjEzMDI0NzQyMzExNDMwMTIwNjAzNTUwNDBhMGMwYjU1NzQ2ZjcwNjk2MTIwNTQ2NTczNzQzMTE3MzAxNTA2MDM1NTA0MDMwYzBlNTU3NDZmNzA2OTYxMjA1NDY1NzM3NDIwNDM0MTMwNTkzMDEzMDYwNzJhODY0OGNlM2QwMjAxMDYwODJhODY0OGNlM2QwMzAxMDcwMzQyMDAwNGUzZWQwYzY2MWNjNWZkZmUwMzg3YTIxYTRhMjA1YzRkMGI3MzRjYTQ3MzU5ZTExMjE4MTA5YzRmM2ViMWM3M2UxNTgyYTdiYTkxZDQ1NWE2YWM5YzZlZTNkYmRlMGEwZTRmYjBiN2Q2NWRkNTlhMTUwMDhiODc5Y2FjNWEwNGQ0YTM2YjMwNjkzMDFkMDYwMzU1MWQwZTA0MTYwNDE0MjM1MmRhY2FjNDEyMjQzY2IxNzBjMjljNWYxZjZmNzkzMWY3YTY1YTMwMjcwNjAzNTUxZDExMDQyMDMwMWU4MjBiNjU3ODYxNmQ3MDZjNjUyZTYzNmY2ZDgyMGY3Nzc3NzcyZTY1Nzg2MTZkNzA2YzY1MmU2MzZmNmQzMDBlMDYwMzU1MWQwZjAxMDFmZjA0MDQwMzAyMDE4NjMwMGYwNjAzNTUxZDEzMDEwMWZmMDQwNTMwMDMwMTAxZmYzMDBhMDYwODJhODY0OGNlM2QwNDAzMDIwMzQ3MDAzMDQ0MDIyMDE4ODE5NTEwZmIwNWI0YmEyNjQ3MGExNzI2ODFiNTU0NWRkODMxMDRkZTY4YjNhMzY1YzAxY2UzYTNhMGQzYTMwMjIwNGI2ZmQxZWVlMTJjOTU5YTczMTE3M2UxM2EyZDliODcwOWJlMjk4MWYwMzI4NTZlZWFjOGVlOTFiZGU4NGQ3NzMxODIwMTE5MzA4MjAxMTUwMjAxMDEzMDQyMzAzYzMxMGIzMDA5MDYwMzU1MDQwNjEzMDI0NzQyMzExNDMwMTIwNjAzNTUwNDBhMGMwYjU1NzQ2ZjcwNjk2MTIwNTQ2NTczNzQzMTE3MzAxNTA2MDM1NTA0MDMwYzBlNTU3NDZmNzA2OTYxMjA1NDY1NzM3NDIwNDM0MTAyMDIxMjM0MzAwYjA2MDk2MDg2NDgwMTY1MDMwNDAyMDFhMDY5MzAxODA2MDkyYTg2NDg4NmY3MGQwMTA5MDMzMTBiMDYwOTJhODY0ODg2ZjcwZDAxMDcwMTMwMWMwNjA5MmE4NjQ4ODZmNzBkMDEwOTA1MzEwZjE3MGQzMjM2MzEzMjMwMzYzMjMyMzQzNjM1Mzc1YTMwMmYwNjA5MmE4NjQ4ODZmNzBkMDEwOTA0MzEyMjA0MjBiMzg5YjIyY2Q5YWIyMWNiNTljMjYwYzk1ZGZlOGQ4MDE3ODUzZjE1MzZlODU1NWE5OGIzZThjNTI5OGNlMzkwMzAwYTA2MDgyYTg2NDhjZTNkMDQwMzAyMDQ0ODMwNDYwMjIxMDBhYzI2OTAzNGZiOTE5MmMxYjUyYjZhZTU2M2RjYzEwZDU3ZTA2MDFmZDA2MjNkYmQ0ODQ3ZGFlNjc2OGVjYWI4MDIyMTAwZTVlMzM3ZGM3NGNiYzAzZDBmMzU4MGY3NWMzNzE4ZTQxMDRkMWIzNjYxYzJlZTRhYjEwNzdkMTdkYmNhYTNhOTAwMDAwMDAwMDAwMDAwPj4+ZW5kb2JqCnRyYWlsZXI8PC9Sb290IDEgMCBSPj4KJSVFT0YK";

const pdfFile = (tamper = false) => { const d = unb64(SIGNED_PDF); if (tamper) d[d.indexOf(0x28) + 1] ^= 1; return { name: "signed.pdf", mime: "application/pdf", data: d } as Bytes; };
const pemOrDerIn = [{ name: "input", kind: "long" as const }, { name: "inputFormat", label: "Input format", kind: "choice" as const, options: ["Auto", "PEM", "Hex", "Base64"], value: "Auto" }];
export const tools: Tool[] = [
  mk({
    id: "hex-to-object-identifier", name: "Hex to Object Identifier", summary: "Decode DER-encoded OID bytes (hex) to dotted notation.", group: "encode",
    in: [{ name: "input", label: "Hex", kind: "long" }],
    run: (i) => String(i.input).split(/\n/).map((l) => l.trim()).filter(Boolean).map((l) => { let b = unhex(l.replace(/0x/gi, "")); if (b[0] === 6 && b[1] === b.length - 2) b = b.subarray(2); return oidDecode(b); }).join("\n"),
    tests: [[{ input: "2a864886f70d" }, "1.2.840.113549"], [{ input: "06092a864886f70d010101" }, "1.2.840.113549.1.1.1"], [{ input: "883703" }, "2.999.3"]],
  }),
  mk({
    id: "object-identifier-to-hex", name: "Object Identifier to Hex", summary: "Encode a dotted OID as DER bytes (hex).", group: "encode",
    in: [{ name: "input", label: "OID", kind: "long" }, { name: "tag", label: "Include DER tag and length", kind: "bool", value: false }],
    run: (i) => String(i.input).split(/\n/).map((l) => l.trim()).filter(Boolean).map((l) => hex(i.tag ? derOid(l) : oidEncode(l))).join("\n"),
    tests: [[{ input: "1.2.840.113549" }, "2a864886f70d"], [{ input: "2.999.3", tag: true }, "0603883703"]],
  }),
  mk({
    id: "hex-to-pem", name: "Hex to PEM", summary: "Wrap hex DER bytes as a PEM block with the label you choose.", group: "encode",
    in: [{ name: "input", label: "Hex", kind: "long" }, { name: "label", value: "CERTIFICATE" }],
    run: (i) => toPem(String(i.label).trim().toUpperCase(), unhex(String(i.input).replace(/[^0-9a-f]/gi, ""))),
    tests: [[{ input: hex(pemBlocks(EC_PUB)[0].der), label: "PUBLIC KEY" }, EC_PUB], [{ input: "0102" }, "-----BEGIN CERTIFICATE-----\nAQI=\n-----END CERTIFICATE-----"]],
  }),
  mk({
    id: "pemto-hex", name: "PEM to Hex", summary: "Decode PEM blocks to hex DER bytes (one line per block).", group: "encode",
    in: [{ name: "input", label: "PEM", kind: "long" }],
    run: (i) => pemBlocks(String(i.input)).map((b) => hex(b.der)).join("\n") || (() => { throw new UserError("No PEM block found"); })(),
    tests: [[{ input: "-----BEGIN X-----\nAQI=\n-----END X-----\n-----BEGIN Y-----\n/w==\n-----END Y-----" }, "0102\nff"], [{ input: EC_PUB }, (o) => String(o).startsWith("3059301306072a8648ce3d020106082a8648ce3d030107034200")]],
  }),
  mk({
    id: "parse-asn1-hex-string", name: "Parse ASN.1 Hex String", summary: "Show the ASN.1 structure of DER/BER data as an indented tree with decoded values.", group: "data",
    in: [...pemOrDerIn, { name: "start", label: "Start offset (bytes)", kind: "number", value: 0 }],
    run: (i) => { const d = derFrom(String(i.input), String(i.inputFormat))[0]; return dump(parseDer(d.subarray(Number(i.start) || 0))); },
    tests: [[{ input: "300602010102010a" }, "SEQUENCE\n  INTEGER 1\n  INTEGER 10"],
      [{ input: EC_PUB }, "SEQUENCE\n  SEQUENCE\n    OBJECT IDENTIFIER 1.2.840.10045.2.1 (ecPublicKey)\n    OBJECT IDENTIFIER 1.2.840.10045.3.1.7 (prime256v1 (P-256))\n  BIT STRING unused bits 0: 04e3ed0c661cc5fdfe0387a21a4a205c4d0b734ca47359e11218109c4f3eb1c73e1582a7ba91d455a6ac9c6ee3dbde0a0e4fb0b7d65dd59a15008b879cac5a04d4"],
      [{ input: "3080020105 0000", inputFormat: "Hex" }, "SEQUENCE\n  INTEGER 5"]],
  }),
  mk({
    id: "jwkto-pem", name: "JWK to PEM", summary: "Convert RSA, EC or OKP JSON Web Keys (public or private) to PEM.", group: "crypto",
    in: [{ name: "input", label: "JWK or JWK set (JSON)", kind: "long" }],
    run: async (i) => { const j = JSON.parse(String(i.input)); return (await Promise.all((Array.isArray(j.keys) ? j.keys : Array.isArray(j) ? j : [j]).map(jwkToPem))).map((p) => p.trim()).join("\n"); },
    tests: [
      [{ input: '{"kty":"EC","x":"4-0MZhzF_f4Dh6IaSiBcTQtzTKRzWeESGBCcTz6xxz4","y":"FYKnupHUVaasnG7j294KDk-wt9Zd1ZoVAIuHnKxaBNQ","crv":"P-256"}' }, EC_PUB],
      [{ input: '{"kty":"OKP","crv":"Ed25519","x":"JRgElhGfngxgyYfmjPemhAefvRGMkap5Vw6EBNkJ9Os","d":"HbhY7lkGL-XH-O15FWiqstkotUp4UQy8zzKGUASeypQ"}' }, ED_KEY],
      [{ input: JSON.stringify({ keys: [{ kty: "RSA", n: "33ea5topIeU8lgNXsfCY2u9Yhziz7b2pNIOF66tO9i7DiSAc73mBp8zlbqsuXPxPNa5RNucpYJcxvCKWEqLFdHwatFFMxeVZhG2tqS1At2_rw8hf4FiYgtBh_ilrPVMuNxevhhZ833MzqWkCernsZk_O7enYmAyD9sxd_FAZJ7E", e: "AQAB" }] }) }, RSA_PUB],
    ],
  }),
  mk({
    id: "pemto-jwk", name: "PEM to JWK", summary: "Convert PEM keys (SPKI, PKCS#8, PKCS#1, SEC1) or a certificate's key to JSON Web Keys.", group: "crypto",
    in: [{ name: "input", label: "PEM", kind: "long" }],
    run: async (i) => { const keys = await Promise.all(pemBlocks(String(i.input)).map((b) => pemToJwk(b.label, b.der))); if (!keys.length) throw new UserError("No PEM block found"); return keys.length === 1 ? keys[0] : { keys }; },
    tests: [
      [{ input: EC_SEC1 }, { kty: "EC", crv: "P-256", x: "4-0MZhzF_f4Dh6IaSiBcTQtzTKRzWeESGBCcTz6xxz4", y: "FYKnupHUVaasnG7j294KDk-wt9Zd1ZoVAIuHnKxaBNQ", d: "MShf7qO7AG062euUe3wScOCfAsI66JWmDkckvhCiQdA" }],
      [{ input: ED_KEY }, { kty: "OKP", crv: "Ed25519", d: "HbhY7lkGL-XH-O15FWiqstkotUp4UQy8zzKGUASeypQ", x: "JRgElhGfngxgyYfmjPemhAefvRGMkap5Vw6EBNkJ9Os" }],
      [{ input: RSA_CERT + "\n" + EC_CERT }, (o) => (o as { keys: { kty: string }[] }).keys.map((k) => k.kty).join() === "RSA,EC"],
    ],
  }),
  mk({
    id: "parse-x509-certificate-bundles", name: "Parse X.509 Certificate Bundles", summary: "Decode every certificate in a PEM bundle (or one DER certificate): names, validity, key, extensions, fingerprints.", group: "crypto",
    in: pemOrDerIn,
    run: (i) => cc(ParseX509CertificateBundles, derFrom(String(i.input), String(i.inputFormat)).map((d) => toPem("CERTIFICATE", d)).join("\n")),
    tests: [
      [{ input: EC_CERT }, (o) => ["Version:          3", "Serial number:    4660 (0x1234)", "Algorithm ID:     SHA256withECDSA", "Subject\n  C  = GB\n  O  = Utopia Test\n  CN = Utopia Test CA", "dns: example.com\n    dns: www.example.com", "keyUsage CRITICAL:\n    digitalSignature,keyCertSign,cRLSign", "basicConstraints CRITICAL:\n    cA=true", "Not After:      03/12/2036 22:44:41", "SHA256:         4522ab988b22f2225dd48d8978380d2a587b9f157f7bfa23b2ad16e78b19547b"].every((s) => String(o).includes(s))],
      [{ input: EC_CERT + "\n" + RSA_CERT }, (o) => String(o).includes("Certificate 2:") && String(o).includes("Length:         1024 bits") && String(o).includes("Exponent:       65537") && String(o).includes("Subject\n  CN = RSA Leaf\n  O  = Utopia")],
    ],
  }),
  mk({
    id: "parse-x509-crl", name: "Parse X.509 CRL", summary: "Decode a certificate revocation list: issuer, update times, revoked serials and reasons.", group: "crypto",
    in: pemOrDerIn,
    run: async (i) => (await Promise.all(derFrom(String(i.input), String(i.inputFormat)).map((d) => cc(ParseX509CRL, toPem("X509 CRL", d))))).join("\n\n"),
    tests: [
      [{ input: EC_CRL }, (o) => ["Version: 2", "CN = Utopia Test CA", "X509v3 CRL Number:\n        \t1000", "Serial Number: 0A0B\n        Revocation Date: Mon, 01 Jan 2024 00:00:00 GMT", "Key Compromise"].every((s) => String(o).includes(s))],
      [{ input: hex(pemBlocks(EC_CRL)[0].der), inputFormat: "Hex" }, (o) => String(o).includes("Next Update: Tue, 05 Jan 2027 22:44:41 GMT")],
    ],
  }),
  mk({
    id: "pdf-signature-checker", name: "PDF Signature Checker", summary: "Check a PDF's digital signatures: who signed, when, whether the document was changed and whether the signature verifies.", group: "pdf",
    in: [{ name: "pdf", label: "PDF", kind: "file", accept: "application/pdf" }],
    run: (i) => { if (!isBytes(i.pdf)) throw new UserError("Choose a PDF first"); return pdfSignatures(i.pdf.data); },
    tests: [
      [{ pdf: pdfFile() }, (o) => { const s = (o as Record<string, unknown>[])[0]; return s.documentIntact === true && s.signatureValid === true && s.coversWholeFile === true && s.signer === "C=GB, O=Utopia Test, CN=Utopia Test CA" && s.digest === "sha256"; }],
      [{ pdf: pdfFile(true) }, (o) => (o as Record<string, unknown>[])[0].documentIntact === false],
    ],
  }),
];
