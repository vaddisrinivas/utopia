// One copy of the small hashing helpers (FNV-1a, sha256, hex) that blocks, search, sync, native, tools and device each had.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

/** FNV-1a over the UTF-16 units of `s`, as an unsigned 32-bit number: a short stable id or shard slot, not a security hash. */
export const hash32 = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** sha256 of the UTF-8 of `s`, lowercase hex. */
export const sha256hex = (s: string) => bytesToHex(sha256(utf8ToBytes(s)));
/** Bytes as lowercase hex. */
export const hex = bytesToHex;
/** sha256 hex of bytes or the UTF-8 of a string; `n` keeps the first n hex chars. */
export const shaHex = (input: Uint8Array | string, n?: number) => { const h = bytesToHex(sha256(typeof input === "string" ? utf8ToBytes(input) : input)); return n === undefined ? h : h.slice(0, n); };

export { djb2xor, djb2add, x31, fnvHex4 } from "./strhash";
