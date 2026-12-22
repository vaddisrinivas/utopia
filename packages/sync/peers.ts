// Live sync between your own devices that are open together, with no relay (docs/design/everywhere.md phase 2, BK-039/059).
// The mesh is a port: Trystero's joinRoom (WebRTC, found through public signalling) is one adapter, a test pipe another. Over it each pair of
// devices speaks nearby.ts's lanIo/serve, so the sealed blobs, the code proof and the CRDT merge are the ones the relay and the LAN already use.
import { hmac } from "@noble/hashes/hmac.js";
import { shaHex } from "@utopia/util/hash";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { findCode } from "@utopia/runtime/session/findcode";
import type { Io } from "@utopia/runtime/session/sync";
import { UserError } from "@utopia/util/say";
import { lanIo, lines, serve, type Chan, type Side } from "./nearby";

/** One peer, two independent lanes of text lines (Trystero: two `makeAction`s). Each side connects on one lane and serves the other, so either can start a round. */
export type Wire = { send(lane: 0 | 1, line: string): void; onLine(lane: 0 | 1, f: (line: string) => void): void; onGone(f: () => void): void };
/** `self` is this device's id on the mesh; `join` enters a room and calls `onPeer` for each peer that arrives, and returns how to leave. */
export type Mesh = { self: string; join(room: string, onPeer: (peer: string, wire: Wire) => void): () => void };

/** The room only your devices can name: derived from the sync key with its own tag byte, so it reveals nothing about the code and is not the data key. */
export const roomOf = (key: Uint8Array) => `utopia-${shaHex(new Uint8Array([...key, 4]), 32)}`;

const chanOn = (w: Wire, lane: 0 | 1, wait?: number): Chan => {
  const ch = lines((l) => w.send(lane, l), () => undefined, wait);
  w.onLine(lane, (l) => ch.push(l));
  w.onGone(() => ch.end());
  return ch;
};

/**
 * Starts live sync: every peer in the room that proves it holds the same code gets a round now and again on `poke()` (after a local change).
 * `round` runs one sync with a peer's `io` (device.ts `library.syncNear`); `side` answers the peers that connect here. Returns `stop`.
 */
export function liveSync(mesh: Mesh, s: { id: string; key: Uint8Array }, side: Side, round: (io: Io, peer: string) => Promise<void>) {
  const open = new Map<string, () => Promise<void>>();
  const leave = mesh.join(roomOf(s.key), (peer, w) => {
    const mine = mesh.self > peer ? 0 : 1, out = chanOn(w, mine), inn = chanOn(w, mine === 0 ? 1 : 0);
    void serve(inn, s, side).catch(() => undefined);
    void lanIo(out, s, side.me).then(({ io, peer: dev }) => {
      const again = () => round(io, dev).catch(() => undefined);
      open.set(peer, again);
      w.onGone(() => open.delete(peer));
      return again();
    }).catch(() => (out.close(), inn.close())); // another code, or the peer left: nothing is kept
  });
  return {
    poke: () => Promise.all([...open.values()].map((f) => f())).then(() => undefined),
    peers: () => open.size,
    stop: () => (leave(), open.clear()),
  };
}

/** The sync code a synced passkey gives every device that holds it (WebAuthn PRF, webPasskey.ts `prfKey`): a second device pairs by passkey alone, with no scan and no typing. Same shape as `newCode`. */
export const prfCode = (key: Uint8Array) => bytesToHex(hmac(sha256, key, new TextEncoder().encode("utopia-sync-code-v1")).slice(0, 12)).match(/.{4}/g)!.join("-");

/** What an NFC tag or a tap carries: the https link of a code (link.ts grammar), as one NDEF URL record. */
export type Ndef = { recordType: "url"; data: string };
export const toNdef = (link: string): Ndef => ({ recordType: "url", data: link });
/** The Utopia code on a tapped tag, or an honest error when it holds something else. */
export function fromNdef(records: { recordType: string; data: string }[]) {
  const f = records.filter((r) => r.recordType === "url" || r.recordType === "text").map((r) => findCode(r.data)).find(Boolean);
  if (!f) throw new UserError("That tag holds no Utopia link: write one from Settings, then tap again.");
  return f;
}

/** The slice of Trystero's room API this uses (so the dependency is only loaded where live sync is turned on: `trysteroMesh((await import("trystero")).joinRoom, selfId)`). */
export type Room = {
  onPeerJoin(f: (id: string) => void): void; onPeerLeave(f: (id: string) => void): void; leave(): void;
  makeAction(name: string): [(data: string, to?: string) => void, (f: (data: string, from: string) => void) => void];
};
export const trysteroMesh = (joinRoom: (cfg: { appId: string }, room: string) => Room, self: string, appId = "utopia-live"): Mesh => ({
  self,
  join(room, onPeer) {
    const r = joinRoom({ appId }, room), lanes = ([0, 1] as const).map((n) => r.makeAction(`l${n}`)), got = [new Map<string, (l: string) => void>(), new Map<string, (l: string) => void>()], gone = new Map<string, () => void>();
    lanes.forEach(([, on], n) => on((line, from) => got[n].get(from)?.(line)));
    r.onPeerLeave((id) => gone.get(id)?.());
    r.onPeerJoin((id) => onPeer(id, {
      send: (lane, line) => lanes[lane][0](line, id), onLine: (lane, f) => void got[lane].set(id, f), onGone: (f) => { const was = gone.get(id); gone.set(id, () => (was?.(), f())); },
    }));
    return () => r.leave();
  },
});
