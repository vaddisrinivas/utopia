import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";

/**
 * End-to-end encrypted sync. Every device with the same sync code shares one encrypted snapshot on a relay.
 * The relay only ever sees a random-looking space id, a revision number and ciphertext.
 * Merges are three-way against the last synced snapshot, so edits on two devices both survive.
 */
type Json = unknown;
type Obj = Record<string, Json>;
const isObj = (v: Json): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);
const idList = (v: Json): v is { id: Json }[] => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && x.id !== undefined);
const index = (l: Json) => new Map((Array.isArray(l) ? l : []).filter(isObj).map((x) => [JSON.stringify(x.id), x]));

/** base → mine and base → theirs; keep both sides' changes. Lists of {id} items merge item by item. Clashes keep mine. */
export function merge3(base: Json, mine: Json, theirs: Json): Json {
  if (same(mine, theirs) || same(base, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {}, out: Obj = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const inM = k in mine, inT = k in theirs, inB = k in b;
      if (inM && inT) out[k] = merge3(b[k], mine[k], theirs[k]);
      else if (inM ? !inB || !same(b[k], mine[k]) : !inB || !same(b[k], theirs[k])) out[k] = inM ? mine[k] : theirs[k]; // added, or changed while the other side deleted
    }
    return out;
  }
  if ((idList(mine) || idList(theirs)) && Array.isArray(mine) && Array.isArray(theirs)) {
    const B = index(base), M = index(mine), T = index(theirs);
    const keep = (k: string) => (M.has(k) && T.has(k)) || !B.has(k); // deleted on either side → gone
    const fresh = [...T.keys()].filter((k) => !M.has(k) && !B.has(k)); // new over there: newest first, like apps add them
    return [...fresh.map((k) => T.get(k)), ...[...M.keys()].filter(keep).map((k) => (T.has(k) ? merge3(B.get(k), M.get(k), T.get(k)) : M.get(k)))];
  }
  return mine;
}

/**
 * Library snapshots merge with merge3 plus three optional fields; snapshots without them merge as before.
 * - changed: app id → when that app's data last changed on a device. Where both sides changed one value, the side that
 *   changed the app last wins (ties go by content), so every device ends up the same whichever synced first.
 *   The losing values go to `conflicts`.
 * - gone: "app" or "app/list/id" → when it was deleted, found by comparing the base with this device. Without a base
 *   (a device that lost its last-sync memory) marked things are dropped instead of coming back; a merge with a base
 *   trusts merge3, so a thing still there afterwards was re-added and its marker goes.
 * Markers and conflicts are pruned after 90 days.
 * - locks: per-app keys wrapped by the sync key (applock.ts). With a `box`, a locked app's sealed data is opened where this
 *   device holds its key, merged like any other, and sealed again, its clashes too.
 */
export type Conflict = { app: string; path: string; other: Json; at: number };
/** Sealed app data (applock.ts): `key` opens and seals one app's data on this device, or is null without its key. */
export type Box = { sealed(v: Json): boolean; key(id: string, wraps: Json[]): { open(v: Json): Json; seal(v: Json): Json } | null };
type Snap = Obj & { order?: Json; apps?: Obj; data?: Obj; grants?: Json; signers?: Json; locks?: Obj; changed?: Record<string, number>; gone?: Record<string, number>; conflicts?: Conflict[] };
const KEEP = 90 * 864e5;
const seg = (id: Json) => (typeof id === "string" ? id : JSON.stringify(id));
/** Paths of every {id} item in a value ("notes/pages/7"), nested lists included. */
function items(v: Json, p: string, out = new Set<string>()) {
  if (idList(v)) v.forEach((x) => (out.add(`${p}/${seg(x.id)}`), items(x, `${p}/${seg(x.id)}`, out)));
  else if (isObj(v)) for (const k of Object.keys(v)) items(v[k], `${p}/${k}`, out);
  return out;
}
const drop = (v: Json, p: string, gone: Record<string, number>): Json =>
  idList(v) ? v.filter((x) => typeof gone[`${p}/${seg(x.id)}`] !== "number").map((x) => drop(x, `${p}/${seg(x.id)}`, gone))
  : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, drop(x, `${p}/${k}`, gone)])) : v;
