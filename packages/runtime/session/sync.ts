import { gcm } from "@noble/ciphers/aes.js";
import { Retryable, Unreadable } from "./ioErrors";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";
import { argon2id } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { MergeableStore } from "tinybase";
import { relayAllowed } from "@utopia/net/egress";
import * as crdt from "@utopia/runtime/session/crdt";
import { covers, diff, openDelta, sealDelta, snapshotDue } from "@utopia/runtime/session/deltas";
import { netFetch } from "@utopia/net/fetch";
import { clone } from "@utopia/util/json";
export { Retryable, Unreadable };
const fetch = netFetch("sync", { gate: "relays" });

/**
 * End-to-end encrypted sync. Every device with the same sync code shares one sealed CRDT store (crdt.ts) on a relay.
 * The relay only ever sees a random-looking space id, a revision number and ciphertext.
 */
type Json = unknown;
const enc = new TextEncoder(), dec = new TextDecoder();
/** A sync code → the space id the relay sees and the key it never sees. */
export function space(code: string) {
  const key = pbkdf2(sha256, code.trim().toLowerCase().replace(/\s+/g, "-"), "utopia-sync-v1", { c: 60_000, dkLen: 32 });
  return { id: shaHex(new Uint8Array([...key, 1]), 32), key };
}
/**
 * Key derivation v2 (blob tag ut4): Argon2id (12 MiB, 3 passes, 1 lane: OWASP's low-memory setting; about 0.1 s on Node, memoised per code) turns the
 * code into a master secret; labelled HKDF then gives the relay-visible space id and the encryption key independently, so the id says nothing about the
 * key. `old` is the v1 space, kept so a v1 blob (and the v1 id on id-addressed relays) still opens.
 */
export type Space = { id: string; key: Uint8Array; old?: { id: string; key: Uint8Array } };
const spaces2 = new Map<string, Space>(), masters = new Map<string, Uint8Array>(), roots = new Map<string, Uint8Array>();
/** The Argon2id master secret of a sync code (memoised): what the code alone gives, used for spaces that stay open to every holder of the code (devicekeys.ts: the device list and join requests). */
export function codeMaster(code: string): Uint8Array {
  let m = masters.get(code);
  if (!m) masters.set(code, (m = argon2id(code.trim().toLowerCase().replace(/\s+/g, "-"), "utopia-sync-v2", { m: 12288, t: 3, p: 1, dkLen: 32 })));
  return m;
}
/** Per-device keys (devicekeys.ts): with a content key for a code, `space2(code)` derives from that random key instead of the code, so the code alone no longer opens the relay copy. */
export function setRoot(code: string, root?: Uint8Array) {
  const had = roots.get(code);
  if (had?.join() === root?.join()) return; // the same again: what was derived from it still holds
  if (root) roots.set(code, root); else roots.delete(code);
  spaces2.delete(code);
}
/** The `space2` encryption key a master secret (a content key, or the code's own) gives. */
export const keySpace = (master: Uint8Array) => hkdf(sha256, master, undefined, enc.encode("utopia/sync/v2/key"), 32);
/** The same from the code alone: what `space2` gave before device keys, for reading what was sealed then. */
export const codeSpace = (code: string) => keySpace(codeMaster(code));
export function space2(code: string): Space {
  let s = spaces2.get(code);
  if (!s) {
    const root = roots.get(code), master = root ?? codeMaster(code);
    s = { id: bytesToHex(hkdf(sha256, master, undefined, enc.encode("utopia/sync/v2/space-id"), 16)), key: keySpace(master), ...(!root && { old: space(code) }) };
    spaces2.set(code, s);
  }
  return s;
}
/**
 * New blobs: TAG + nonce + ciphertext, with "spaceId:rev" as AES-GCM additional data, so a blob only opens under the revision it was written for.
 * The relay gives a PUT at revision r the number r+1, so we seal for r+1 and a later GET reporting rev r+1 verifies it. Old blobs have no tag and no data.
 */
