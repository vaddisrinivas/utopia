import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";

/**
 * Sync deltas (docs/maintainer/sync-format.md): after a full snapshot, a device sends only the cells it changed, sealed and numbered like any
 * blob. A device that missed some pulls the snapshot and every delta since; merges are idempotent, so duplicates and any order are harmless.
 * Tag ut5 marks a delta (ut4 stays the snapshot); its associated data "spaceId:rev:delta" binds it to its place in the log, and an
 * older build, which refuses any tag after ut4, says "update this device" rather than merge wrong.
 */
type Json = unknown;
export const TAGD = "75743500";
const enc = new TextEncoder(), dec = new TextDecoder();
const aad = (id: string, rev: number) => enc.encode(`${id}:${rev}:delta`);
const unhex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
export function sealDelta(key: Uint8Array, changes: Json, id: string, rev: number) {
  const nonce = randomBytes(12);
  return TAGD + bytesToHex(nonce) + bytesToHex(gcm(key, nonce, aad(id, rev)).encrypt(enc.encode(JSON.stringify(changes))));
}
/** The changes in a delta, or a throw when it isn't the one sealed for this space and revision. */
export function openDelta(key: Uint8Array, blob: string, id: string, rev: number): Json {
  if (!blob.startsWith(TAGD)) throw new Error("not a sync delta");
  const b = unhex(blob.slice(TAGD.length));
  return JSON.parse(dec.decode(gcm(key, b.slice(0, 12), aad(id, rev)).decrypt(b.slice(12))));
}

type Stamp = [Json, string, ...unknown[]]; // [value, time, hash]
type Level<T> = Record<string, [T, ...unknown[]]>;
type Cells = Level<Record<string, Stamp>>;
type Content = [[Record<string, [Cells, ...unknown[]]>, ...unknown[]], ...unknown[]]; // MergeableStore.getMergeableContent(): [tables, values]
/**
 * What `mine` holds that `theirs` doesn't: every cell that is missing there or newer here, in the shape applyMergeableChanges takes; null when
 * nothing. Only tables are walked (crdt.ts keeps the library in one table, conflict history in another, and no values). A cell's time is a hybrid-logical-clock
 * string, so comparing two as text orders them.
 */
const FLOORS = "f"; // compaction floors (crdt.ts) travel only in snapshots: taking one makes a device drop what the content lacks, and a delta lacks nearly everything
export function diff(mine: Json, theirs: Json): Json | null {
  const [mt] = mine as Content, [tt] = theirs as Content, out: Record<string, [Record<string, [Record<string, [Json, string]>]>]> = {};
  let n = 0;
  for (const [t, [rows]] of Object.entries(mt[0])) if (t !== FLOORS) for (const [r, [cells]] of Object.entries(rows as Cells)) for (const [c, [v, at]] of Object.entries(cells)) {
    const was = (tt[0][t]?.[0] as Cells | undefined)?.[r]?.[0][c];
    if (was && was[1] >= at) continue;
    ((out[t] ??= [{}])[0][r] ??= [{}])[0][c] = [v, at];
    n++;
  }
  return n ? [[out], [{}], 1] : null;
}

/**
 * Whether `theirs` has every cell of `mine`, with the same value and written no earlier. The rest of a stamp (a counter and a hash of the store's
 * id) is left out: two stores that fill in one value at the same time differ there and nowhere else, and that is nothing to send.
 */
export function covers(theirs: Json, mine: Json): boolean {
  const [mt] = mine as Content, [tt] = theirs as Content, time = (at: string) => at.slice(0, 7);
  return Object.entries(mt[0]).every(([t, [rows]]) => Object.entries(rows as Cells).every(([r, [cells]]) => Object.entries(cells).every(([c, [v, at]]) => {
    const was = (tt[0][t]?.[0] as Cells | undefined)?.[r]?.[0][c];
    return !!was && was[0] === v && time(was[1]) >= time(at);
  })));
}

/** When a device sends a snapshot instead of a delta: the log is long, or its deltas already weigh as much as the snapshot they would be applied to. */
export const DELTA_N = 50;
export const snapshotDue = (log: { n?: number; bytes?: number; size?: number }, next: number) => (log.n ?? 0) + 1 > DELTA_N || (log.bytes ?? 0) + next > (log.size ?? 0);
