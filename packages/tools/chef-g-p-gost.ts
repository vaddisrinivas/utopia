import { UserError } from "@utopia/util/say";
// @ts-expect-error crypto-gost-js (MIT) ships no types
import { GostEngine } from "@wavesenterprise/crypto-gost-js/index.js";
import { hex, unhex, type Tool } from "./kit";
import { concat, dataIn, decode, encode, fmtIn, inBytes, mk } from "./chef-g-p-lib";

// Russian GOST ciphers, hashes and signatures via crypto-gost-js (MIT): GOST 28147-89 / Magma, Kuznyechik, GOST R 34.11-94, Streebog, GOST R 34.10.
// The library reads numbers little-endian; our hex is big-endian, so keys, nonces and signatures are byte-reversed at the edge.
const X = (a: Uint8Array, b: Uint8Array) => a.map((v, i) => v ^ b[i]);
const u8 = (b: ArrayBuffer) => new Uint8Array(b);
const rev = (b: Uint8Array) => b.slice().reverse();
/** x‖y or r‖s: each half byte-reversed. */
const rev2 = (b: Uint8Array) => concat(rev(b.subarray(0, b.length / 2)), rev(b.subarray(b.length / 2)));
export const streebog = (msg: Uint8Array, size: 256 | 512 = 512) => u8(GostEngine.getGostDigest({ name: "GOST R 34.11", version: 2012, length: size }).digest(msg));
export const gost94 = (msg: Uint8Array, sBox = "D-A") => u8(GostEngine.getGostDigest({ name: "GOST R 34.11", version: 1994, sBox }).digest(msg));

// ---------- Block modes (GOST R 34.13-2015 style; every block cipher tool uses these) ----------
export type Block = { size: number; enc(b: Uint8Array): Uint8Array; dec(b: Uint8Array): Uint8Array };
export const MODES = ["ECB", "CBC", "CFB", "OFB", "CTR"];
export const PADS = ["PKCS5", "ZERO", "BIT", "NO"];
const pad = (d: Uint8Array, n: number, how: string) => {
  if (how === "NO") return d;
  if (how === "ZERO") return d.length % n ? concat(d, new Uint8Array(n - (d.length % n))) : d;
  if (how === "BIT") { const p = new Uint8Array(n - (d.length % n)); p[0] = 0x80; return concat(d, p); }
  const k = n - (d.length % n); return concat(d, new Uint8Array(k).fill(k));
};
const unpad = (d: Uint8Array, how: string) => {
  if (how === "PKCS5") { const k = d[d.length - 1]; if (!k || k > d.length || d.subarray(d.length - k).some((x) => x !== k)) throw new UserError("Bad PKCS#5 padding (wrong key?)"); return d.subarray(0, d.length - k); }
  if (how === "BIT") { const k = d.lastIndexOf(0x80); if (k < 0 || d.subarray(k + 1).some(Boolean)) throw new UserError("Bad bit padding"); return d.subarray(0, k); }
  if (how === "ZERO") { let k = d.length; while (k && !d[k - 1]) k--; return d.subarray(0, k); }
  return d;
};
export function cryptModes(c: Block, mode: string, data: Uint8Array, iv: Uint8Array, decrypt: boolean, padding: string) {
  const n = c.size, stream = mode === "CFB" || mode === "OFB" || mode === "CTR";
  if (mode !== "ECB" && iv.length !== n && !(mode === "CTR" && iv.length === n / 2)) throw new UserError("IV must be {a0} bytes for {a1}", { a0: mode === "CTR" ? `${n / 2} or ${n}` : n, a1: mode });
  const d = stream || decrypt ? data : pad(data, n, padding);
  if (!stream && d.length % n) throw new UserError("Data must be a multiple of {a0} bytes (choose a padding)", { a0: n });
  const out = new Uint8Array(d.length);
  let reg: Uint8Array = iv.length < n ? concat(iv, new Uint8Array(n / 2)) : iv.slice();
  for (let o = 0; o < d.length; o += n) {
    const blk = d.subarray(o, o + n);
    if (mode === "ECB") out.set(decrypt ? c.dec(blk) : c.enc(blk), o);
    else if (mode === "CBC") { if (decrypt) { out.set(X(c.dec(blk), reg), o); reg = blk.slice(); } else { reg = c.enc(X(blk, reg)); out.set(reg, o); } }
    else {
      const g = c.enc(reg), part = blk.map((v, i) => v ^ g[i]);
      out.set(part, o);
      if (mode === "OFB") reg = g;
      else if (mode === "CFB") reg = decrypt ? blk.slice() : part.slice();
      else { reg = reg.slice(); for (let i = n - 1; i >= 0 && ++reg[i] === 256; i--) reg[i] = 0; }
    }
  }
  return decrypt && !stream ? unpad(out, padding) : out;
}

