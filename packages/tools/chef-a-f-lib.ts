import { b64, hex, str, unb64, unhex, utf8, type Field, type Inputs, type Tool } from "./kit";
import { PI_HEX } from "./chef-a-f-pi";
import { args } from "./cc";

// Shared bits for the chef-a-f tools: byte input/output formats, block cipher modes, Blowfish, DES, RC4.

export const FORMATS = ["UTF-8", "Hex", "Base64", "Latin-1"];
export const latin1 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
export const decode = (s: string, f = "UTF-8") =>
  f === "Hex" ? unhex(s) : f === "Base64" ? unb64(s) : f === "Latin-1" ? Uint8Array.from(s, (c) => c.charCodeAt(0) & 255) : utf8(s);
export const encode = (b: Uint8Array, f = "Hex") => (f === "Hex" ? hex(b) : f === "Base64" ? b64(b) : f === "Latin-1" ? latin1(b) : str(b));
/** A byte input: a text box plus its format. */
export const binIn = (name = "input", value = "UTF-8", label?: string): Field[] => [
  { name, kind: "long", label }, { name: `${name}Format`, label: `${label ?? "Input"} format`, kind: "choice", options: FORMATS, value },
];
export const bin = (i: Inputs, name = "input") => decode(String(i[name] ?? ""), i[`${name}Format`] ?? "UTF-8");
export const outIn = (value = "Hex"): Field => ({ name: "output", label: "Output format", kind: "choice", options: FORMATS, value });
export const out = (b: Uint8Array, i: Inputs) => encode(b, i.output ?? "Hex");
export const concat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) (o.set(x, p), (p += x.length)); return o; };
export const xor = (a: Uint8Array, b: Uint8Array) => a.map((x, i) => x ^ b[i % b.length]);
export const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const b64url = (b: Uint8Array) => b64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64url = (s: string) => unb64(s.replace(/-/g, "+").replace(/_/g, "/"));
export const fails = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

// Block cipher modes over any block function.
export const MODES = ["CBC", "ECB", "CFB", "OFB", "CTR"];
/** Inputs every block cipher tool shares. */
export const cipherIn = (keyHint: string, ivHint: string, encrypt: boolean): Field[] => [
  { name: "key", hint: keyHint }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" },
  { name: "iv", label: "IV", hint: ivHint }, { name: "ivFormat", label: "IV format", kind: "choice", options: FORMATS, value: "Hex" },
  { name: "mode", kind: "choice", options: MODES, value: "CBC" },
  ...binIn("input", encrypt ? "UTF-8" : "Hex"), outIn(encrypt ? "Hex" : "UTF-8"),
];
export const keyOf = (i: Inputs, n = "key") => decode(String(i[n] ?? ""), i[`${n}Format`] ?? "Hex");

// ---- Pi digits (the Blowfish P-array and S-boxes); only the pi test uses them now that CyberChef runs Blowfish.
/** Pi's hex digits with BigInt (Machin's formula). Slow on Hermes, so the app uses PI_HEX (generated from this; a test checks they agree). */
export function piBig(n = 18 + 1024) {
  const B = BigInt(n * 32 + 64), one = 1n << B;
  const atan = (x: bigint) => { let t = one / x, s = t, k = 1n; const x2 = x * x; for (let sign = -1n; t; sign = -sign) { t /= x2; k += 2n; s += (sign * t) / k; } return s; };
  const frac = 16n * atan(5n) - 4n * atan(239n) - 3n * one;
  return Uint32Array.from({ length: n }, (_, i) => Number((frac >> (B - 32n * BigInt(i + 1))) & 0xffffffffn));
}
let PI: Uint32Array | undefined;
export const piWords = () => (PI ??= Uint32Array.from(PI_HEX.match(/.{8}/g)!, (h) => parseInt(h, 16)));
/** RC4 keystream applied to data; `rounds` repeats the key schedule (CipherSaber-2); `drop` skips keystream bytes (RC4-drop[n]). */
export function rc4(key: Uint8Array, data: Uint8Array, rounds = 1, drop = 0) {
  const S = Uint8Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let r = 0; r < rounds; r++) for (let i = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; [S[i], S[j]] = [S[j], S[i]]; }
  let a = 0; j = 0;
  const x = new Uint8Array(drop + data.length);
  x.set(data, drop);
  return x.map((v) => { a = (a + 1) & 255; j = (j + S[a]) & 255; [S[a], S[j]] = [S[j], S[a]]; return v ^ S[(S[a] + S[j]) & 255]; }).slice(drop);
}

/** Fill in each input's default value (the app's form does this; direct calls don't). */
export const withDefaults = (t: Tool): Tool => ({
  ...t,
  run: (i) => { const o: Inputs = {}; for (const f of t.in) if (f.value !== undefined) o[f.name] = f.value; for (const k in i) if (i[k] !== undefined) o[k] = i[k]; return t.run(o); },
});

/** Runs a CyberChef op synchronously (named args, CyberChef defaults for the rest) and returns its raw output. */

export const runOp = (Op: any, input: unknown, named: Record<string, unknown> = {}) => { const op = new Op(); return op.run(input, args(op, named)); };
