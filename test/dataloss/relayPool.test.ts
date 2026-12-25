// The installed nostr-tools pool over a made-up WebSocket (no network): only a real end-of-stored-events counts as an answer (ADR 0115).
import { afterAll, expect, it } from "vitest";
import { SimplePool, useWebSocketImplementation } from "nostr-tools/pool";
import { newCode, Retryable, space } from "@utopia/runtime/session/sync";
import { nostrIo } from "@utopia/sync/nostr";

type Ev = { id: string; kind: number; pubkey: string; tags: string[][] };
const events = new Map<string, Ev>(), writes: string[] = [];
/** The relay at `wss://ok…` answers; `wss://mute…` takes writes and never answers a question; anything else refuses the connection. */
class Socket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = 0;
  onopen?: () => void; onerror?: (e: unknown) => void; onclose?: (e: unknown) => void; onmessage?: (e: { data: string }) => void;
  constructor(readonly url: string) {
    setTimeout(() => {
      if (/\/\/(ok|mute)/.test(url)) { this.readyState = 1; this.onopen?.(); } else { this.readyState = 3; this.onerror?.({ message: "refused" }); this.onclose?.({}); }
    }, 0);
  }
  send(raw: string) {
    const m = JSON.parse(raw), say = (x: unknown[]) => queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(x) }));
    if (m[0] === "EVENT") { writes.push(this.url); events.set(`${m[1].pubkey}:${m[1].tags[0][1]}`, m[1]); say(["OK", m[1].id, true, ""]); }
    if (m[0] !== "REQ" || this.url.includes("//mute")) return;
    for (const e of events.values()) if (m[2]["#d"].includes(e.tags[0][1])) say(["EVENT", m[1], e]);
    say(["EOSE", m[1]]);
  }
  close() { this.readyState = 3; }
}
const real = globalThis.WebSocket;
useWebSocketImplementation(Socket);
afterAll(() => useWebSocketImplementation(real));

const s = space(newCode());
const io = (...hosts: string[]) => nostrIo(`nostr:${hosts.map((h) => `wss://${h}.test`).join(",")}`, s, new SimplePool(), 0, 100);

it("a relay that never answers, or can't be reached, is not an empty space", async () => {
  for (const hosts of [["mute"], ["dead"], ["mute", "dead"]]) {
    await expect(io(...hosts).get()).rejects.toBeInstanceOf(Retryable);
    await expect(io(...hosts).put(0, "ab")).rejects.toBeInstanceOf(Retryable);
  }
  expect(writes).toEqual([]);
});
it("one answering relay is enough, and the silent one is not written to", async () => {
  const big = "cd".repeat(100_000);
  expect(await io("ok", "mute", "dead").put(0, big)).toBe(true);
  expect(await io("ok", "mute").get()).toEqual({ rev: 1, blob: big });
  expect(writes.filter((u) => u.includes("mute"))).toEqual([]);
});
