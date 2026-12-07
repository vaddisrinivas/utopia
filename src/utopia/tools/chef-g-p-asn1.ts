import { p256, p384, p521 } from "@noble/curves/nist.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { md5, sha1 } from "@noble/hashes/legacy.js";
import { sha224, sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { b64, hex, isBytes, str, unb64, unhex, type Bytes, type Tool } from "./kit";
import { big, bigBytes, concat, mk, modpow } from "./chef-g-p-lib";

// ASN.1 / DER: parsing, OIDs, PEM, JWK, X.509 certificates and CRLs, PDF signatures.

// ---------- DER parsing ----------
export type Node = { cls: number; cons: boolean; tag: number; start: number; hl: number; len: number; v: Uint8Array; der: Uint8Array; kids?: Node[] };
export function parseDer(b: Uint8Array, off = 0, end = b.length, depth = 0): Node[] {
  const out: Node[] = [];
  while (off < end) {
    if (depth && b[off] === 0 && b[off + 1] === 0) break; // end-of-contents for indefinite lengths
    const start = off, t = b[off++];
    let tag = t & 31;
    if (tag === 31) { tag = 0; let x; do { x = b[off++]; tag = tag * 128 + (x & 127); } while (x & 128); }
    if (off >= end + 1) throw new Error(`Truncated DER at offset ${start}`);
    let len = b[off++], indef = false;
    if (len === 0x80) indef = true;
    else if (len & 0x80) { const n = len & 0x7f; if (n > 6) throw new Error(`Length too long at offset ${start}`); len = 0; for (let k = 0; k < n; k++) len = len * 256 + b[off++]; }
    const hl = off - start, cons = !!(t & 0x20);
    let kids: Node[] | undefined, vend: number;
    if (indef) {
      if (!cons) throw new Error(`Indefinite length on a primitive at offset ${start}`);
      kids = parseDer(b, off, end, depth + 1);
      vend = kids.length ? kids[kids.length - 1].start + kids[kids.length - 1].hl + kids[kids.length - 1].len : off;
      len = vend - off; vend += 2;
    } else {
      vend = off + len;
      if (vend > end) throw new Error(`Length ${len} at offset ${start} runs past the end of the data`);
      if (cons) kids = parseDer(b, off, vend, depth + 1);
    }
    out.push({ cls: t >> 6, cons, tag, start, hl, len, v: b.subarray(off, off + len), der: b.subarray(start, vend), kids });
    off = vend;
  }
  return out;
}
export const der1 = (b: Uint8Array) => { const n = parseDer(b); if (!n.length) throw new Error("No ASN.1 data"); return n[0]; };
const isU = (n: Node | undefined, tag: number) => !!n && n.cls === 0 && n.tag === tag;
const ctx = (n: Node | undefined, tag: number) => !!n && n.cls === 2 && n.tag === tag;

// ---------- OIDs ----------
export const oidDecode = (b: Uint8Array) => {
  const parts: bigint[] = []; let v = 0n;
  for (const x of b) { v = (v << 7n) | BigInt(x & 127); if (!(x & 128)) (parts.push(v), (v = 0n)); }
  if (!parts.length) throw new Error("Empty OID");
  const f = parts[0], first = f < 40n ? [0n, f] : f < 80n ? [1n, f - 40n] : [2n, f - 80n];
  return [...first, ...parts.slice(1)].join(".");
};
export const oidEncode = (s: string) => {
  const p = s.trim().split(".").map((x) => { if (!/^\d+$/.test(x)) throw new Error(`Not an OID: ${s}`); return BigInt(x); });
  if (p.length < 2 || p[0] > 2n || (p[0] < 2n && p[1] > 39n)) throw new Error(`Not a valid OID: ${s}`);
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
const NULL = Uint8Array.of(5, 0);
const bitStr = (b: Uint8Array) => tlv(3, Uint8Array.of(0), b);
const octet = (b: Uint8Array) => tlv(4, b);

// ---------- PEM ----------
export const pemBlocks = (s: string) => [...s.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g)].map((m) => ({ label: m[1], der: unb64(m[2].replace(/^[\w-]+:.*$/gm, "")) }));
export const toPem = (label: string, der: Uint8Array) => `-----BEGIN ${label}-----\n${b64(der).match(/.{1,64}/g)!.join("\n")}\n-----END ${label}-----`;
/** DER from PEM text, hex or base64. */
const derFrom = (s: string, fmt: string): Uint8Array[] => {
  if (fmt === "PEM" || (fmt === "Auto" && s.includes("-----BEGIN"))) { const b = pemBlocks(s); if (!b.length) throw new Error("No PEM block found"); return b.map((x) => x.der); }
  if (fmt === "Hex" || (fmt === "Auto" && /^[\s0-9a-f:]+$/i.test(s))) return [unhex(s.replace(/[^0-9a-f]/gi, ""))];
  return [unb64(s)];
};

// ---------- JWK ----------
const b64u = (b: Uint8Array) => b64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => unb64(String(s ?? "").replace(/-/g, "+").replace(/_/g, "/"));
const CRV: Record<string, [string, number]> = { "P-256": ["1.2.840.10045.3.1.7", 32], "P-384": ["1.3.132.0.34", 48], "P-521": ["1.3.132.0.35", 66], secp256k1: ["1.3.132.0.10", 32] };
const OKP: Record<string, string> = { Ed25519: "1.3.101.112", X25519: "1.3.101.110", Ed448: "1.3.101.113", X448: "1.3.101.111" };
const fixed = (b: Uint8Array, n: number) => bigBytes(big(b), n);
export function jwkToPem(j: Record<string, string>) {
  const B = (k: string) => { if (!j[k]) throw new Error(`JWK is missing "${k}"`); return unb64u(j[k]); };
  if (j.kty === "RSA") {
    const alg = seq(derOid("1.2.840.113549.1.1.1"), NULL);
    if (j.d) return toPem("PRIVATE KEY", seq(derInt(Uint8Array.of(0)), alg, octet(seq(...[Uint8Array.of(0), ...["n", "e", "d", "p", "q", "dp", "dq", "qi"].map(B)].map(derInt)))));
    return toPem("PUBLIC KEY", seq(alg, bitStr(seq(derInt(B("n")), derInt(B("e"))))));
  }
  if (j.kty === "EC") {
    const c = CRV[j.crv]; if (!c) throw new Error(`Unsupported curve ${j.crv}`);
    const pub = concat(Uint8Array.of(4), fixed(B("x"), c[1]), fixed(B("y"), c[1])), alg = seq(derOid("1.2.840.10045.2.1"), derOid(c[0]));
    if (j.d) return toPem("PRIVATE KEY", seq(derInt(Uint8Array.of(0)), alg, octet(seq(derInt(Uint8Array.of(1)), octet(fixed(B("d"), c[1])), tlv(0xa1, bitStr(pub))))));
    return toPem("PUBLIC KEY", seq(alg, bitStr(pub)));
  }
  if (j.kty === "OKP") {
    const o = OKP[j.crv]; if (!o) throw new Error(`Unsupported curve ${j.crv}`);
    if (j.d) return toPem("PRIVATE KEY", seq(derInt(Uint8Array.of(0)), seq(derOid(o)), octet(octet(B("d")))));
    return toPem("PUBLIC KEY", seq(seq(derOid(o)), bitStr(B("x"))));
  }
  throw new Error(`Unsupported key type ${j.kty}`);
}
const ints = (n: Node) => n.kids!.filter((k) => isU(k, 2)).map((k) => { let v = k.v; while (v.length > 1 && v[0] === 0) v = v.subarray(1); return v; });
const curveName = (oid: string) => Object.entries(CRV).find(([, [o]]) => o === oid)?.[0];
const spkiJwk = (spki: Node): Record<string, string> => {
  const algo = oidDecode(spki.kids![0].kids![0].v), key = spki.kids![1].v.subarray(1);
  if (algo === "1.2.840.113549.1.1.1") { const [n, e] = ints(der1(key)); return { kty: "RSA", n: b64u(n), e: b64u(e) }; }
  if (algo === "1.2.840.10045.2.1") { const crv = curveName(oidDecode(spki.kids![0].kids![1].v)); if (!crv) throw new Error("Unsupported EC curve"); const l = (key.length - 1) / 2; return { kty: "EC", crv, x: b64u(key.subarray(1, 1 + l)), y: b64u(key.subarray(1 + l)) }; }
  const okp = Object.entries(OKP).find(([, o]) => o === algo)?.[0]; if (okp) return { kty: "OKP", crv: okp, x: b64u(key) };
  throw new Error(`Unsupported key algorithm ${oidName(algo)}`);
};
const rsaPriv = (n: Node) => { const [, nn, e, d, p, q, dp, dq, qi] = ints(n); return { kty: "RSA", n: b64u(nn), e: b64u(e), d: b64u(d), p: b64u(p), q: b64u(q), dp: b64u(dp), dq: b64u(dq), qi: b64u(qi) }; };
const ecPriv = (n: Node, crvOid?: string) => {
  const d = n.kids![1].v, params = n.kids!.find((k) => ctx(k, 0)), pub = n.kids!.find((k) => ctx(k, 1));
  const crv = curveName(crvOid ?? oidDecode(params!.kids![0].v)); if (!crv) throw new Error("Unsupported EC curve");
  const l = CRV[crv][1], o: Record<string, string> = { kty: "EC", crv };
  if (pub) { const p = pub.kids![0].v.subarray(1); o.x = b64u(p.subarray(1, 1 + l)); o.y = b64u(p.subarray(1 + l)); }
  o.d = b64u(fixed(d, l));
  return o;
};
export function pemToJwk(label: string, d: Uint8Array): Record<string, string> {
  const n = der1(d);
  if (label === "CERTIFICATE") return spkiJwk(n.kids![0].kids!.find((k, i) => i > 0 && isU(k, 16) && isU(k.kids?.[0], 16) && isU(k.kids?.[1], 3))!);
  if (label === "PUBLIC KEY") return spkiJwk(n);
  if (label === "RSA PUBLIC KEY") { const [nn, e] = ints(n); return { kty: "RSA", n: b64u(nn), e: b64u(e) }; }
  if (label === "RSA PRIVATE KEY") return rsaPriv(n);
  if (label === "EC PRIVATE KEY") return ecPriv(n);
  if (label === "PRIVATE KEY") {
    const algo = oidDecode(n.kids![1].kids![0].v), inner = der1(n.kids![2].v);
    if (algo === "1.2.840.113549.1.1.1") return rsaPriv(inner);
    if (algo === "1.2.840.10045.2.1") return ecPriv(inner, oidDecode(n.kids![1].kids![1].v));
    const okp = Object.entries(OKP).find(([, o]) => o === algo)?.[0];
    if (okp) { const j: Record<string, string> = { kty: "OKP", crv: okp, d: b64u(inner.v) }; if (okp === "Ed25519") j.x = b64u(ed25519.getPublicKey(inner.v)); return j; }
    throw new Error(`Unsupported key algorithm ${oidName(algo)}`);
  }
  throw new Error(`Unsupported PEM type "${label}"`);
}

// ---------- X.509 ----------
const dn = (n: Node) => n.kids!.map((set) => set.kids!.map((a) => `${OIDS[oidDecode(a.kids![0].v)] ?? oidDecode(a.kids![0].v)}=${strVal(a.kids![1])}`).join("+")).join(", ");
const algOf = (n: Node) => OIDS[oidDecode(n.kids![0].v)] ?? oidDecode(n.kids![0].v);
const colon = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(":").toUpperCase();
const KU = ["digitalSignature", "nonRepudiation", "keyEncipherment", "dataEncipherment", "keyAgreement", "keyCertSign", "cRLSign", "encipherOnly", "decipherOnly"];
const REASONS = ["unspecified", "keyCompromise", "cACompromise", "affiliationChanged", "superseded", "cessationOfOperation", "certificateHold", "", "removeFromCRL", "privilegeWithdrawn", "aACompromise"];
const generalName = (g: Node) => g.tag === 2 ? `DNS:${str(g.v)}` : g.tag === 1 ? `email:${str(g.v)}` : g.tag === 6 ? `URI:${str(g.v)}` : g.tag === 7 ? `IP:${g.v.length === 4 ? Array.from(g.v).join(".") : colon(g.v)}` : g.tag === 4 ? `DirName:${dn(g.kids![0])}` : `[${g.tag}] ${hex(g.v)}`;
function extension(e: Node) {
  const oid = oidDecode(e.kids![0].v), crit = isU(e.kids![1], 1) && e.kids![1].v[0] !== 0, val = e.kids![e.kids!.length - 1].v;
  let text: string;
  try {
    const v = der1(val);
    switch (oid) {
      case "2.5.29.17": case "2.5.29.18": text = v.kids!.map(generalName).join(", "); break;
      case "2.5.29.15": { const bits = v.v.subarray(1); text = KU.filter((_, i) => (bits[i >> 3] >> (7 - (i & 7))) & 1).join(", "); break; }
      case "2.5.29.19": text = `CA:${v.kids?.[0] && isU(v.kids[0], 1) && v.kids[0].v[0] ? "TRUE" : "FALSE"}${v.kids?.find((k) => isU(k, 2)) ? `, pathlen:${intStr(v.kids.find((k) => isU(k, 2))!.v)}` : ""}`; break;
      case "2.5.29.37": text = v.kids!.map((k) => OIDS[oidDecode(k.v)] ?? oidDecode(k.v)).join(", "); break;
      case "2.5.29.14": text = colon(v.v); break;
      case "2.5.29.35": text = v.kids!.filter((k) => ctx(k, 0)).map((k) => `keyid:${colon(k.v)}`).join(", ") || "(issuer/serial form)"; break;
      case "2.5.29.20": text = intStr(v.v); break;
      case "2.5.29.21": text = REASONS[v.v[0]] ?? String(v.v[0]); break;
      case "2.5.29.31": text = v.kids!.flatMap((dp) => dp.kids?.[0]?.kids?.[0]?.kids?.map(generalName) ?? []).join(", "); break;
      case "1.3.6.1.5.5.7.1.1": text = v.kids!.map((a) => `${OIDS[oidDecode(a.kids![0].v)] ?? oidDecode(a.kids![0].v)} - ${generalName(a.kids![1])}`).join(", "); break;
      case "2.5.29.32": text = v.kids!.map((p) => oidName(oidDecode(p.kids![0].v))).join(", "); break;
      default: text = hex(val);
    }
  } catch { text = hex(val); }
  return `${OIDS[oid] ?? oid}${crit ? " (critical)" : ""}: ${text}`;
}
function pubKeyInfo(spki: Node) {
  const a = oidDecode(spki.kids![0].kids![0].v), key = spki.kids![1].v.subarray(1);
  if (a === "1.2.840.113549.1.1.1") { const [n, e] = ints(der1(key)); return `RSA ${n.length * 8 - Math.clz32(n[0]) + 24} bit, exponent ${big(e)}\nModulus: ${hex(n)}`; }
  if (a === "1.2.840.10045.2.1") return `EC ${OIDS[oidDecode(spki.kids![0].kids![1].v)] ?? oidDecode(spki.kids![0].kids![1].v)}\nPoint: ${hex(key)}`;
  return `${OIDS[a] ?? a}: ${hex(key)}`;
}
export function certInfo(d: Uint8Array) {
  const c = der1(d), tbs = c.kids![0], k = tbs.kids!;
  let i = 0; const version = ctx(k[0], 0) ? Number(big(k[i++].kids![0].v)) + 1 : 1;
  const serial = k[i++], sig = k[i++], issuer = k[i++], validity = k[i++], subject = k[i++], spki = k[i++];
  const exts = k.find((x) => ctx(x, 3))?.kids?.[0]?.kids ?? [];
  return [
    `Version: ${version}`, `Serial number: ${colon(serial.v)} (${intStr(serial.v)})`, `Signature algorithm: ${algOf(sig)}`, `Issuer: ${dn(issuer)}`,
    `Not before: ${time(validity.kids![0])}`, `Not after: ${time(validity.kids![1])}`, `Subject: ${dn(subject)}`, `Public key: ${pubKeyInfo(spki)}`,
    ...(exts.length ? ["Extensions:", ...exts.map((e) => "  " + extension(e))] : []),
    `Signature: ${hex(c.kids![2].v.subarray(1))}`, `SHA-1 fingerprint: ${colon(sha1(d))}`, `SHA-256 fingerprint: ${colon(sha256(d))}`,
  ].join("\n");
}
export function crlInfo(d: Uint8Array) {
  const c = der1(d), k = c.kids![0].kids!;
  let i = 0; const version = isU(k[0], 2) ? Number(big(k[i++].v)) + 1 : 1;
  const sig = k[i++], issuer = k[i++], thisUpdate = k[i++], nextUpdate = isU(k[i], 23) || isU(k[i], 24) ? k[i++] : undefined;
  const revoked = isU(k[i], 16) ? k[i++].kids! : [], exts = k.find((x) => ctx(x, 0))?.kids?.[0]?.kids ?? [];
  return [
    `Version: ${version}`, `Signature algorithm: ${algOf(sig)}`, `Issuer: ${dn(issuer)}`, `This update: ${time(thisUpdate)}`, ...(nextUpdate ? [`Next update: ${time(nextUpdate)}`] : []),
    ...(exts.length ? ["Extensions:", ...exts.map((e) => "  " + extension(e))] : []),
    `Revoked certificates: ${revoked.length}`, ...revoked.map((r) => `  Serial ${colon(r.kids![0].v)} revoked ${time(r.kids![1])}${r.kids![2] ? "; " + r.kids![2].kids!.map(extension).join("; ") : ""}`),
    `Signature: ${hex(c.kids![2].v.subarray(1))}`,
  ].join("\n");
}

// ---------- Signatures (for PDF/CMS) ----------
const DIGESTS: Record<string, (b: Uint8Array) => Uint8Array> = { "1.3.14.3.2.26": sha1, "2.16.840.1.101.3.4.2.1": sha256, "2.16.840.1.101.3.4.2.2": sha384, "2.16.840.1.101.3.4.2.3": sha512, "2.16.840.1.101.3.4.2.4": sha224, "1.2.840.113549.2.5": md5 };
const SIG_HASH: Record<string, string> = { "1.2.840.113549.1.1.5": "1.3.14.3.2.26", "1.2.840.113549.1.1.11": "2.16.840.1.101.3.4.2.1", "1.2.840.113549.1.1.12": "2.16.840.1.101.3.4.2.2", "1.2.840.113549.1.1.13": "2.16.840.1.101.3.4.2.3", "1.2.840.10045.4.1": "1.3.14.3.2.26", "1.2.840.10045.4.3.2": "2.16.840.1.101.3.4.2.1", "1.2.840.10045.4.3.3": "2.16.840.1.101.3.4.2.2", "1.2.840.10045.4.3.4": "2.16.840.1.101.3.4.2.3" };
/** Verify a signature over data with an X.509 SubjectPublicKeyInfo. */
export function verifyWith(spki: Node, sigAlg: string, digestOid: string, data: Uint8Array, sig: Uint8Array) {
  const algo = oidDecode(spki.kids![0].kids![0].v), key = spki.kids![1].v.subarray(1), h = DIGESTS[SIG_HASH[sigAlg] ?? digestOid];
  if (!h) throw new Error(`Unsupported digest ${oidName(digestOid)}`);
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
    if (!c) throw new Error("Unsupported EC curve");
    return c.verify(sig, digest, key, { prehash: false, format: "der", lowS: false });
  }
  if (algo === "1.3.101.112") return ed25519.verify(sig, data, key);
  throw new Error(`Unsupported key algorithm ${oidName(algo)}`);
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
  if (!out.length) throw new Error("No signatures found (no /ByteRange in this PDF)");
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
    run: (i) => pemBlocks(String(i.input)).map((b) => hex(b.der)).join("\n") || (() => { throw new Error("No PEM block found"); })(),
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
    run: (i) => { const j = JSON.parse(String(i.input)); return (Array.isArray(j.keys) ? j.keys : Array.isArray(j) ? j : [j]).map(jwkToPem).join("\n"); },
    tests: [
      [{ input: '{"kty":"EC","x":"4-0MZhzF_f4Dh6IaSiBcTQtzTKRzWeESGBCcTz6xxz4","y":"FYKnupHUVaasnG7j294KDk-wt9Zd1ZoVAIuHnKxaBNQ","crv":"P-256"}' }, EC_PUB],
      [{ input: '{"kty":"OKP","crv":"Ed25519","x":"JRgElhGfngxgyYfmjPemhAefvRGMkap5Vw6EBNkJ9Os","d":"HbhY7lkGL-XH-O15FWiqstkotUp4UQy8zzKGUASeypQ"}' }, ED_KEY],
      [{ input: JSON.stringify({ keys: [{ kty: "RSA", n: "33ea5topIeU8lgNXsfCY2u9Yhziz7b2pNIOF66tO9i7DiSAc73mBp8zlbqsuXPxPNa5RNucpYJcxvCKWEqLFdHwatFFMxeVZhG2tqS1At2_rw8hf4FiYgtBh_ilrPVMuNxevhhZ833MzqWkCernsZk_O7enYmAyD9sxd_FAZJ7E", e: "AQAB" }] }) }, RSA_PUB],
    ],
  }),
  mk({
    id: "pemto-jwk", name: "PEM to JWK", summary: "Convert PEM keys (SPKI, PKCS#8, PKCS#1, SEC1) or a certificate's key to JSON Web Keys.", group: "crypto",
    in: [{ name: "input", label: "PEM", kind: "long" }],
    run: (i) => { const keys = pemBlocks(String(i.input)).map((b) => pemToJwk(b.label, b.der)); if (!keys.length) throw new Error("No PEM block found"); return keys.length === 1 ? keys[0] : { keys }; },
    tests: [
      [{ input: EC_SEC1 }, { kty: "EC", crv: "P-256", x: "4-0MZhzF_f4Dh6IaSiBcTQtzTKRzWeESGBCcTz6xxz4", y: "FYKnupHUVaasnG7j294KDk-wt9Zd1ZoVAIuHnKxaBNQ", d: "MShf7qO7AG062euUe3wScOCfAsI66JWmDkckvhCiQdA" }],
      [{ input: ED_KEY }, { kty: "OKP", crv: "Ed25519", d: "HbhY7lkGL-XH-O15FWiqstkotUp4UQy8zzKGUASeypQ", x: "JRgElhGfngxgyYfmjPemhAefvRGMkap5Vw6EBNkJ9Os" }],
      [{ input: RSA_CERT + "\n" + EC_CERT }, (o) => (o as { keys: { kty: string }[] }).keys.map((k) => k.kty).join() === "RSA,EC"],
    ],
  }),
  mk({
    id: "parse-x509-certificate-bundles", name: "Parse X.509 Certificate Bundles", summary: "Decode every certificate in a PEM bundle (or one DER certificate): names, validity, key, extensions, fingerprints.", group: "crypto",
    in: pemOrDerIn,
    run: (i) => { const certs = derFrom(String(i.input), String(i.inputFormat)); return certs.map((d, k) => (certs.length > 1 ? `Certificate ${k + 1}\n` : "") + certInfo(d)).join("\n\n"); },
    tests: [
      [{ input: EC_CERT }, (o) => ["Version: 3", "Serial number: 12:34 (4660)", "Signature algorithm: ecdsa-with-SHA256", "Subject: C=GB, O=Utopia Test, CN=Utopia Test CA", "subjectAltName: DNS:example.com, DNS:www.example.com", "keyUsage (critical): digitalSignature, keyCertSign, cRLSign", "basicConstraints (critical): CA:TRUE", "Not after: 2036-12-03 22:44:41 UTC", "SHA-256 fingerprint: 45:22:AB:98:8B:22:F2:22:5D:D4:8D:89:78:38:0D:2A:58:7B:9F:15:7F:7B:FA:23:B2:AD:16:E7:8B:19:54:7B"].every((s) => String(o).includes(s))],
      [{ input: EC_CERT + "\n" + RSA_CERT }, (o) => String(o).includes("Certificate 2") && String(o).includes("Public key: RSA 1024 bit, exponent 65537") && String(o).includes("Subject: CN=RSA Leaf, O=Utopia")],
    ],
  }),
  mk({
    id: "parse-x509-crl", name: "Parse X.509 CRL", summary: "Decode a certificate revocation list: issuer, update times, revoked serials and reasons.", group: "crypto",
    in: pemOrDerIn,
    run: (i) => derFrom(String(i.input), String(i.inputFormat)).map(crlInfo).join("\n\n"),
    tests: [
      [{ input: EC_CRL }, (o) => ["Version: 2", "Issuer: C=GB, O=Utopia Test, CN=Utopia Test CA", "cRLNumber: 4096", "Revoked certificates: 1", "Serial 0A:0B revoked 2024-01-01 00:00:00 UTC; cRLReason: keyCompromise"].every((s) => String(o).includes(s))],
      [{ input: hex(pemBlocks(EC_CRL)[0].der), inputFormat: "Hex" }, (o) => String(o).includes("Next update: 2027-01-05 22:44:41 UTC")],
    ],
  }),
  mk({
    id: "pdf-signature-checker", name: "PDF Signature Checker", summary: "Check a PDF's digital signatures: who signed, when, whether the document was changed and whether the signature verifies.", group: "pdf",
    in: [{ name: "pdf", label: "PDF", kind: "file", accept: "application/pdf" }],
    run: (i) => { if (!isBytes(i.pdf)) throw new Error("Choose a PDF first"); return pdfSignatures(i.pdf.data); },
    tests: [
      [{ pdf: pdfFile() }, (o) => { const s = (o as Record<string, unknown>[])[0]; return s.documentIntact === true && s.signatureValid === true && s.coversWholeFile === true && s.signer === "C=GB, O=Utopia Test, CN=Utopia Test CA" && s.digest === "sha256"; }],
      [{ pdf: pdfFile(true) }, (o) => (o as Record<string, unknown>[])[0].documentIntact === false],
    ],
  }),
];
