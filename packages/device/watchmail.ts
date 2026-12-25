// A watch on its own (ADR 0057): an LTE or Wi-Fi watch with the phone out of reach reads the glance and sends its asks through the relay's mailbox
// (the same /signal route jobs use), sealed end to end. The watch makes its own x25519 key; the phone pairs it over the trusted watch link (WatchConnectivity,
// the Data Layer) and gives it a room name and an ask key only the two of them know. The relay sees sizes and times, never words (ADR 0020). The watch is not
// in the device ring: the ring's history and key epochs are a port of devicekeys.ts to Swift and Kotlin for no gain here, and a pairing ended on the watch is ended for good (a new one has new keys).
import { hmac } from "@noble/hashes/hmac.js";
import { shaHex } from "@utopia/util/hash";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/hashes/utils.js";
import { newKey, openWithKey, sealToKey } from "@utopia/sync/devicekeys";
import { roomOf } from "@utopia/sync/live";
import { decodeAsk, type WatchAsk } from "./watch";

/** What the phone keeps for one paired watch: the watch's public key, the phone's own key for this pairing, and the ask key. */
export type Paired = { id: string; pub: string; secret: string; phone: string; mac: string; relay: string };
const mac = (key: string, text: string) => bytesToHex(hmac(sha256, hexToBytes(key), new TextEncoder().encode(text)));

/** The watch asks to pair with its public key; a pairing is made for it (an http relay only: Nostr and Google have no mailbox). */
export function pair(watchPub: string, relay: string): Paired | null {
  if (!/^[0-9a-f]{64}$/.test(watchPub) || !/^https?:\/\//.test(relay)) return null;
  const k = newKey();
  return { id: shaHex(hexToBytes(watchPub), 16), pub: watchPub, secret: k.secret, phone: k.pub, mac: bytesToHex(randomBytes(32)), relay };
}
/** The mailbox's room, from the ask key: only the phone and the watch can name it. */
export const code = (p: Paired) => `watch:${p.mac}`;
/** Phone to watch, over the watch link: where the mailbox is and the keys to talk through it. */
export const pairing = (p: Paired) => JSON.stringify({ v: 1, t: "mailbox", relay: p.relay.replace(/\/$/, ""), room: roomOf(code(p)), box: p.id, phone: p.phone, mac: p.mac });
/** A letter for the watch: the glance, or a `done` line, sealed to its key. */
export const toWatch = (p: Paired, json: string) => sealToKey(p.pub, json, `watch:${p.id}`);
/** What the watch sent, if it is sealed to this phone's key and carries the ask key's MAC: the text of its message (an ask, or a `sync` letter, ADR 0074). */
export function openFromWatch(p: Paired, blob: string): string | null {
  try {
    const { ask, mac: m } = openWithKey(p.secret, blob, "watch:ask") as { ask: string; mac: string };
    return typeof ask === "string" && m === mac(p.mac, ask) ? ask : null;
  } catch { return null; }
}
/** What the watch asked, if it sent an ask. */
export const fromWatch = (p: Paired, blob: string): WatchAsk | null => { const t = openFromWatch(p, blob); return t === null ? null : decodeAsk(t); };
/** Phone side of a watch's pairing request: `{ v: 1, t: "pair", pub }`. */
export const decodePair = (raw: string): string | null => { try { const m = JSON.parse(raw) as { v?: number; t?: string; pub?: unknown }; return m.v === 1 && m.t === "pair" && typeof m.pub === "string" ? m.pub : null; } catch { return null; } };
