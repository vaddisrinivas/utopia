// The default sync mailbox (docs/design/everywhere.md): a space's sealed blob on several public Nostr relays, so sync
// needs no server of ours. One NIP-78 replaceable event per space (d = the space id), signed by a key derived from the
// sync key, holds { rev, h } and the blob, or { v: 2, rev, h, n, p } and n parts (d = id:rev:h:i, p their hashes) when large: parts are named by what they
// hold, so two writers of one revision never mix (ADR 0115; a head without v: 2 names its parts id:rev:i). Relays see a random public key, a random id
// and ciphertext.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { sha256hex } from "@utopia/util/hash";
import { finalizeEvent, getPublicKey, type Event } from "nostr-tools/pure";
import { SimplePool } from "nostr-tools/pool";
import { b64, unb64 } from "@utopia/util/bytes";
import { relayAllowed } from "@utopia/net/egress";
import { Retryable, Unreadable } from "@utopia/runtime/session/ioErrors";
import type { Io } from "@utopia/runtime/session/sync";
import { UserError } from "@utopia/util/say";
import { tryParse } from "@utopia/util/json";
import { since } from "@utopia/util/time";

/** Free public relays that take NIP-78 app data up to tens of KB (checked 2026-12). One that's down is skipped; any one holding the newest copy is enough. */
const RELAYS = ["wss://nos.lol", "wss://relay.primal.net", "wss://relay.snort.social", "wss://offchain.pub"];
const KIND = 30078, PART = 32_000; // base64 characters an event carries: well under the relays' message limits
const SPACED = 30_000, TRIES = 3; // how long apart, and how many times, a space must be found broken before a device may write it again
export type Pool = Pick<SimplePool, "ensureRelay" | "publish">;
let shared: SimplePool | undefined;
const passedOn = new Map<string, number>(); // when a space was last put back (`again`), where there is no device store to note it (the Node runner)

type Head = { rev: number; h: string; n?: number; b?: string; v?: 2; p?: string[] };
const head = (e: Event): Head | null => {
  try {
    const c = JSON.parse(e.content) as Head;
    return Number.isInteger(c.rev) && typeof c.h === "string" ? c : null;
  } catch {
    return null;
  }
};
const hash = (b64s: string) => sha256hex(b64s).slice(0, 32);
const tagOf = (e: Event) => e.tags.find((t) => t[0] === "d")?.[1];
const newestFirst = (a: Event, b: Event) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1); // NIP-01: the lowest id breaks a tie
/** The content the head describes, from what each relay answered with; a stale or wrong copy of a part never stands in for the right one. */
function assemble(h: Head, names: string[], from: Event[][]): Event[] | null {
  const copies = names.map((name) => from.flat().filter((e) => tagOf(e) === name).sort(newestFirst));
  const whole = (parts: (Event | undefined)[]) => (parts.every(Boolean) && hash(parts.map((e) => e!.content).join("")) === h.h ? (parts as Event[]) : null);
  if (h.v === 2) return whole(copies.map((c, i) => c.find((e) => hash(e.content) === h.p?.[i])));
  // Old form, no hash per part: each relay's own set, then the newest of each name, then one part at a time swapped for its other copies
  const newest = copies.map((c) => c[0]);
  const sets = [...from.map((events) => names.map((name, i) => events.filter((e) => tagOf(e) === name).sort(newestFirst)[0] ?? newest[i])), newest];
  for (const set of sets) { const got = whole(set); if (got) return got; }
  for (let i = 0; i < copies.length; i++) for (const e of copies[i].slice(1)) { const got = whole(newest.map((x, j) => (j === i ? e : x))); if (got) return got; }
  return null;
}

export { isNostr } from "./nostrRoute";
const relaysOf = (relay: string) => (relay.startsWith("nostr:") ? relay.slice(6).split(",").map((r) => r.trim()).filter(Boolean) : RELAYS);

