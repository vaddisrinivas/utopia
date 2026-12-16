// ADR 0068: the registry is a signed static index. Pure functions; scripts/registry.mts does the file work.
// Root key (offline) certifies the CI key (online); the CI key signs the index. Clients pin the root key and refuse
// a lower seq (rollback), an expired index (freeze), an unknown or revoked signer, and a lower cert epoch.
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/curves/utils.js";
import { canon } from "../../packages/sync/sign";
import { NATIVE, manifestProblems, verifyManifest } from "../../packages/runtime/package";
import type { PackageManifest } from "../../spec/v3/package";

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const enc = (v: unknown) => new TextEncoder().encode(canon(v));
export const keypair = () => { const secret = ed25519.utils.randomSecretKey(); return { secret: b64(secret), key: b64(ed25519.getPublicKey(secret)) }; };
const sigOf = (v: unknown, secret: string) => b64(ed25519.sign(enc(v), unb64(secret)));
const okSig = (v: unknown, sig: string, key: string) => { try { return ed25519.verify(unb64(sig), enc(v), unb64(key)); } catch { return false; } };

export type Entry = { id: string; kind: string; version: string; sha256: string; size: number; permissions?: string[]; publisher: string };
export type Takedown = { id: string; version?: string; reason: string; at: number };
export type IndexBody = { seq: number; expires: number; entries: Entry[]; takedowns: Takedown[] };
/** Root's statement: `key` may sign indexes from `epoch` on until `expires`; `revokes` lists CI keys that never may again. */
export type Cert = { key: string; epoch: number; expires: number; revokes: string[] };
export type SignedIndex = { body: IndexBody; sig: string; cert: Cert; certSig: string };
export type Pin = { seq: number; epoch: number };

export const certify = (rootSecret: string, cert: Cert) => ({ cert, certSig: sigOf(cert, rootSecret) });
export const signIndex = (body: IndexBody, ciSecret: string, c: { cert: Cert; certSig: string }): SignedIndex => ({ body, sig: sigOf(body, ciSecret), ...c });

/** Client check. `pin` is the highest seq/epoch seen; `now` is Unix seconds. Returns the pin to store next, or why not. */
export function verifyIndex(doc: SignedIndex, root: string, pin: Pin = { seq: 0, epoch: 0 }, now = Date.now() / 1000): { ok: true; index: IndexBody; pin: Pin } | { ok: false; reason: string } {
  const no = (reason: string) => ({ ok: false as const, reason });
  if (!doc?.body || !doc.cert || typeof doc.sig !== "string") return no("malformed index");
  if (!okSig(doc.cert, doc.certSig, root)) return no("unknown signer: certificate not signed by the root key");
  if (doc.cert.expires <= now) return no("signer certificate expired");
  if (doc.cert.epoch < pin.epoch) return no("older signer certificate (rollback)");
  if (!okSig(doc.body, doc.sig, doc.cert.key)) return no("bad index signature");
  if (doc.body.expires <= now) return no("index expired (stale)");
  if (doc.body.seq < pin.seq) return no("older index (rollback)");
  return { ok: true, index: doc.body, pin: { seq: doc.body.seq, epoch: doc.cert.epoch } };
}
/** After a rotation the client must also drop certs that revoke or are older: a cert is dead if a newer cert revoked its key. */
export const revokedKeys = (certs: Cert[]): Set<string> => new Set(certs.flatMap((c) => c.revokes));
export const verifyAgainst = (doc: SignedIndex, root: string, pin: Pin, now: number | undefined, seenCerts: Cert[]) =>
  revokedKeys(seenCerts).has(doc.cert?.key) ? { ok: false as const, reason: "signer key revoked" } : verifyIndex(doc, root, pin, now);

/** What a client may install: an entry not taken down. */
export const available = (idx: IndexBody) => idx.entries.filter((e) => !idx.takedowns.some((t) => t.id === e.id && (!t.version || t.version === e.version)));