/** Where both sides changed one value differently (walks like merge3): merge3 keeps a's, b's is the loser. */
function clashes(base: Json, a: Json, b: Json, p: string, out: { path: string; other: Json }[] = []) {
  if (same(a, b) || same(base, a) || same(base, b)) return out;
  if (isObj(a) && isObj(b)) for (const k of Object.keys(a)) { if (k in b) clashes(isObj(base) ? base[k] : undefined, a[k], b[k], `${p}/${k}`, out); }
  else if ((idList(a) || idList(b)) && Array.isArray(a) && Array.isArray(b)) {
    const B = index(base), T = index(b);
    for (const [k, x] of index(a)) if (T.has(k)) clashes(B.get(k), x, T.get(k), `${p}/${seg(x.id)}`, out);
  } else out.push({ path: p, other: b });
  return out;
}
const latest = (a: Record<string, number> = {}, b: Record<string, number> = {}) => {
  const o = { ...a };
  for (const [k, t] of Object.entries(b)) o[k] = Math.max(t, o[k] ?? 0);
  return o;
};
const sorted = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => (x < y ? -1 : 1))); // same bytes on every device, so an unchanged library isn't pushed again

export function mergeSnapshots(base: Json, mine: Json, theirs: Json, now = Date.now(), box?: Box): Json {
  if (!isObj(mine) || !isObj(theirs)) return merge3(base, mine, theirs);
  const B = (isObj(base) ? base : {}) as Snap, M = mine as Snap, T = theirs as Snap;
  const lost = !Object.keys({ ...B.apps, ...B.data }).length; // no base: never synced, or lost its last-sync memory
  const changed = latest(M.changed, T.changed), gone = latest(M.gone, T.gone), found: Conflict[] = [];
  for (const id of Object.keys(B.apps ?? {})) if (M.apps && !M.apps[id]) gone[id] = now; // removed here since the last sync
  for (const [id, d] of Object.entries(B.data ?? {})) if (!M.apps || M.apps[id]) {
    const left = items(M.data?.[id], id);
    for (const p of items(d, id)) if (!left.has(p)) gone[p] = now; // deleted here since the last sync
  }
  // a goes first: the newer change, ties by content, so both devices pick the same side
  const first = (ta: number, tb: number, a: Json, b: Json) => (ta !== tb ? ta > tb : JSON.stringify(a ?? null) >= JSON.stringify(b ?? null));
  const rest = (s: Snap) => Object.fromEntries(Object.entries(s).filter(([k]) => !["data", "changed", "gone", "conflicts"].includes(k)));
  const top = (s: Snap) => Math.max(0, ...Object.values(s.changed ?? {}));
  const [a, b] = first(top(M), top(T), rest(M), rest(T)) ? [M, T] : [T, M];
  const out = merge3(rest(B), rest(a), rest(b)) as Snap;
  // A locked app's data: opened with this device's key and merged as below; a side already holding the result is kept as it is,
  // so the bytes stay put. Locked or not follows the data, merged three ways like a value (a device turning it off sends it in
  // the clear); unsure, it stays locked. Without the key one side wins whole, a locked one over one in the clear, the other a conflict.
  const locked = (id: string, b: Json, m: Json, t: Json, when: (s: Snap) => number) => {
    const k = box!.key(id, [M.locks?.[id], T.locks?.[id], B.locks?.[id]]), [sb, sm, st] = [b, m, t].map(box!.sealed);
    const lock = sm === st ? sm : sb === sm ? st : sb === st ? sm : true;
    let o: Json[] | undefined;
    try {
      o = k ? [b, m, t].map((v) => (box!.sealed(v) ? k.open(v) : v)) : undefined;
    } catch {
      o = undefined; // sealed under another key
    }
    if (k && o) {
      const [ob, om, ot] = o, [x, y] = first(when(M), when(T), om, ot) ? [om, ot] : [ot, om], v = merge3(ob, x, y);
      for (const c of clashes(ob, x, y, id)) found.push({ app: id, ...c, other: lock ? k.seal(c.other) : c.other, at: now });
      const kept = [m, t].filter((r, i) => same(v, o![i + 1]) && box!.sealed(r) === lock).sort((p, q) => (JSON.stringify(p) < JSON.stringify(q) ? -1 : 1))[0];
      return kept ?? (lock ? k.seal(v) : v);
    }
    if (same(m, t) || same(b, t)) return m;
    if (same(b, m)) return t;
    const [x, y] = sm !== st ? (sm ? [m, t] : [t, m]) : first(when(M), when(T), m, t) ? [m, t] : [t, m];
    found.push({ app: id, path: id, other: y, at: now });
    return x;
  };
  if (M.data || T.data) {
    const data: Obj = { ...(merge3(B.data, M.data ?? {}, T.data ?? {}) as Obj) };
    for (const id of Object.keys(data)) {
      const m = M.data?.[id], t = T.data?.[id], when = (s: Snap) => s.changed?.[id] ?? 0;
      if (m === undefined || t === undefined) continue;
      if (box && [B.data?.[id], m, t].some(box.sealed)) {
        data[id] = locked(id, B.data?.[id], m, t, when);
        continue;
      }
      const [x, y] = first(when(M), when(T), m, t) ? [m, t] : [t, m];
      data[id] = merge3(B.data?.[id], x, y);
      for (const c of clashes(B.data?.[id], x, y, id)) found.push({ app: id, ...c, at: now });
    }
    out.data = data;
  }
  if (lost) {
    const removed = Object.keys(out.apps ?? {}).filter((id) => gone[id] > (changed[id] ?? 0)); // unless used after it was removed
    const keep = (o: Json) => (isObj(o) ? Object.fromEntries(Object.entries(o).filter(([id]) => !removed.includes(id))) : o);
    if (removed.length) Object.assign(out, { order: Array.isArray(out.order) ? out.order.filter((id) => !removed.includes(id as string)) : out.order, apps: keep(out.apps), grants: keep(out.grants), signers: keep(out.signers), data: keep(out.data), ...(out.locks && { locks: keep(out.locks) }) });
    if (out.data) out.data = Object.fromEntries(Object.entries(out.data).map(([id, d]) => [id, drop(d, id, gone)]));
  }
  const here = new Set(Object.keys(out.apps ?? {}));
  for (const [id, d] of Object.entries(out.data ?? {})) items(d, id, here);
  for (const k of Object.keys(gone)) if (here.has(k) || now - gone[k] > KEEP) delete gone[k];
  const key = (c: Conflict) => `${c.app}\n${c.path}\n${c.at}`, had = new Set<string>();
  const conflicts = [...found, ...(M.conflicts ?? []), ...(T.conflicts ?? [])]
    .filter((c) => now - c.at <= KEEP && !had.has(key(c)) && !!had.add(key(c))).sort((x, y) => y.at - x.at).slice(0, 20);
  const vault = vaultMerge(M.vault, T.vault); // per entry the newer, never merged inside: each is sealed on its own
  if (vault) out.vault = vault;
  else delete out.vault;
  if (Object.keys(changed).length) out.changed = sorted(changed);
  if (Object.keys(gone).length) out.gone = sorted(gone);
  if (conflicts.length) out.conflicts = conflicts;
  return out;
}

