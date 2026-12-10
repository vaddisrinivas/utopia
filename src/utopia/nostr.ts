// The default sync mailbox (docs/design/everywhere.md): a space's sealed blob on several public Nostr relays, so sync
// needs no server of ours. One NIP-78 replaceable event per space (d = the space id), signed by a key derived from the
// sync key, holds { rev, h, n } and the blob, or splits it into n parts (d = id:rev:i) when large. Relays see a random
// public key, a random id and ciphertext.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { finalizeEvent, getPublicKey, type Event } from "nostr-tools/pure";
import { SimplePool } from "nostr-tools/pool";
import { b64, unb64 } from "./base64";
import type { Io } from "./sync";

/** Free public relays that take NIP-78 app data up to tens of KB (checked 2026-12). One that's down is skipped; any one holding the newest copy is enough. */
export const RELAYS = ["wss://nos.lol", "wss://relay.primal.net", "wss://relay.snort.social", "wss://offchain.pub"];
const KIND = 30078, PART = 32_000; // base64 characters an event carries: well under the relays' message limits
export type Pool = Pick<SimplePool, "querySync" | "publish">;
let shared: SimplePool | undefined;

type Head = { rev: number; h: string; n?: number; b?: string };
const head = (e: Event): Head | null => {
  try {
    const c = JSON.parse(e.content) as Head;
    return Number.isInteger(c.rev) && typeof c.h === "string" ? c : null;
  } catch {
    return null;
  }
};
const hash = (b64s: string) => bytesToHex(sha256(new TextEncoder().encode(b64s))).slice(0, 32);

/** "nostr", or "nostr:wss://a,wss://b" for your own relays. */
export const isNostr = (relay: string) => relay === "nostr" || relay.startsWith("nostr:");
const relaysOf = (relay: string) => (relay.startsWith("nostr:") ? relay.slice(6).split(",").map((r) => r.trim()).filter(Boolean) : RELAYS);

export function nostrIo(relay: string, s: { id: string; key: Uint8Array }, pool: Pool = (shared ??= new SimplePool()), wait = 1500): Io {
  const relays = relaysOf(relay), sk = sha256(new Uint8Array([...s.key, 2])), author = getPublicKey(sk);
  const q = (d: string[]) => pool.querySync(relays, { kinds: [KIND], authors: [author], "#d": d }, { maxWait: 6000 });
  let last = 0; // created_at of the newest head seen: a replacement must be later
  const newest = async () => {
    const heads = (await q([s.id])).flatMap((e) => { const h = head(e); return h ? [{ e, h }] : []; });
    heads.sort((a, b) => b.h.rev - a.h.rev || b.e.created_at - a.e.created_at || (a.e.id < b.e.id ? -1 : 1)); // NIP-01: the lowest id breaks a tie
    last = Math.max(last, ...heads.map((x) => x.e.created_at));
    return heads[0]?.h ?? null;
  };
  const sign = (d: string, content: string) => finalizeEvent({ kind: KIND, created_at: (last = Math.max(Math.floor(Date.now() / 1000), last + 1)), tags: [["d", d]], content }, sk);
  // What this device last wrote: if another device's write at that revision stands instead, ours was overtaken (relays keep the
  // later one), so the next merge must not read our changes as deleted on their side (fork: merged with no base)
  const MINE = `utopia:nostrMine:${s.id}`, ls = () => globalThis.localStorage;
  const mine = (): { rev: number; h: string } | null => { try { return JSON.parse(ls()?.getItem(MINE) ?? "null"); } catch { return null; } };
  const send = async (e: Event) => {
    const ok = (await Promise.allSettled(pool.publish(relays, e))).filter((r) => r.status === "fulfilled").length;
    if (!ok) throw new Error("No Nostr relay took the sync: check your connection");
  };
  return {
    async get() {
      const h = await newest();
      if (!h) return { rev: 0 };
      let b = h.b;
      if (h.n) {
        const parts = new Map((await q(Array.from({ length: h.n }, (_, i) => `${s.id}:${h.rev}:${i}`))).map((e) => [e.tags.find((t) => t[0] === "d")?.[1], e.content]));
        b = Array.from({ length: h.n }, (_, i) => parts.get(`${s.id}:${h.rev}:${i}`) ?? "").join("");
      }
      if (!b || hash(b) !== h.h) throw new Error("The newest sync hasn't reached every relay yet: try again in a moment");
      const m = mine();
      return { rev: h.rev, blob: bytesToHex(unb64(b)), ...(m && m.rev === h.rev && m.h !== h.h && { fork: true }) };
    },
    async put(rev, blob) {
      const was = await newest();
      if (was && was.rev > rev) return false; // another device got there first: pull again
      const b = b64(hexToBytes(blob)), next = rev + 1, h = hash(b), n = b.length > PART ? Math.ceil(b.length / PART) : 0;
      for (let i = 0; i < n; i++) await send(sign(`${s.id}:${next}:${i}`, b.slice(i * PART, (i + 1) * PART)));
      await send(sign(s.id, JSON.stringify(n ? { rev: next, h, n } : { rev: next, h, b })));
      ls()?.setItem(MINE, JSON.stringify({ rev: next, h }));
      await new Promise((ok) => setTimeout(ok, wait)); // let the relays settle, then check that this write is the one that stands
      const now = await newest();
      return !now || now.rev < next || (now.rev === next && now.h === h);
    },
  };
}
