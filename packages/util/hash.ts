// One copy of the small hashing helpers (FNV-1a, sha256, hex) that blocks, search, sync, native, tools and device each had.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

/** FNV-1a over the UTF-16 units of `s`, as an unsigned 32-bit number: a short stable id or shard slot, not a security hash. */
export const hash32 = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** sha256 of the UTF-8 of `s`, lowercase hex. */
export const sha256hex = (s: string) => bytesToHex(sha256(utf8ToBytes(s)));
/** Bytes as lowercase hex. */
export const hex = bytesToHex;