// ---------- Engines ----------
export const SBOXES = ["E-A (CryptoPro A)", "E-B (CryptoPro B)", "E-C (CryptoPro C)", "E-D (CryptoPro D)", "E-Z (Magma / TC26)", "E-TEST", "D-A (CryptoPro hash)", "D-TEST"];
const box = (s: unknown) => String(s).split(" ")[0];
const ALGS = ["GOST 28147 (1989)", "Magma (2015)", "Kuznyechik (2015)"];
const cipher = (i: Record<string, unknown>, extra: Record<string, unknown>) => GostEngine.getGostCipher({ version: i.algorithm === ALGS[0] ? 1989 : 2015, length: i.algorithm === ALGS[2] ? 128 : 64, sBox: i.algorithm === ALGS[0] ? box(i.sbox) : undefined, ...extra });
const gostCrypt = (i: Record<string, unknown>, decrypt: boolean) => {
  const iv = decode(i.iv, "Hex"), key = decode(i.key, "Hex"), data = decode(i.input, String(i.inputFormat));
  // CTR: R 34.13-2015 counter (IV ‖ 0…, +1 per block) on the library's ECB block for every algorithm; the library's
  // own CTR for 28147 is the 1989 gamma (C1/C2 constants), offered as "CNT".
  if (i.mode === "CTR") { const e = cipher(i, { mode: "ES", block: "ECB", padding: "NO" }), blk: Block = { size: i.algorithm === ALGS[2] ? 16 : 8, enc: (b) => u8(e.encrypt(key, b)), dec: (b) => u8(e.decrypt(key, b)) }; return encode(cryptModes(blk, "CTR", data, iv, decrypt, "NO"), String(i.outputFormat)); }
  const c = cipher(i, { mode: "ES", block: String(i.mode).startsWith("CNT") ? "CTR" : i.mode, padding: i.padding === "PKCS5" ? "PKCS5P" : i.padding, ...(iv.length && { iv }) });
  return encode(u8(c[decrypt ? "decrypt" : "encrypt"](key, data)), String(i.outputFormat));
};
const kw = (i: Record<string, unknown>, ukm: Uint8Array) => GostEngine.getGostCipher({ version: 1989, length: 64, mode: "KW", keyWrapping: i.variant === "CryptoPro" ? "CP" : "NO", sBox: box(i.sbox), ukm });
const keyWrap = (i: Record<string, unknown>) => { const ukm = decode(i.ukm, "Hex"); return hex(concat(ukm, u8(kw(i, ukm).wrapKey(decode(i.kek, "Hex"), decode(i.key, "Hex"))))); };
const keyUnwrap = (i: Record<string, unknown>) => { const w = decode(i.wrapped, "Hex"); if (w.length !== 44) throw new UserError("A wrapped key is 44 bytes: UKM (8) + key (32) + MAC (4)"); return hex(u8(kw(i, w.subarray(0, 8)).unwrapKey(decode(i.kek, "Hex"), w.subarray(8)))); };
const CURVES: Record<string, string> = { "CryptoPro A (tc26 256 B)": "S-256-A", "CryptoPro B (tc26 256 C)": "S-256-B", "CryptoPro C (tc26 256 D)": "S-256-C", "tc26 512 A": "T-512-A", "tc26 512 B": "T-512-B", "Test curve (RFC 7091)": "S-256-TEST" };
const signer = (curve: unknown, ukm?: Uint8Array) => GostEngine.getGostSign({ name: "GOST R 34.10", version: 2012, namedCurve: CURVES[String(curve)] ?? (() => { throw new UserError("Unknown curve {a0}", { a0: String(curve) }); })(), ...(ukm && { ukm }) });
/** The library hashes nothing: it gets α as little-endian bytes (the digest as is; "None" means the input is α in hex). */
const alpha = (i: Record<string, unknown>) => { const m = inBytes(i); return i.digest === "None" ? rev(m) : streebog(m, i.digest === "Streebog-512" ? 512 : 256); };
const gostPublic = (curve: string, d: Uint8Array) => hex(rev2(u8(signer(curve, rev(d)).generateKey().publicKey)));
const gostVerify = (i: Record<string, unknown>) => signer(i.curve).verify(rev2(decode(i.publicKey, "Hex")), rev2(decode(i.signature, "Hex")), alpha(i)) as boolean;