const TAG = "75743200", TAG3 = "75743300", TAG4 = "75743400", TAG6 = "75743600"; // ut6\0: a shared app's signed push since 2.8.8, whose content 2.8.7 would not check the version of (ADR 0173); // ut4\0: CRDT content under the v2 key (space2), which any older build refuses with "update this device". // "ut2\0" (a snapshot) and "ut3\0" (CRDT content: an older Utopia can't open it, and says so by failing rather than merging it wrong); an old blob starts with a random nonce, so a clash is a 1-in-2^32 chance and open() falls back anyway
const tagged = (b?: string) => !!b && (b.startsWith(TAG) || b.startsWith(TAG3) || b.startsWith(TAG4) || b.startsWith(TAG6));
const aad = (id: string, rev: number) => enc.encode(`${id}:${rev}`);
const unhex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
export function seal(key: Uint8Array, value: Json, id?: string, rev?: number, crdtContent: boolean | "v2" | "share" = false) {
  const nonce = randomBytes(12), data = enc.encode(JSON.stringify(value));
  if (id === undefined || rev === undefined) return bytesToHex(nonce) + bytesToHex(gcm(key, nonce).encrypt(data)); // old format
  return (crdtContent === "share" ? TAG6 : crdtContent === "v2" ? TAG4 : crdtContent ? TAG3 : TAG) + bytesToHex(nonce) + bytesToHex(gcm(key, nonce, aad(id, rev)).encrypt(data));
}
export function open(key: Uint8Array, blob: string, id?: string, rev?: number): Json {
  const old = () => { const b = unhex(blob); return JSON.parse(dec.decode(gcm(key, b.slice(0, 12)).decrypt(b.slice(12)))); };
  if (/^75743[57-9]00/.test(blob)) throw new crdt.Newer(); // a later format than this Utopia knows
  if (!tagged(blob)) return old();
  const b = unhex(blob.slice(TAG.length));
  try {
    if (id === undefined || rev === undefined) throw new Error("revision unknown");
    return JSON.parse(dec.decode(gcm(key, b.slice(0, 12), aad(id, rev)).decrypt(b.slice(12))));
  } catch (e) {
    try { return old(); } catch { throw e; } // a legacy blob that happened to start with the tag
  }
}
/** Opens a blob under the key its tag says: ut4 under the v2 key, anything older under `old` (with the v1 id as associated data). */
export const openFor = (s: Space, blob: string, rev: number): Json => (s.old && !blob.startsWith(TAG4) ? open(s.old.key, blob, s.old.id, rev) : open(s.key, blob, s.id, rev));
/** A shared app's push that an older Utopia made. */
export const latePush = (blob: string) => !blob.startsWith(TAG6);
/** A fresh, easy-to-type sync code: 6 random words' worth of entropy as groups of letters. */
export const newCode = () => bytesToHex(randomBytes(12)).match(/.{4}/g)!.join("-");

/** `seen` remembers, per space, the highest revision and whether a tagged blob was ever opened: after that an untagged one is a downgrade. `moved`: the v1 space carries the upgrade marker (confirmed), so it needs no more looking at. */
type Seen = { get(): number; set(rev: number): void; had?(): boolean; tagged?(): boolean; tag?(): void; size?(used: number, limit: number): void; /** keeps a shared copy that doesn't open before it is written over; a throw stops the round */ aside?(blob: string): void; moved?(): boolean; move?(): void };
/**
 * `had`: this device has finished a round before, which (with a revision seen and something in the store) lets it write over a space nobody can read.
 * `wrap` sits between the blob and the store (shared.ts: a signed envelope): `open` turns what was pulled into what is taken in (or `{}` to ignore it),
 * `seal` wraps what is pushed, `stale` says the wrapper has something of its own to publish even when the content is unchanged.
 */
export type Wrap = { open(theirs: Json, rev: number, late: boolean): Json; seal(wire: Json, rev: number): Json; stale?(): boolean };
/**
 * Where a space's one blob lives: `get` the newest and its revision; `put` a blob for revision rev+1, false if another device wrote rev+1 first.
 * `fork`: a write this device thought had stood was replaced by another device's at the same revision (relays without compare-and-swap).
 */