// ---- operations: each returns the next body with seq + 1 ----
export const emptyIndex = (expires: number): IndexBody => ({ seq: 0, expires, entries: [], takedowns: [] });
const bump = (b: IndexBody, expires: number, f: (x: IndexBody) => void): IndexBody => { const n = structuredClone(b); f(n); return { ...n, seq: b.seq + 1, expires }; };
const cmp = (a: string, b: string) => { const p = (v: string) => v.split("-")[0].split(".").map(Number), x = p(a), y = p(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
/** Publish or update. Refuses a version that is not higher than the newest listed one for that id (no silent replacement). */
export function publishEntry(b: IndexBody, m: PackageManifest, expires: number): IndexBody {
  const top = b.entries.filter((e) => e.id === m.id).sort((a, c) => cmp(c.version, a.version))[0];
  if (top && cmp(m.version, top.version) <= 0) throw new Error(`${m.id} ${m.version}: not newer than ${top.version}`);
  const size = m.files.reduce((s, f) => s + f.size, 0), hash = bytesToHex(sha256(enc({ ...m, signature: undefined })));
  return bump(b, expires, (n) => void n.entries.push({ id: m.id, kind: m.kind, version: m.version, sha256: hash, size, permissions: m.permissions ?? [], publisher: m.publisher }));
}
export const takedown = (b: IndexBody, t: Omit<Takedown, "at">, now: number, expires: number): IndexBody => bump(b, expires, (n) => void n.takedowns.push({ ...t, at: now }));
export const restore = (b: IndexBody, id: string, version: string | undefined, expires: number): IndexBody => bump(b, expires, (n) => void (n.takedowns = n.takedowns.filter((t) => !(t.id === id && t.version === version))));

// ---- scan: static checks before an entry is listed ----
export type Finding = { level: "block" | "review"; why: string };
const NATIVE_CODE = /\.(so|dll|dylib|node|exe|apk|ipa|jar|class|bin)$/i;
const RISKY: [RegExp, string][] = [[/\beval\s*\(/, "uses eval"], [/new\s+Function\s*\(/, "builds code at runtime"], [/child_process|require\(\s*["']fs["']\)/, "reaches the host shell or files"], [/\batob\([^)]{40,}\)/, "decodes a large hidden blob"]];
/** Permissions the code asks for (native ops and tool ids), checked against the manifest's. `tools` maps a tool id to its permission. */
export function scan(m: PackageManifest, files: Record<string, string | Uint8Array>, tools: Record<string, string> = {}): Finding[] {
  const out: Finding[] = [], declared = new Set(m.permissions ?? []), wanted = new Set<string>();
  const bad = manifestProblems(m);
  if (bad.length) out.push({ level: "block", why: `invalid manifest: ${bad[0]}` });
  else if (!verifyManifest(m)) out.push({ level: "block", why: "bad signature" });
  for (const f of m.files) {
    const data = files[f.path];
    if (NATIVE_CODE.test(f.path)) out.push({ level: "block", why: `${f.path}: native code is not allowed` });
    if (data === undefined) { out.push({ level: "block", why: `${f.path}: listed but missing` }); continue; }
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    if (bytes.length !== f.size || bytesToHex(sha256(bytes)) !== f.sha256) out.push({ level: "block", why: `${f.path}: size or sha256 differs from the manifest` });
    if (typeof data !== "string") continue;
    for (const [, k] of data.matchAll(/"native"\s*:\s*"([^"]+)"/g)) { const p = NATIVE[k]; if (p) wanted.add(p); }
    for (const [, t] of data.matchAll(/"tool"\s*:\s*"([^"]+)"/g)) if (tools[t]) wanted.add(tools[t]);
    for (const [re, why] of RISKY) if (re.test(data)) out.push({ level: "review", why: `${f.path}: ${why}` });
    for (const [, u] of data.matchAll(/["'](http:\/\/[^"']+)["']/g)) out.push({ level: "review", why: `${f.path}: plain http address ${u.slice(0, 60)}` });
  }
  for (const p of wanted) if (!declared.has(p)) out.push({ level: "block", why: `code uses "${p}" but the manifest does not declare it` });
  for (const p of declared) if (!wanted.has(p)) out.push({ level: "review", why: `declares "${p}" but nothing in the code uses it` });
  return out;
}

// ---- review queue + ratings (separate files; ratings are unsigned) ----
export type QueueItem = { id: string; version: string; findings: Finding[]; status: "pending" | "approved" | "rejected"; at: number };
export type Queue = QueueItem[];
/** block -> rejected (never listed); review -> queued; none -> publish now. */
export const verdict = (f: Finding[]): "publish" | "review" | "reject" => (f.some((x) => x.level === "block") ? "reject" : f.length ? "review" : "publish");
export const enqueue = (q: Queue, m: PackageManifest, findings: Finding[], at: number): Queue => [...q.filter((x) => !(x.id === m.id && x.version === m.version)), { id: m.id, version: m.version, findings, status: "pending", at }];
export const decide = (q: Queue, id: string, version: string, status: "approved" | "rejected"): Queue => {
  if (!q.some((x) => x.id === id && x.version === version && x.status === "pending")) throw new Error(`nothing pending for ${id} ${version}`);
  return q.map((x) => (x.id === id && x.version === version ? { ...x, status } : x));
};
export type Ratings = Record<string, { count: number; sum: number; avg: number }>;
export function rate(r: Ratings, id: string, stars: number): Ratings {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error("stars are 1 to 5");
  const c = (r[id]?.count ?? 0) + 1, s = (r[id]?.sum ?? 0) + stars;
  return { ...r, [id]: { count: c, sum: s, avg: Math.round((s / c) * 100) / 100 } };
}