const enc = new TextEncoder(), dec = new TextDecoder();
/** A sync code → the space id the relay sees and the key it never sees. */
export function space(code: string) {
  const key = pbkdf2(sha256, code.trim().toLowerCase().replace(/\s+/g, "-"), "utopia-sync-v1", { c: 60_000, dkLen: 32 });
  return { id: bytesToHex(sha256(new Uint8Array([...key, 1]))).slice(0, 32), key };
}
/**
 * New blobs: TAG + nonce + ciphertext, with "spaceId:rev" as AES-GCM additional data, so a blob only opens under the revision it was written for.
 * The relay gives a PUT at revision r the number r+1, so we seal for r+1 and a later GET reporting rev r+1 verifies it. Old blobs have no tag and no data.
 */
const TAG = "75743200"; // "ut2\0"; an old blob starts with a random nonce, so a clash is a 1-in-2^32 chance and open() falls back anyway
const aad = (id: string, rev: number) => enc.encode(`${id}:${rev}`);
const unhex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
export function seal(key: Uint8Array, value: Json, id?: string, rev?: number) {
  const nonce = randomBytes(12), data = enc.encode(JSON.stringify(value));
  if (id === undefined || rev === undefined) return bytesToHex(nonce) + bytesToHex(gcm(key, nonce).encrypt(data)); // old format
  return TAG + bytesToHex(nonce) + bytesToHex(gcm(key, nonce, aad(id, rev)).encrypt(data));
}
export function open(key: Uint8Array, blob: string, id?: string, rev?: number): Json {
  const old = () => { const b = unhex(blob); return JSON.parse(dec.decode(gcm(key, b.slice(0, 12)).decrypt(b.slice(12)))); };
  if (!blob.startsWith(TAG)) return old();
  const b = unhex(blob.slice(TAG.length));
  try {
    if (id === undefined || rev === undefined) throw new Error("revision unknown");
    return JSON.parse(dec.decode(gcm(key, b.slice(0, 12), aad(id, rev)).decrypt(b.slice(12))));
  } catch (e) {
    try { return old(); } catch { throw e; } // a legacy blob that happened to start with the tag
  }
}
/** A fresh, easy-to-type sync code: 6 random words' worth of entropy as groups of letters. */
export const newCode = () => bytesToHex(randomBytes(12)).match(/.{4}/g)!.join("-");