export type Io = {
  /** A mailbox that can lose what it holds (the public Nostr relays): finding it empty or unreadable is then not a rollback (`Unreadable`). */
  forgets?: boolean;
  /** The other device itself, not a mailbox: one with an older Utopia is refused (crdt.ts `late`). */
  live?: boolean;
  get(): Promise<{ rev: number; blob?: string; fork?: boolean; stuck?: boolean; size?: number; limit?: number }>; put(rev: number, blob: string): Promise<boolean>;
  /** A transport that keeps a log (the HTTP relay): `pull` the snapshot (if `since` is before it) and the deltas after `since`; `append` a delta for revision rev+1, "full" when it wants a snapshot instead. `at` names the mailbox. */
  at?: string; pull?(since: number): Promise<Pulled>; append?(rev: number, blob: string): Promise<boolean | "full">;
};
export type Pulled = { rev: number; snap?: { rev: number; blob: string }; deltas?: { rev: number; blob: string }[]; size?: number; limit?: number; n?: number; bytes?: number };
/** Refuses before sending a blob the relay would refuse (413), naming the limit. */
const fits = (sealed: string, limit?: number) => {
  if (limit && sealed.length > limit) throw new Error(`Your synced data (${(sealed.length / 1e6).toFixed(1)} MB) is over this relay's ${(limit / 1e6).toFixed(0)} MB limit: remove large items, or use a relay with a higher limit`);
};
/** A relay over HTTP (scripts/relay.mts): GET and PUT /s/<id>, 409 when the revision moved on; with a log (`?since=`, deltas) unless `log` is off. */
/** The relay's copy is older than one this device has seen: a rollback, or another round of this device that went ahead meanwhile. */
export class Older extends Error {
  constructor() { super("The relay sent an older copy. If it was reset on purpose, use a new sync code."); }
}
/** The space from before the key upgrade, read so an older device's edits are not stranded. One that can't be put together (`stuck`) must not stop the space in use: it is asked for again every round. */
const before = (io: Io) => io.get().catch((e) => { if (e instanceof Unreadable && e.stuck) return undefined; throw e; });
/** A 200 that isn't the relay's own answer (a captive portal, a proxy's page) stores and says nothing. */
const answer = async (r: Response, ok: (j: { rev?: unknown }) => boolean) => {
  const j = await r.json().catch(() => null);
  if (!j || !ok(j)) throw new Retryable("That answer didn't come from the sync relay: this network may want a sign-in. Your changes stay here");
  return j;
};
/** Whether there is anything here worth writing back: an empty device never rebuilds a space. */
const holds = (store: MergeableStore) => Object.values(crdt.snapshot(store) as Record<string, unknown>).some((v) => !!v && typeof v === "object" && Object.keys(v).length > 0);
/**
 * The newest blob, or leave to write over a space nobody can read (ADR 0115). Only a device that has seen it, finished a round and holds something
 * gets that leave: it writes the revision after the newest it knows of, and every other device merges its own content back in.
 */
