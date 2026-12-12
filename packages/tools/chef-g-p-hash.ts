import { blake2b, blake2s } from "@noble/hashes/blake2.js";
import { md5, ripemd160, sha1 } from "@noble/hashes/legacy.js";
import { sha224, sha256, sha384, sha512, sha512_224, sha512_256 } from "@noble/hashes/sha2.js";
import { keccak_224, keccak_256, keccak_384, keccak_512, sha3_224, sha3_256, sha3_384, sha3_512, shake128, shake256 } from "@noble/hashes/sha3.js";
import MD2 from "cyberchef/src/core/operations/MD2.mjs";
import MD4 from "cyberchef/src/core/operations/MD4.mjs";
import MD6 from "cyberchef/src/core/operations/MD6.mjs";
import HAS160 from "cyberchef/src/core/operations/HAS160.mjs";
import NTHash from "cyberchef/src/core/operations/NTHash.mjs";
import MurmurHash3 from "cyberchef/src/core/operations/MurmurHash3.mjs";
import DESEncrypt from "cyberchef/src/core/operations/DESEncrypt.mjs";
import GenerateAllChecksums from "cyberchef/src/core/operations/GenerateAllChecksums.mjs";
import { b64, hex, unhex, utf8, type Tool } from "./kit";
import { chef } from "./cc";
import { dataIn, inBytes, latin1, mk, unlatin1 } from "./chef-g-p-lib";
import { gost94, streebog } from "./chef-g-p-gost";

// Hashes and checksums: @noble/hashes, CyberChef 11.7.0 ops (MD2/MD4/MD6/HAS-160/NT/Murmur3/DES/checksums), crypto-gost-js.
const cc = async (Op: Parameters<typeof chef>[0], b: Uint8Array | string, a?: Record<string, unknown>) => String(await chef(Op, b, a));
const bytes = async (h: Promise<string>) => unhex(await h);
type H = (b: Uint8Array) => Uint8Array | Promise<Uint8Array>;
const HASHES: Record<string, H> = {
  MD2: (b) => bytes(cc(MD2, b)), MD4: (b) => bytes(cc(MD4, b)), MD5: md5, "MD6-256": (b) => bytes(cc(MD6, unlatin1(b))), SHA1: sha1, "SHA-224": sha224, "SHA-256": sha256, "SHA-384": sha384, "SHA-512": sha512,
  "SHA-512/224": sha512_224, "SHA-512/256": sha512_256, "SHA3-224": sha3_224, "SHA3-256": sha3_256, "SHA3-384": sha3_384, "SHA3-512": sha3_512,
  "Keccak-224": keccak_224, "Keccak-256": keccak_256, "Keccak-384": keccak_384, "Keccak-512": keccak_512, "SHAKE128 (256 bits)": (b) => shake128(b, { dkLen: 32 }), "SHAKE256 (512 bits)": (b) => shake256(b, { dkLen: 64 }),
  "RIPEMD-160": ripemd160, "BLAKE2b-512": (b) => blake2b(b), "BLAKE2b-256": (b) => blake2b(b, { dkLen: 32 }), "BLAKE2s-256": (b) => blake2s(b), "HAS-160": (b) => bytes(cc(HAS160, b)),
  "Streebog-256": (b) => streebog(b, 256), "Streebog-512": (b) => streebog(b, 512), "GOST R 34.11-94": (b) => gost94(b),
};
const checksums = (b: Uint8Array) => cc(GenerateAllChecksums, b, { "Include names": true }).then((s) => s.trimEnd());
/** LM: each 7-byte half of the uppercased password becomes a DES key (parity bits zero) that encrypts "KGS!@#$%". */
const des7 = (k: Uint8Array) => { const n = k.reduce((v, x) => (v << 8n) | BigInt(x), 0n); return hex(Uint8Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(49 - 7 * i)) & 127n) << 1)); };
const lmHash = async (pw: string) => {
  const p = new Uint8Array(14); p.set(latin1(pw.toUpperCase()).slice(0, 14));
  const half = async (k: Uint8Array) => (await cc(DESEncrypt, "KGS!@#$%", { Key: { string: des7(k), option: "Hex" }, IV: { string: "", option: "Hex" }, Mode: "ECB" })).slice(0, 16);
  return (await half(p.subarray(0, 7))) + (await half(p.subarray(7)));
};
const has = (o: unknown, ...s: string[]) => s.every((x) => new RegExp(x.replace(/[/()]/g, "\\$&").replace(": ", ":\\s+")).test(String(o)));

