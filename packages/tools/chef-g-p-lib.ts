import { UserError } from "@utopia/util/say";
import ipaddr from "ipaddr.js";
import { b64, hex, tool, unb64, unhex, utf8, str, type Field, type Inputs, type Tool } from "./kit";

// Shared helpers for the chef-g-p tool files.

/** A tool whose run() sees every input's default filled in (tests and forms may leave some out). */
export const mk = (t: Tool): Tool => {
  const defaults = Object.fromEntries(t.in.filter((f) => f.value !== undefined).map((f) => [f.name, f.value]));
  return tool({ ...t, run: (i: Inputs) => t.run({ ...defaults, ...Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined && v !== null)) }) });
};

export const FORMATS = ["UTF-8", "Hex", "Base64", "Latin1"];
export const OUTS = ["Hex", "Base64", "UTF-8", "Latin1"];
/** Standard "data in" fields: text plus how to read it. */
export const dataIn = (fmt = "UTF-8", name = "input"): Field[] => [{ name, kind: "long" }, { name: `${name}Format`, label: "Input format", kind: "choice", options: FORMATS, value: fmt }];
export const fmtIn = (name = "outputFormat", v = "Hex", label = "Output format"): Field => ({ name, label, kind: "choice", options: OUTS, value: v });

export const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
export const unlatin1 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return s; };
export const decode = (s: unknown, fmt: string): Uint8Array => {
  const t = String(s ?? "");
  if (fmt === "Hex") return unhex(t.replace(/0x/gi, ""));
  if (fmt === "Base64") return unb64(t.replace(/-/g, "+").replace(/_/g, "/"));
  if (fmt === "Latin1") return latin1(t);
  return utf8(t);
};
export const encode = (b: Uint8Array, fmt: string): string => (fmt === "Base64" ? b64(b) : fmt === "UTF-8" ? str(b) : fmt === "Latin1" ? unlatin1(b) : hex(b));
export const inBytes = (i: Inputs, name = "input") => decode(i[name], i[`${name}Format`] ?? "UTF-8");

export const concat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) (o.set(x, p), (p += x.length)); return o; };
export const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));

// BigInt helpers.
export const big = (b: Uint8Array) => (b.length ? BigInt("0x" + hex(b)) : 0n);
export const bigBytes = (n: bigint, len?: number) => { let h = n.toString(16); if (h.length % 2) h = "0" + h; const b = unhex(h); if (len === undefined) return b; const o = new Uint8Array(len); o.set(b.slice(-len), Math.max(0, len - b.length)); return o; };
export const mod = (a: bigint, m: bigint) => ((a % m) + m) % m;
export const modpow = (b: bigint, e: bigint, m: bigint) => { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; };
export const modinv = (a: bigint, m: bigint) => {
  let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n];
  while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; }
  if (r0 !== 1n) throw new UserError("No inverse: the numbers are not coprime");
  return mod(s0, m);
};
export const parseBig = (s: unknown) => { const t = String(s ?? "").trim().replace(/_/g, ""); if (!/^-?(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+)$/i.test(t)) throw new UserError("Not an integer: {a0}", { a0: t }); return t.startsWith("-") ? -BigInt(t.slice(1)) : BigInt(t); };  // error-ok: a regex test or fixed label, not an error message

// IPv4 / IPv6 (ipaddr.js), as numbers.
const bad = (v: string, s: string) => new Error(`Not an ${v} address: ${s}`);
export const ip4 = (s: string) => { if (!ipaddr.IPv4.isValidFourPartDecimal(s.trim())) throw bad("IPv4", s); return ipaddr.IPv4.parse(s.trim()).octets.reduce((n, x) => n * 256 + x, 0); };
export const ip4s = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
export const ip6 = (s: string): bigint => { const t = s.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, ""); if (!ipaddr.IPv6.isValid(t)) throw bad("IPv6", s); return big(Uint8Array.from(ipaddr.IPv6.parse(t).toByteArray())); };
const v6 = (n: bigint) => ipaddr.fromByteArray(Array.from(bigBytes(n, 16))) as ipaddr.IPv6;
export const ip6full = (n: bigint) => n.toString(16).padStart(32, "0").match(/.{4}/g)!.join(":");
/** RFC 5952 short form. */
export const ip6s = (n: bigint) => v6(n).toRFC5952String();