/** `seen` remembers, per space, the highest revision and whether a tagged blob was ever opened: after that an untagged one is a downgrade. */
type Seen = { get(): number; set(rev: number): void; tagged?(): boolean; tag?(): void };
/**
 * One round: pull, merge, push (retrying if another device pushed in between). Returns the merged snapshot.
 * `wrap` sits between the blob and the snapshot (shared.ts: a signed envelope): `open` may refuse or ignore what was pulled, `seal` wraps what is pushed.
 */
export type Wrap = { open(theirs: Json, rev: number): Json; seal(merged: Json, rev: number): Json };
/**
 * Where a space's one blob lives: `get` the newest and its revision; `put` a blob for revision rev+1, false if another device wrote rev+1 first.
 * `fork`: a write this device thought had stood was replaced by another device's at the same revision (relays without compare-and-swap).
 */
export type Io = { get(): Promise<{ rev: number; blob?: string; fork?: boolean }>; put(rev: number, blob: string): Promise<boolean> };
/** A relay over HTTP (scripts/relay.mts): GET and PUT /s/<id>, 409 when the revision moved on. */
export const httpIo = (relay: string, id: string): Io => {
  const url = `${relay.replace(/\/$/, "")}/s/${id}`;
  return {
    get: () => fetch(url).then((r) => (r.ok ? r.json() : { rev: 0 })),
    put: async (rev, blob) => {
      const put = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob }) });
      if (put.ok || put.status === 409) return put.ok;
      throw new Error(`Sync relay said ${put.status}`);
    },
  };
};
export async function syncOnce(relay: string | Io, code: string, base: Json, mine: Json, s = space(code), seen?: Seen, box?: Box, wrap?: Wrap): Promise<Json> {
  const io = typeof relay === "string" ? httpIo(relay, s.id) : relay;
  for (let tries = 0; tries < 4; tries++) {
    const got = await io.get();
    const tagged = got.blob?.startsWith(TAG);
    if (got.rev < (seen?.get() ?? 0) || (got.blob && !tagged && seen?.tagged?.())) throw new Error("The relay sent an older copy. If it was reset on purpose, use a new sync code.");
    const pulled = got.blob ? open(s.key, got.blob, s.id, got.rev) : base, theirs = got.blob && wrap ? wrap.open(pulled, got.rev) : pulled;
    seen?.set(got.rev);
    if (tagged) seen?.tag?.();
    const merged = mergeSnapshots(got.fork ? {} : base, mine, theirs, Date.now(), box); // a fork: no base, so neither side's changes read as deleted
    if (same(merged, theirs) && got.blob) return merged;
    const next = got.rev + 1; // the revision the relay will give this write
    if (await io.put(got.rev, seal(s.key, wrap ? wrap.seal(merged, next) : merged, s.id, next))) return seen?.set(next), seen?.tag?.(), merged;
  }
  throw new Error("Sync kept colliding: try again");
}

/** Merging two vaults: per entry the newer `at`, ties by blob, so both devices pick the same. */
/** Secrets and settings as vault.ts seals them: entry name → when it last changed and its sealed value. */
export type Vault = Record<string, { at: number; blob: string }>;
export function vaultMerge(a: unknown, b: unknown): Vault | undefined {
  const A = (a ?? {}) as Vault, B = (b ?? {}) as Vault, out: Vault = {};
  for (const n of [...new Set([...Object.keys(A), ...Object.keys(B)])].sort()) {
    const x = A[n], y = B[n];
    out[n] = !x ? y : !y ? x : x.at !== y.at ? (x.at > y.at ? x : y) : x.blob >= y.blob ? x : y;
  }
  return Object.keys(out).length ? out : undefined;
}