export const tools: Tool[] = [
  mk({
    id: "generate-all-hashes", name: "Generate All Hashes", summary: "Hash the input with every supported algorithm at once.", group: "crypto",
    in: [...dataIn(), { name: "checksums", label: "Include checksums", kind: "bool", value: false }],
    run: async (i) => { const b = inBytes(i), out = await Promise.all(Object.entries(HASHES).map(async ([k, f]) => `${k}: ${hex(await f(b))}`)); return [...out, ...(i.checksums ? [await checksums(b)] : [])].join("\n"); },
    tests: [[{ input: "abc" }, (o) => has(o, "MD5: 900150983cd24fb0d6963f7d28e17f72", "SHA-256: ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "MD4: a448017aaf21d8525fc10ae87aa6729d")],
      [{ input: "", checksums: true }, (o) => has(o, "MD2: 8350e5a3e24c153df2275c9f80692773", "CRC-32: 00000000")]],
  }),
  mk({
    id: "generate-all-checksums", name: "Generate All Checksums", summary: "Adler, Fletcher and every catalogued CRC (3 to 82 bits) in one go.", group: "crypto",
    in: dataIn(),
    run: (i) => checksums(inBytes(i)),
    tests: [[{ input: "123456789" }, (o) => has(o, "CRC-8: f4", "CRC-16/ARC: bb3d", "CRC-16/CCITT-FALSE: 29b1", "CRC-16/XMODEM: 31c3", "CRC-16/MODBUS: 4b37", "CRC-24/OPENPGP: 21cf02", "CRC-32: cbf43926", "CRC-32/ISCSI: e3069283", "CRC-64/ECMA-182: 6c40df5f0b497347", "CRC-64/XZ: 995dc9bbdf1939fa")],
      [{ input: "abcde" }, (o) => has(o, "Fletcher-16: c8f0", "Fletcher-32: f04fc729", "Fletcher-64: c8c6c527646362c6")],
      [{ input: "Wikipedia" }, (o) => has(o, "Adler-32: 11e60398")]],
  }),
  mk({
    id: "hash-text", name: "Hash Text", summary: "Hash text with MD5, SHA-1, SHA-2, SHA-3 or RIPEMD-160 and pick the digest encoding.", group: "crypto",
    in: [{ name: "text", kind: "long" }, { name: "encoding", label: "Digest encoding", kind: "choice", options: ["Hex", "Base64", "Base64url", "Binary"], value: "Hex" }],
    run: async (i) => {
      const b = utf8(String(i.text ?? ""));
      const enc = (d: Uint8Array) => (i.encoding === "Base64" ? b64(d) : i.encoding === "Base64url" ? b64(d).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : i.encoding === "Binary" ? Array.from(d, (x) => x.toString(2).padStart(8, "0")).join("") : hex(d));
      return Object.fromEntries(await Promise.all(["MD5", "SHA1", "SHA-256", "SHA-224", "SHA-512", "SHA-384", "SHA3-512", "RIPEMD-160"].map(async (k) => [k, enc(await HASHES[k](b))])));
    },
    tests: [[{ text: "abc" }, (o) => (o as Record<string, string>).MD5 === "900150983cd24fb0d6963f7d28e17f72" && (o as Record<string, string>)["RIPEMD-160"] === "8eb208f7e05d987a9b044a8e98c6b087f15a0bfc"],
      [{ text: "", encoding: "Base64" }, (o) => (o as Record<string, string>)["SHA-256"] === "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU="]],
  }),
  mk({
    id: "md2", name: "MD2", summary: "MD2 message digest (RFC 1319), with an adjustable round count.", group: "crypto",
    in: [...dataIn(), { name: "rounds", kind: "number", value: 18 }],
    run: (i) => cc(MD2, inBytes(i), { Rounds: Number(i.rounds) }),
    tests: [[{ input: "" }, "8350e5a3e24c153df2275c9f80692773"], [{ input: "abc" }, "da853b0d3f88d99b30283a69e6ded6bb"], [{ input: "message digest" }, "ab4f496bfb2a530b219ff33031fe06b0"]],
  }),
  mk({
    id: "md4", name: "MD4", summary: "MD4 message digest (RFC 1320).", group: "crypto", in: dataIn(),
    run: (i) => cc(MD4, inBytes(i)),
    tests: [[{ input: "" }, "31d6cfe0d16ae931b73c59d7e0c089c0"], [{ input: "abc" }, "a448017aaf21d8525fc10ae87aa6729d"], [{ input: "12345678901234567890123456789012345678901234567890123456789012345678901234567890" }, "e33b4ddc9c38f2199c3e7b164fcc0536"]],
  }),
  mk({
    id: "md6", name: "MD6", summary: "MD6 hash with any output size, optional key and tree height.", group: "crypto",
    in: [...dataIn(), { name: "size", label: "Size (bits)", kind: "number", value: 256 }, { name: "levels", label: "Levels (L)", kind: "number", value: 64 }, { name: "key", label: "Key (UTF-8)" }],
    run: (i) => cc(MD6, unlatin1(inBytes(i)), { Size: Number(i.size), Levels: Number(i.levels), Key: String(i.key ?? "") }),
    tests: [[{ input: "abc" }, "230637d4e6845cf0d092b558e87625f03881dd53a7439da34cf3b94ed0d8b2c5"], [{ input: "The quick brown fox jumps over the lazy dog" }, "977592608c45c9923340338450fdcccc21a68888e1e6350e133c5186cd9736ee"], [{ input: "" }, "bca38b24a804aa37d821d31af00f5598230122c5bbfc4c4ad5ed40e4258f04ca"]],
  }),
  mk({
    id: "has160", name: "HAS-160", summary: "Korean HAS-160 hash (160-bit).", group: "crypto", in: dataIn(),
    run: (i) => cc(HAS160, inBytes(i)),
    tests: [[{ input: "" }, "307964ef34151d37c8047adec7ab50f4ff89762d"], [{ input: "abc" }, "975e810488cf2a3d49838478124afce4b1c78804"], [{ input: "a".repeat(80) }, (o) => String(o).length === 40]],
  }),
  mk({
    id: "keccak", name: "Keccak", summary: "Original Keccak hash (as used by Ethereum), 224–512 bits.", group: "crypto",
    in: [...dataIn(), { name: "size", kind: "choice", options: ["224", "256", "384", "512"], value: "256" }],
    run: async (i) => hex(await HASHES[`Keccak-${i.size}`](inBytes(i))),
    tests: [[{ input: "" }, "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"], [{ input: "abc", size: "512" }, "18587dc2ea106b9a1563e32b3312421ca164c7f1f07bc922a9c83d77cea3a1e5d0c69910739025372dc14ac9642629379540c17e2a65b19d77aa511a9d00bb96"]],
  }),
  mk({
    id: "murmur-hash3", name: "MurmurHash3", summary: "32-bit MurmurHash3 (x86) with a seed; shown as unsigned, signed and hex.", group: "crypto",
    in: [...dataIn(), { name: "seed", kind: "number", value: 0 }],
    run: async (i) => { const v = Number(await cc(MurmurHash3, unlatin1(inBytes(i)), { Seed: Number(i.seed) || 0 })); return { unsigned: v, signed: v | 0, hex: v.toString(16).padStart(8, "0") }; },
    tests: [[{ input: "hello" }, { unsigned: 613153351, signed: 613153351, hex: "248bfa47" }], [{ input: "The quick brown fox jumps over the lazy dog" }, (o) => (o as { hex: string }).hex === "2e4ff723"], [{ input: "" , seed: 1 }, (o) => (o as { hex: string }).hex === "514e28b7"]],
  }),
  mk({
    id: "nthash", name: "NT Hash", summary: "Windows NTLM password hash: MD4 of the UTF-16LE password.", group: "crypto",
    in: [{ name: "password", kind: "text" }],
    run: (i) => cc(NTHash, String(i.password ?? "")),
    tests: [[{ password: "password" }, "8846F7EAEE8FB117AD06BDD830B7586C"], [{ password: "" }, "31D6CFE0D16AE931B73C59D7E0C089C0"]],
  }),
  mk({
    id: "lmhash", name: "LM Hash", summary: "Legacy LAN Manager password hash (two DES halves of the uppercased password).", group: "crypto",
    in: [{ name: "password", kind: "text" }],
    run: async (i) => (await lmHash(String(i.password ?? ""))).toUpperCase(),
    tests: [[{ password: "password" }, "E52CAC67419A9A224A3B108F3FA6CB6D"], [{ password: "" }, "AAD3B435B51404EEAAD3B435B51404EE"]],
  }),
];