// ---------- Tools ----------
const SBOX_NAMES = SBOXES;
const cipherIn = (decrypt: boolean) => [
  ...dataIn(decrypt ? "Hex" : "UTF-8"), { name: "key", label: "Key (hex, 32 bytes)" }, { name: "iv", label: "IV (hex)" },
  { name: "algorithm", kind: "choice" as const, options: ALGS, value: "GOST 28147 (1989)" }, { name: "sbox", label: "S-box (28147 only)", kind: "choice" as const, options: SBOX_NAMES, value: "E-A (CryptoPro A)" },
  { name: "mode", kind: "choice" as const, options: [...MODES, "CNT (28147 gamma)"], value: "ECB" }, { name: "padding", kind: "choice" as const, options: PADS, value: "PKCS5" },
  fmtIn("outputFormat", decrypt ? "UTF-8" : "Hex"),
];
const MK = "ffeeddccbbaa99887766554433221100f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff", KK = "8899aabbccddeeff0011223344556677fedcba98765432100123456789abcdef", K32 = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const T7091 = "Test curve (RFC 7091)", D7091 = "7a929ade789bb9be10ed359dd39a72c11b60961f49397eee1d19ce9891ec3b28", E7091 = "2dfbc1b372d89a1188c09c52e0eec61fce52032ab1022e8e67ece6672b043ee5";
const Q7091 = "7f2b49e270db6d90d8595bec458b50c58585ba1d4e9b788f6689dbd8e56fd80b26f1b489d6701dd185c8413a977b3cbbaf64d1c593d26627dffb101a87ff77da";
const S7091 = "41aa28d2f1ab148280cd9ed56feda41974053554a42767b83ad043fd39dc049301456c64ba4642a1653c235a98a60249bcd6d3f746b631df928014f6c5bf9c40";
const DIGESTS = ["Streebog-256", "Streebog-512", "None"];
const signIn = [...dataIn(), { name: "curve", kind: "choice" as const, options: Object.keys(CURVES), value: "CryptoPro A (tc26 256 B)" }, { name: "digest", label: "Digest (None = input is the hash, hex)", kind: "choice" as const, options: DIGESTS, value: "Streebog-256" }];


