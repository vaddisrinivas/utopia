// Dependency-free legacy string hashes (kept apart from hash.ts so the watch quickjs bundle does not pull @noble, which needs TextEncoder).
/** djb2 with xor, base36 (watch sync revisions). */
export const djb2xor = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
/** djb2 with add, base36 (job fired keys). */
export const djb2add = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
/** x31 over code points (the high unit of astral chars only, as before), base36; seed 0 for workflow fingerprints, 7 for widget picture names. */
export const x31 = (s: string, seed = 0) => { let h = seed; for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };
/** Four chained FNV-1a rounds over `r:s`, 32 hex chars (Notion uuid source). */
export const fnvHex4 = (s: string) => { let h = 0x811c9dc5; const o: string[] = []; for (let r = 0; r < 4; r++) { for (const ch of `${r}:${s}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0; o.push(h.toString(16).padStart(8, "0")); } return o.join(""); };
