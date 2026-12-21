// Shared helpers for the devutil tool groups (no tools here).
import { UserError } from "@utopia/util/say";
import { tool, type Check, type Field, type Group, type Inputs, type Out, type Tool } from "./kit";

/** Tests may be a thunk so heavy fixtures (images, PDFs) are only built when the tests actually run. */
export const T = (id: string, name: string, group: Group, summary: string, inp: Field[], run: (i: Inputs) => Out | Promise<Out>, tests: Check[] | (() => Check[])): Tool => {
  if (Array.isArray(tests)) return tool({ id, name, summary, group, in: inp, run, tests });
  let cache: Check[] | undefined;
  return Object.defineProperty(tool({ id, name, summary, group, in: inp, run, tests: [] }), "tests", { get: () => (cache ??= tests()), enumerable: true });
};

// Field shorthands.
export const txt = (name: string, value?: string, x: Partial<Field> = {}): Field => ({ name, ...(value !== undefined && { value }), ...x });
export const long = (name: string, value?: string, x: Partial<Field> = {}): Field => ({ name, kind: "long", ...(value !== undefined && { value }), ...x });
export const nf = (name: string, value?: number, x: Partial<Field> = {}): Field => ({ name, kind: "number", ...(value !== undefined && { value }), ...x });
export const ch = (name: string, options: string[], value = options[0], x: Partial<Field> = {}): Field => ({ name, kind: "choice", options, value, ...x });
export const bool = (name: string, value = false, x: Partial<Field> = {}): Field => ({ name, kind: "bool", value, ...x });
export const sec = (name: string, x: Partial<Field> = {}): Field => ({ name, kind: "secret", ...x });
export const fil = (name: string, accept?: string, x: Partial<Field> = {}): Field => ({ name, kind: "file", ...(accept && { accept }), ...x });
export const fils = (name: string, accept?: string, x: Partial<Field> = {}): Field => ({ name, kind: "files", ...(accept && { accept }), ...x });

/** Input as a string, trimmed of nothing; missing → default. */
export const S = (v: unknown, d = "") => (v === undefined || v === null ? d : Array.isArray(v) ? String(v[0] ?? d) : String(v));
/** Input as a number; missing or not a number → default. */
export const N = (v: unknown, d = 0) => { const x = typeof v === "number" ? v : v === undefined || v === null || String(v).trim() === "" ? NaN : Number(String(v).replace(/[,_\s]/g, "")); return Number.isFinite(x) ? x : d; };
/** Required number: throws a readable error. */
export const need = (v: unknown, label: string) => { const x = N(v, NaN); if (!Number.isFinite(x)) throw new UserError("{a0} must be a number", { a0: label }); return x; };
/** Round half away from zero, ignoring float noise (246.375 → 246.38). */
export const r2 = (x: number, p = 2) => { const f = 10 ** p, y = Number((Math.abs(x) * f).toPrecision(15)); return (Math.sign(x) * Math.round(y)) / f || 0; };
export const money = (x: number) => r2(x, 2);

export const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));
/** Uniform integer in [0, n) without modulo bias. */
export const randInt = (n: number) => {
  if (n <= 1) return 0;
  const lim = Math.floor(0x100000000 / n) * n, b = new Uint32Array(1);
  for (;;) { crypto.getRandomValues(b); if (b[0] < lim) return b[0] % n; }
};
export const pick = <X>(a: readonly X[]) => a[randInt(a.length)];
export const shuffle = <X>(a: X[]) => { for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Base64url, concat, big integers.
export const b64u = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export const unb64u = (s: string) => { const t = s.replace(/-/g, "+").replace(/_/g, "/").replace(/[^A-Za-z0-9+/]/g, ""); return Uint8Array.from(atob(t.padEnd(Math.ceil(t.length / 4) * 4, "=")), (c) => c.charCodeAt(0)); };
export const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) (o.set(x, p), (p += x.length)); return o; };
export const latin1 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
export const bytesToBig = (b: Uint8Array) => { let x = 0n; for (const v of b) x = (x << 8n) | BigInt(v); return x; };
export const bigToBytes = (x: bigint, len = 0) => { let h = x.toString(16); if (h.length & 1) h = "0" + h; const n = Math.max(len, h.length / 2), o = new Uint8Array(n); for (let i = 0; i < h.length / 2; i++) o[n - h.length / 2 + i] = parseInt(h.slice(i * 2, i * 2 + 2), 16); return o; };
export const bitLen = (x: bigint) => (x === 0n ? 0 : x.toString(2).length);
export const modPow = (b: bigint, e: bigint, m: bigint) => { let r = 1n; b %= m; if (b < 0n) b += m; while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; };
export const egcd = (a: bigint, b: bigint): [bigint, bigint, bigint] => { let [r0, r1, s0, s1, t0, t1] = [a, b, 1n, 0n, 0n, 1n]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; [t0, t1] = [t1, t0 - q * t1]; } return [r0, s0, t0]; };
export const modInv = (a: bigint, m: bigint) => { const [g, x] = egcd(((a % m) + m) % m, m); if (g !== 1n) throw new UserError("not invertible"); return ((x % m) + m) % m; };
export const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const SMALL = (() => { const n = 2000, sv = new Uint8Array(n), out: bigint[] = []; for (let i = 2; i < n; i++) if (!sv[i]) { out.push(BigInt(i)); for (let j = i * i; j < n; j += i) sv[j] = 1; } return out; })();
export const randBig = (bits: number) => { const b = rand(Math.ceil(bits / 8)); return bytesToBig(b) >> BigInt(b.length * 8 - bits); };
/** Miller–Rabin: deterministic for n < 3.3e24, base 2 plus `rounds` random bases beyond. */
export const isPrime = (n: bigint, rounds = 24) => {
  if (n < 2n) return false;
  for (const p of SMALL) { if (n === p) return true; if (n % p === 0n) return false; }
  let d = n - 1n, s = 0; while (!(d & 1n)) (d >>= 1n, s++);
  const bases = n < 3317044064679887385961981n ? [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n] : [2n, ...Array.from({ length: rounds }, () => 2n + (randBig(bitLen(n) - 1) % (n - 3n)))];
  outer: for (const a of bases) {
    let x = modPow(a, d, n); if (x === 1n || x === n - 1n) continue;
    for (let r = 1; r < s; r++) { x = (x * x) % n; if (x === n - 1n) continue outer; }
    return false;
  }
  return true;
};
/** Random prime with exactly `bits` bits (top two bits set, so p·q has full length). */
export const randomPrime = (bits: number, ok: (p: bigint) => boolean = () => true, rounds = 24) => {
  if (bits < 2) throw new UserError("bits must be ≥ 2");
  if (bits === 2) return pick([2n, 3n]);
  for (;;) {
    let p = randBig(bits) | 1n | (1n << BigInt(bits - 1)); if (bits > 2) p |= 1n << BigInt(bits - 2);
    if (bitLen(p) === bits && ok(p) && isPrime(p, rounds)) return p;
  }
};
/** Parse an integer that may be decimal or 0x/0o/0b prefixed. */
export const bigOf = (v: unknown) => {
  const t = S(v).trim().replace(/[_,\s]/g, ""); const neg = t.startsWith("-"), u = t.replace(/^[-+]/, "");
  if (!/^(0x[0-9a-f]+|0o[0-7]+|0b[01]+|\d+)$/i.test(u)) throw new UserError("Not an integer: {a0}", { a0: S(v) });  // error-ok: a regex test or fixed label, not an error message
  const x = BigInt(u); return neg ? -x : x;
};