export const tools: Tool[] = [
  mk({
    id: "gostencrypt", name: "GOST Encrypt", summary: "Encrypt with GOST 28147-89, Magma or Kuznyechik in ECB/CBC/CFB/OFB/CTR (or the old CNT gamma mode).", group: "crypto",
    in: cipherIn(false), run: (i) => gostCrypt(i, false),
    tests: [
      [{ input: "fedcba9876543210", inputFormat: "Hex", key: MK, algorithm: "Magma (2015)", padding: "NO" }, "4ee901e5c2d8ca3d"],
      [{ input: "1122334455667700ffeeddccbbaa9988", inputFormat: "Hex", key: KK, algorithm: "Kuznyechik (2015)", padding: "NO" }, "7f679d90bebc24305a468d42b9d4edcd"],
      [{ input: "0102030405060708090a0b0c0d0e0f10", inputFormat: "Hex", key: K32, iv: "0001020304050607", mode: "CFB" }, "cb2289f974ed3edc3603b542d37002af"],
      [{ input: "0102030405060708090a0b0c0d0e0f10", inputFormat: "Hex", key: K32, iv: "0001020304050607", mode: "CNT (28147 gamma)" }, "5db108c6e2f2fa5c6bc4be5f720c32c2"],
      [{ input: "0102030405060708", inputFormat: "Hex", key: K32, padding: "NO" }, "27ca957f6426a1e4"],
      [{ input: "92def06b3c130a59db54c704f8189d204a98fb2e67a8024c8912409b17b57e41", inputFormat: "Hex", key: MK, iv: "12345678", algorithm: "Magma (2015)", mode: "CTR" }, "4e98110c97b7b93c3e250d93d6e85d69136d868807b2dbef568eb680ab52a12d"],
      [{ input: "1122334455667700ffeeddccbbaa998800112233445566778899aabbcceeff0a", inputFormat: "Hex", key: KK, iv: "1234567890abcef0", algorithm: "Kuznyechik (2015)", mode: "CTR" }, "f195d8bec10ed1dbd57b5fa240bda1b885eee733f6a13e5df33ce4b33c45dee4"],
      [{ input: "0102030405060708090a0b0c0d0e0f10", inputFormat: "Hex", key: K32, iv: "0001020304050607", mode: "CTR" }, (o) => o !== "5db108c6e2f2fa5c6bc4be5f720c32c2" && gostCrypt({ input: String(o), inputFormat: "Hex", key: K32, iv: "0001020304050607", algorithm: "GOST 28147 (1989)", sbox: "E-A (CryptoPro A)", mode: "CTR", outputFormat: "Hex" }, true) === "0102030405060708090a0b0c0d0e0f10"],
    ],
  }),
  mk({
    id: "gostdecrypt", name: "GOST Decrypt", summary: "Decrypt GOST 28147-89, Magma or Kuznyechik ciphertext.", group: "crypto",
    in: cipherIn(true), run: (i) => gostCrypt(i, true),
    tests: [
      [{ input: "4ee901e5c2d8ca3d", key: MK, algorithm: "Magma (2015)", padding: "NO", outputFormat: "Hex" }, "fedcba9876543210"],
      [{ input: "7f679d90bebc24305a468d42b9d4edcd", key: KK, algorithm: "Kuznyechik (2015)", padding: "NO", outputFormat: "Hex" }, "1122334455667700ffeeddccbbaa9988"],
      [{ input: gostCrypt({ input: "Hello, GOST!", inputFormat: "UTF-8", key: KK, iv: "00112233445566778899aabbccddeeff", algorithm: "Kuznyechik (2015)", mode: "CBC", padding: "PKCS5", outputFormat: "Hex" }, false), key: KK, iv: "00112233445566778899aabbccddeeff", algorithm: "Kuznyechik (2015)", mode: "CBC" }, "Hello, GOST!"],
    ],
  }),
  mk({
    id: "gosthash", name: "GOST Hash", summary: "GOST R 34.11-94 or Streebog (GOST R 34.11-2012, 256/512-bit) digests.", group: "crypto",
    in: [...dataIn(), { name: "algorithm", kind: "choice", options: ["Streebog-256", "Streebog-512", "GOST R 34.11-94 (CryptoPro)", "GOST R 34.11-94 (test params)"], value: "Streebog-256" }],
    run: (i) => { const b = inBytes(i), a = String(i.algorithm); return hex(a.startsWith("Streebog") ? streebog(b, a.endsWith("512") ? 512 : 256) : gost94(b, a.includes("test") ? "D-TEST" : "D-A")); },
    tests: [
      [{ input: "" }, "3f539a213e97c802cc229d474c6aa32a825a360b2a933a949fd925208d9ce1bb"],
      [{ input: "012345678901234567890123456789012345678901234567890123456789012", algorithm: "Streebog-512" }, "1b54d01a4af5b9d5cc3d86d68d285462b19abc2475222f35c085122be4ba1ffa00ad30f8767b3a82384c6574f024c311e2a481332b08ef7f41797891c1646f48"],
      [{ input: "abc", algorithm: "GOST R 34.11-94 (CryptoPro)" }, "b285056dbf18d7392d7677369524dd14747459ed8143997e163b2986f92fd42c"],
      [{ input: "", algorithm: "GOST R 34.11-94 (test params)" }, "ce85b99cc46752fffee35cab9a7b0278abb4c2d2055cff685af4912c49490f8d"],
    ],
  }),
  mk({
    id: "gostkey-wrap", name: "GOST Key Wrap", summary: "Wrap a 32-byte key with a key-encryption key (RFC 4357, plain or CryptoPro).", group: "crypto",
    in: [{ name: "key", label: "Key to wrap (hex, 32 bytes)" }, { name: "kek", label: "Key-encryption key (hex, 32 bytes)" }, { name: "ukm", label: "UKM (hex, 8 bytes)" }, { name: "variant", kind: "choice", options: ["CryptoPro", "Plain"], value: "CryptoPro" }, { name: "sbox", kind: "choice", options: SBOX_NAMES, value: "E-A (CryptoPro A)" }],
    run: keyWrap,
    tests: [
      [{ key: K32, kek: K32, ukm: "0102030405060708" }, "010203040506070862c914ba56f8edb0604e43876ee652ea8a7d40a170e0647fa810a0ca10ffe8cbfaf40cb6"],
      [{ key: K32, kek: K32, ukm: "0102030405060708", variant: "Plain" }, (o) => keyUnwrap({ wrapped: o, kek: K32, variant: "Plain", sbox: "E-A (CryptoPro A)" }) === K32],
    ],
  }),
  mk({
    id: "gostkey-unwrap", name: "GOST Key Unwrap", summary: "Unwrap a GOST-wrapped key and check its MAC.", group: "crypto",
    in: [{ name: "wrapped", label: "Wrapped key (hex, 44 bytes)" }, { name: "kek", label: "Key-encryption key (hex, 32 bytes)" }, { name: "variant", kind: "choice", options: ["CryptoPro", "Plain"], value: "CryptoPro" }, { name: "sbox", kind: "choice", options: SBOX_NAMES, value: "E-A (CryptoPro A)" }],
    run: keyUnwrap,
    tests: [
      [{ wrapped: "010203040506070862c914ba56f8edb0604e43876ee652ea8a7d40a170e0647fa810a0ca10ffe8cbfaf40cb6", kek: K32 }, K32],
      [{ wrapped: keyWrap({ kek: K32, ukm: "aabbccddeeff0011", key: MK, variant: "Plain", sbox: "E-B (CryptoPro B)" }), kek: K32, variant: "Plain", sbox: "E-B (CryptoPro B)" }, MK],
    ],
  }),
  mk({
    id: "gostsign", name: "GOST Sign", summary: "Sign with GOST R 34.10-2012 / 2001 elliptic-curve signatures; output r‖s in hex.", group: "crypto",
    in: [...signIn, { name: "privateKey", label: "Private key d (hex)", kind: "secret" }, { name: "nonce", label: "Fixed nonce k (hex, testing only; blank = random)" }],
    run: (i) => hex(rev2(u8(signer(i.curve, i.nonce ? rev(decode(i.nonce, "Hex")) : undefined).sign(rev(decode(i.privateKey, "Hex")), alpha(i))))),
    tests: [
      [{ input: E7091, inputFormat: "Hex", curve: T7091, digest: "None", privateKey: D7091, nonce: "77105c9b20bcd3122823c8cf6fcc7b956de33814e95b7fe64fed924594dceab3" }, S7091],
      [{ input: "hello", privateKey: "1234567890abcdef" }, (o) => gostVerify({ input: "hello", inputFormat: "UTF-8", curve: "CryptoPro A (tc26 256 B)", digest: "Streebog-256", publicKey: gostPublic("CryptoPro A (tc26 256 B)", unhex("1234567890abcdef")), signature: o })],
    ],
  }),
  mk({
    id: "gostverify", name: "GOST Verify", summary: "Check a GOST R 34.10 signature (r‖s) against a public key (x‖y).", group: "crypto",
    in: [...signIn, { name: "publicKey", label: "Public key x‖y (hex)" }, { name: "signature", label: "Signature r‖s (hex)" }],
    run: (i) => (gostVerify(i) ? "Verified OK" : "Verification failure"),
    tests: [
      [{ input: E7091, inputFormat: "Hex", curve: T7091, digest: "None", publicKey: Q7091, signature: S7091 }, "Verified OK"],
      [{ input: E7091.replace(/^2d/, "2e"), inputFormat: "Hex", curve: T7091, digest: "None", publicKey: Q7091, signature: S7091 }, "Verification failure"],
    ],
  }),
];