async function latest(io: Io, seen: Seen | undefined, store: MergeableStore): Promise<Awaited<ReturnType<Io["get"]>> & { rebuild?: boolean }> {
  const floor = seen?.get() ?? 0, may = () => floor > 0 && !!seen?.had?.() && holds(store);
  try {
    const got = await io.get();
    if (got.rev || !io.forgets || !floor) return got;
    // the relays that answered hold nothing: they may have dropped it, or be the ones that never got it
    if (got.stuck && may()) return { rev: Math.max(floor, Math.floor(Date.now() / 1000)), rebuild: true }; // the old count is gone: the clock is above any other device's
    throw new Retryable("The relays that answered don't have your sync yet: try again in a moment");
  } catch (e) {
    if (e instanceof Unreadable && e.stuck && may()) return { rev: Math.max(e.rev, floor), rebuild: true };
    throw e;
  }
}
/** A GET of the relay: only a 404 is "no such space"; any other refusal or a dead network is retryable. */
const read = async (url: string) => {
  const r = await fetch(url).catch((e) => { throw new Retryable(`Sync relay unreachable: ${e instanceof Error ? e.message : "no connection"}. Try again`); });
  if (r.status === 404) return noted(url, 0), { rev: 0 };
  if (!r.ok) throw new Retryable(`Sync relay said ${r.status}. Try again in a moment`);
  const got = await answer(r, (j) => Number.isInteger(j.rev));
  noted(url, got.rev);
  return got;
};
/** Who listens to what is read: every space at the revision it had when first read, so one that was written to since, here or elsewhere, has moved. */
const ears = new Set<Map<string, number>>(), spaceOf = (url: string) => url.replace(/\?since=\d+$/, "");
const noted = (url: string, rev: number) => ears.forEach((e) => e.has(spaceOf(url)) || e.set(spaceOf(url), rev));
/** Listens to every round until `stop`: another one that runs meanwhile only adds spaces. */
export function listenIn(): { at: Map<string, number>; stop(): void } {
  const at = new Map<string, number>();
  ears.add(at);
  return { at, stop: () => void ears.delete(at) };
}
/** Whether each of these spaces is at the revision it was; the relay answers with a number instead of the content. One that doesn't answer fails as the round itself would, before any work is done for it. */
export async function unmoved(at: Map<string, number>): Promise<boolean> {
  for (const [url, rev] of at) if ((await read(rev ? `${url}?since=${rev}` : url)).rev !== rev) return false;
  return true;
}
export const httpIo = (relay: string, id: string, log = true): Io => {
  if (!relayAllowed(relay)) throw new Error("This build doesn't allow that sync relay");
  const url = `${relay.replace(/\/$/, "")}/s/${id}`;
  return {
    get: () => read(url),
    ...(log && {
      at: url,
      pull: (since: number) => read(`${url}?since=${since}`),
      append: async (rev: number, blob: string) => {
        const put = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob, delta: true }) });
        if (put.ok) return !!(await answer(put, (j) => j.rev === rev + 1));
        if (put.status === 409) return false;
        if (put.status === 413 && (await put.json().catch(() => ({}))).error === "compact") return "full" as const;
        throw new Error(`Sync relay said ${put.status}`);
      },
    }),
    put: async (rev, blob) => {
      const put = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob }) });
      if (put.ok) return !!(await answer(put, (j) => j.rev === rev + 1));
      if (put.status === 409) return false;
      throw new Error(put.status === 413 ? "Your synced data is over this relay's size limit: sync can't continue until it is smaller (remove large items, or use a relay with a higher limit)" : `Sync relay said ${put.status}`);
    },
  };
};
/**
 * One round on `store` (crdt.ts; the caller has put this device's edits in): pull, merge the relay's content in, and push the store back sealed
 * unless the relay already holds all of it, retrying if another device pushed in between. A snapshot an older device wrote is filled in, never overwriting.
 */