export function nostrIo(relay: string, s: { id: string; key: Uint8Array }, pool: Pool = (shared ??= new SimplePool()), wait = 1500, limit = 6000): Io {
  const relays = relaysOf(relay).filter(relayAllowed), sk = sha256(new Uint8Array([...s.key, 2])), author = getPublicKey(sk);
  /**
   * One question to every relay, each given `limit` ms. A relay counts as having answered only when its end-of-stored-events arrives in that time (the
   * pool's own querySync also ends for a relay it never reached), and with no answer at all the question fails: silence never reads as "nothing there".
   */
  const q = async (d: string[]) => {
    const answered: string[] = [];
    const from = await Promise.all(relays.map((url) => new Promise<Event[]>((done) => {
      const events: Event[] = [];
      let sub: { close(): void } | undefined, over = false;
      const end = (ok: boolean) => { if (over) return; over = true; clearTimeout(timer); if (ok) answered.push(url); sub?.close(); done(events); };
      const timer = setTimeout(() => end(false), limit);
      pool.ensureRelay(url, { connectionTimeout: limit }).then((r) => {
        if (over) return;
        sub = r.subscribe([{ kinds: [KIND], authors: [author], "#d": d }], { onevent: (e) => void events.push(e), oneose: () => end(true), onclose: () => end(false), eoseTimeout: limit * 2 });
        if (over) sub.close();
      }).catch(() => end(false));
    })));
    if (!answered.length) throw new Retryable("Can't reach any Nostr relay: none answered (unreachable). Try again");
    return { from, answered };
  };
  // Only a relay that just said what it holds is written to: one that was silent may hold something newer, and replacing it unread would lose it
  let heard: string[] = [];
  if (!relays.length) throw new UserError("This build allows none of these relays");
  let last = 0; // created_at of the newest head seen: a replacement must be later
  let top: Event | undefined; // the newest head's own event, for `again`
  const newest = async () => {
    const asked = await q([s.id]);
    heard = asked.answered;
    const heads = asked.from.flat().flatMap((e) => { const h = head(e); return h ? [{ e, h }] : []; });
    heads.sort((a, b) => b.h.rev - a.h.rev || newestFirst(a.e, b.e));
    last = Math.max(last, ...heads.map((x) => x.e.created_at));
    top = heads[0]?.e;
    return heads[0]?.h ?? null;
  };
  const sign = (d: string, content: string) => finalizeEvent({ kind: KIND, created_at: (last = Math.max(Math.floor(Date.now() / 1000), last + 1)), tags: [["d", d]], content }, sk);
  // What this device last wrote: if another device's write at that revision stands instead, ours was overtaken (relays keep the
  // later one), so the next merge must not read our changes as deleted on their side (fork: merged with no base)
  const MINE = `utopia:nostrMine:${s.id}`, ls = () => globalThis.localStorage;
  const mine = (): { rev: number; h: string } | null => { return tryParse(ls()?.getItem(MINE), null); };
  /**
   * Public relays forget what nobody touches. Reading the copy that stands is the moment to put it back where it has gone: the same signed events
   * go to every relay that answered again, at most once a day for a space (the relays keep the later of two equal ones, so it changes nothing where it is already).
   */
  const AGAIN = `utopia:nostrAgain:${s.id}`;
  const again = (events: Event[]) => {
    const now = Date.now();
    if (since(Number((ls() ? ls().getItem(AGAIN) : passedOn.get(AGAIN)) ?? 0), now) < 864e5) return;
    passedOn.set(AGAIN, now);
    ls()?.setItem(AGAIN, String(now));
    for (const e of events) void Promise.allSettled(pool.publish(heard, e)).catch(() => undefined);
  };
  const send = async (e: Event) => {
    const ok = (await Promise.allSettled(pool.publish(heard, e))).filter((r) => r.status === "fulfilled").length;
    if (!ok) throw new UserError("No Nostr relay took the sync: check your connection");
  };
  const STUCK = `utopia:nostrStuck:${s.id}`;
  /** Notes that the space was found broken in this way (`what`); tries close together count once. True from the third spaced one. */
  const stuck = (what: string) => {
    const now = Date.now(), had = tryParse<{ what: string; n: number; at: number } | null>(ls()?.getItem(STUCK), null);
    const next = had?.what !== what || had.at > now ? { what, n: 1, at: now } : now - had.at >= SPACED ? { what, n: had.n + 1, at: now } : had;
    ls()?.setItem(STUCK, JSON.stringify(next));
    return next.n >= TRIES;
  };
  return {
    forgets: true,
    async get() {
      const h = await newest();
      if (!h) return { rev: 0, ...(stuck("empty") && { stuck: true }) };
      let b = h.b, found: Event[] = [];
      if (h.n) {
        const names = Array.from({ length: h.n }, (_, i) => (h.v === 2 ? `${s.id}:${h.rev}:${h.h}:${i}` : `${s.id}:${h.rev}:${i}`));
        found = assemble(h, names, (await q(names)).from) ?? [];
        b = found.map((e) => e.content).join("");
      }
      if (!b || hash(b) !== h.h) throw new Unreadable("The newest sync hasn't reached every relay yet: try again in a moment", h.rev, stuck(`${h.rev}:${h.h}`));
      ls()?.removeItem(STUCK);
      if (top) again([...found, top]);
      const m = mine();
      return { rev: h.rev, blob: bytesToHex(unb64(b)), ...(m && m.rev === h.rev && m.h !== h.h && { fork: true }) };
    },
    async put(rev, blob) {
      const was = await newest();
      if (was && was.rev > rev) return false; // another device got there first: pull again
      const b = b64(hexToBytes(blob)), next = rev + 1, h = hash(b), n = b.length > PART ? Math.ceil(b.length / PART) : 0;
      const parts = Array.from({ length: n }, (_, i) => b.slice(i * PART, (i + 1) * PART));
      for (let i = 0; i < n; i++) await send(sign(`${s.id}:${next}:${h}:${i}`, parts[i]));
      await send(sign(s.id, JSON.stringify(n ? { v: 2, rev: next, h, n, p: parts.map(hash) } : { rev: next, h, b })));
      ls()?.setItem(MINE, JSON.stringify({ rev: next, h }));
      await new Promise((ok) => setTimeout(ok, wait)); // let the relays settle, then check that this write is the one that stands
      const now = await newest();
      return !now || now.rev < next || (now.rev === next && now.h === h);
    },
  };
}
