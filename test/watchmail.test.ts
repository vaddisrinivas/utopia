// A watch on its own (packages/device/watchmail.ts, ADR 0057): paired through the phone, sealed end to end, an ask opens only with the ask key.
import { x25519 } from "@noble/curves/ed25519.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { describe, expect, it } from "vitest";
import { newKey, openWithKey, sealToKey } from "@utopia/sync/devicekeys";
import { code, decodePair, openFromWatch, pair, pairing, toWatch } from "@utopia/device/watchmail";
import { decodeAsk } from "@utopia/device/watch";
import { roomOf } from "@utopia/sync/live";

const watch = newKey(), hexb = (s: string) => Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16)));
/** What the watch does (Swift and Kotlin do the same): seal the ask to the phone's key, with the MAC of the ask key. */
const asked = (p: NonNullable<ReturnType<typeof pair>>, ask: object, key = p.mac) => {
  const text = JSON.stringify({ v: 1, t: "ask", ...ask });
  return sealToKey(p.phone, { ask: text, mac: bytesToHex(hmac(sha256, hexb(key), new TextEncoder().encode(text))) }, "watch:ask");
};

describe("a watch on its own", () => {
  it("pairs only over an http relay and with a real key", () => {
    expect(pair(watch.pub, "nostr")).toBeNull();
    expect(pair("nope", "https://relay.test")).toBeNull();
    expect(pair(watch.pub, "https://relay.test")).toMatchObject({ pub: watch.pub, relay: "https://relay.test" });
  });
  it("tells the watch where the mailbox is, by a room only the pair can name", () => {
    const p = pair(watch.pub, "https://relay.test/")!, m = JSON.parse(pairing(p));
    expect(m).toMatchObject({ t: "mailbox", relay: "https://relay.test", room: roomOf(code(p)), box: p.id, phone: p.phone, mac: p.mac });
    expect(JSON.stringify(m)).not.toContain(p.secret);
  });
  it("seals the glance to the watch's key: the watch opens it, nobody else does", () => {
    const p = pair(watch.pub, "https://relay.test")!, sealed = toWatch(p, '{"v":1,"t":"glance"}');
    expect(openWithKey(watch.secret, sealed, `watch:${p.id}`)).toBe('{"v":1,"t":"glance"}');
    expect(() => openWithKey(newKey().secret, sealed, `watch:${p.id}`)).toThrow();
    expect(() => openWithKey(watch.secret, sealed, "watch:other")).toThrow();
    expect(sealed).not.toContain("glance");
  });
  it("opens an ask that carries the ask key's MAC, and drops one that does not or was sealed for another key", () => {
    const p = pair(watch.pub, "https://relay.test")!;
    expect(decodeAsk(openFromWatch(p, asked(p, { id: "7", do: "check", app: "tasks", item: "tasks/1" }))!)).toMatchObject({ id: "7", do: "check", item: "tasks/1" });
    expect(openFromWatch(p, asked(p, { id: "8", do: "say", text: "hi" }, "00".repeat(32)))).toBeNull();
    expect(openFromWatch(p, sealToKey(x25519.getPublicKey(Uint8Array.from(Array(32).fill(1))).reduce((s, b) => s + b.toString(16).padStart(2, "0"), ""), { ask: "{}", mac: "" }, "watch:ask"))).toBeNull();
    expect(openFromWatch(p, "00")).toBeNull();
  });
  it("reads the watch's pairing request", () => {
    expect(decodePair(JSON.stringify({ v: 1, t: "pair", pub: watch.pub }))).toBe(watch.pub);
    expect(decodePair('{"v":1,"t":"ask"}')).toBeNull();
    expect(decodePair("nope")).toBeNull();
  });
});