export async function syncCrdt(relay: string | Io, s: Space, store: MergeableStore, seen?: Seen, wrap?: Wrap, legacy?: Io): Promise<void> {
  const io = typeof relay === "string" ? httpIo(relay, s.id) : relay, v2 = !!s.old; // v2: a space2 (ut4 blobs, v1 content upgraded on the way)
  const lio = v2 ? legacy ?? (typeof relay === "string" ? httpIo(relay, s.old!.id) : undefined) : undefined; // where the v1 space lives when it has its own address (id-addressed relays); same-mailbox transports (Google, folder) tell v1 from v2 by the tag
  if (io.pull && io.append && !wrap) {
    // the log path only while the v1 space has nothing for this device to take in; otherwise the whole-blob path below migrates it (and re-reads it every round until its marker is confirmed)
    const v1 = lio && !seen?.moved?.() ? await before(lio) : undefined;
    if (v1?.blob?.startsWith(TAG4)) seen?.move?.();
    if (!v1?.blob || v1.blob.startsWith(TAG4)) return syncLog(io, s, store, seen, () => syncCrdt({ get: io.get, put: io.put }, s, store, seen, wrap, lio)); // a log: deltas; otherwise one blob, below
  }
  for (let tries = 0; ; tries++) {
    const got = await latest(io, seen, store);
    if ((!got.rebuild && got.rev < (seen?.get() ?? 0)) || (got.blob && (v2 ? !got.blob.startsWith(TAG4) : !tagged(got.blob)) && seen?.tagged?.())) throw new Older();
    // The v1 space is read every round until its upgrade marker is confirmed (seen to be there, or written), so an older device's edits are never stranded
    const old = lio && !seen?.moved?.() ? await before(lio) : undefined, v1 = old?.blob && !old.blob.startsWith(TAG4) ? old : undefined; // a v1 space with content no v2 device has taken yet
    if (old?.blob?.startsWith(TAG4)) seen?.move?.();
    // A shared space others can write: what can't be opened is ignored like an unsigned push, and the next write replaces it. A later format still stops the round.
    const pull = () => { try { return openFor(s, got.blob!, got.rev); } catch (e) { if (!wrap || e instanceof crdt.Newer) throw e; seen?.aside?.(got.blob!); return undefined; } };
    const latePushed = !!wrap && !!got.blob && latePush(got.blob), pulled = got.blob ? pull() : {}, theirs = pulled === undefined ? {} : got.blob && wrap ? wrap.open(pulled, got.rev, latePushed) : pulled;
    if (!got.rebuild) seen?.set(got.rev);
    if (got.size && got.limit) seen?.size?.(got.size, got.limit);
    if (v2 ? got.blob?.startsWith(TAG4) : tagged(got.blob)) seen?.tag?.();
    const late = wrap ? latePushed : crdt.late(theirs, io.live), their = crdt.load();
    crdt.take(store, theirs);
    crdt.take(their, theirs, undefined, { mirror: true });
    if (v1) crdt.take(store, openFor(s, v1.blob!, v1.rev)); // the v1 content fills in, never overwriting
    if (got.blob && "crdt" in (theirs as object) && covers(their.getMergeableContent(), store.getMergeableContent()) && !wrap?.stale?.() && !(v2 && !got.blob.startsWith(TAG4)) && !late && !v1) return; // the relay already holds all of it, in the newest format
    const next = got.rev + 1; // the revision the relay will give this write
    const w = crdt.wire(store);
    const sealed = seal(s.key, wrap ? wrap.seal(w, next) : w, s.id, next, wrap ? "share" : v2 ? "v2" : true);
    fits(sealed, got.limit);
    if (await io.put(got.rev, sealed)) {
      const back = await io.get();
      if (back.rev < next && !back.fork) throw new Error("The relay said it saved this but doesn't have it. Nothing was lost here: sync again, or use another relay."); // a relay that drops a write and says yes: found now, while this device still holds the edit as unsent
      void (seen?.set(next), seen?.tag?.());
      // v1 devices on the old address now find a blob they can't open and say "update this device", instead of carrying on in a space nobody reads
      if (v1) {
        if (!(await lio!.put(v1.rev, TAG4 + bytesToHex(randomBytes(16))))) { if (tries >= 3) throw new Error("Sync kept colliding: try again"); continue; } // an old device wrote first: read the v1 space again
        seen?.move?.();
      }
      return;
    }
    if (tries >= 3) throw new Error("Sync kept colliding: try again");
  }
}
/** A mailbox other devices read as one blob (shared.ts: an owner's inbox): written whole, never as deltas. */
export const wholeIo = (relay: string, id: string) => httpIo(relay, id, false);
/**
 * One round on a transport with a log (`io.pull`): what the relay holds is a snapshot and deltas, each opened under its own revision. A device pulls
 * only what it lacks (everything the first time in a session; the snapshot again when another device compacted past it), takes it in, and sends
 * just the cells the relay lacks as a delta, or a full snapshot when the log is long (deltas.ts). `mirror` is what the relay holds as of a revision,
 * kept in memory, so the next round pulls only the new deltas. A relay that doesn't answer with a log, or has nothing yet, gets the one-blob round
 * (`whole`), which is also where a v1 space is upgraded. Shared apps (a `wrap`) stay whole.
 */
const mirror = new Map<string, { rev: number; their: MergeableStore }>();
/** What the relay holds as this app last saw it, while `store` still holds all of it or lets it wait for a slow clock. What waits is taken in from here, not pulled again each round. */
function trusted(kept: { rev: number; their: MergeableStore } | undefined, floor: number, store: MergeableStore) {
  if (!kept || kept.rev < floor) return;
  const their = kept.their.getMergeableContent();
  if (diff(crdt.letIn(their), crdt.withHeld(store))) return;
  if (diff(their, store.getMergeableContent())) crdt.take(store, clone({ crdt: their }) as Json);
  return kept;
}
async function syncLog(io: Io, s: Space, store: MergeableStore, seen: Seen | undefined, whole: () => Promise<void>) {
  const v2 = !!s.old, at = `${io.at}:${s.id}`, lost = "The relay lost part of your sync history. If it was reset on purpose, use a new sync code.";
  for (let tries = 0; ; tries++) {
    const floor = seen?.get() ?? 0, had = trusted(mirror.get(at), floor, store), // trusted only while this store still holds all of it (a restored or replaced store pulls everything again)
      since = had?.rev ?? 0, got = await io.pull!(since);
    if (!got.rev || !got.deltas) return whole();
    if (got.rev < Math.max(since, floor) || (got.snap && (v2 ? !got.snap.blob.startsWith(TAG4) : !tagged(got.snap.blob)) && seen?.tagged?.())) throw new Older();
    if (!got.snap && !since) throw new Error(lost);
    let rev = got.snap?.rev ?? since;
    for (const d of got.deltas) if (d.rev !== ++rev) throw new Error(lost);
    if (rev !== got.rev) throw new Error(lost);
    const their = got.snap || !had ? crdt.load() : had.their, take = (c: Json, onto?: crdt.Content) => (crdt.take(store, c, undefined, { onto }), crdt.take(their, c, undefined, { mirror: true, onto }));
    const snap = got.snap && openFor(s, got.snap.blob, got.snap.rev);
    if (snap) take(snap);
    for (const d of got.deltas) take({ crdt: openDelta(s.key, d.blob, s.id, d.rev) }, their.getMergeableContent() as crdt.Content); // a device sends its changes once it has all before them
    const late = crdt.late(snap, false, their.getMergeableContent() as crdt.Content);
    seen?.set(got.rev);
    seen?.tag?.();
    if (got.size && got.limit) seen?.size?.(got.size, got.limit);
    mirror.set(at, { rev: got.rev, their });
    const out = diff(store.getMergeableContent(), their.getMergeableContent()), old = late || (!!got.snap && v2 && !got.snap.blob.startsWith(TAG4)); // a snapshot in an older format is sent again in the newest
    if (!out && !old) return;
    const next = got.rev + 1, delta = out ? sealDelta(s.key, out, s.id, next) : "";
    if (out && !old && !snapshotDue(got, delta.length)) {
      const done = await io.append!(got.rev, delta);
      if (done === true) return void (their.applyMergeableChanges(out as never), mirror.set(at, { rev: next, their }), seen?.set(next));
      if (done === false) { if (tries >= 3) throw new Error("Sync kept colliding: try again"); continue; }
    }
    const sent = crdt.wire(store), sealed = seal(s.key, sent, s.id, next, v2 ? "v2" : true);
    fits(sealed, got.limit);
    if (await io.put(got.rev, sealed)) {
      const now = crdt.load(); // what was sent, with what waits here for the clock: from there it is let in later
      crdt.take(now, sent as unknown as Json, undefined, { mirror: true });
      return void (mirror.set(at, { rev: next, their: now }), seen?.set(next));
    }
    if (tries >= 3) throw new Error("Sync kept colliding: try again");
  }
}
export type Vault = Record<string, { at: number; blob: string }>;
