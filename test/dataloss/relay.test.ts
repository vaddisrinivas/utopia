// The Nostr mailbox under two writers, killed writes, silent relays and bad copies (ADR 0115): nothing here touches a network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent, type Event } from "nostr-tools/pure";
import { sha256 } from "@noble/hashes/sha2.js";
import { sha256hex } from "@utopia/util/hash";
import { b64 } from "@utopia/util/bytes";
import { httpIo, newCode, Retryable, space } from "@utopia/runtime/session/sync";
import { nostrIo } from "@utopia/sync/nostr";
import { plain } from "@utopia/sync/syncStatus";
import { dTag, fakeRelays } from "../fakeNostr";

const disk = new Map<string, string>();
beforeEach(() => {
  disk.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) });
});

afterEach(() => vi.restoreAllMocks());

const s = space(newCode()), big = (c: string) => c.repeat(120_000); // about 60 kB: split into parts
type Net = ReturnType<typeof fakeRelays>;
const io = (net: Net, pool = net.pool) => nostrIo(net.address, s, pool, 0, 30);
/** A writer that is killed before its head goes out. */
const killed = (net: Net) => ({ ...net.pool, publish: ((r: string[], e: Event) => { if (dTag(e) === s.id) throw new Error("app killed"); return net.pool.publish(r, e); }) as typeof net.pool.publish });

describe("parts are named by what they hold", () => {
  it("two writers of one revision: the space stays readable", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1.8e12); // the same second: relays keep whichever id is lower, part by part
    for (let i = 0; i < 8; i++) {
      const net = fakeRelays(1), a = big(`${i}4`), b = big(`${i}5`);
      net.relays[0].byId = true;
      await io(net).put(0, big("1"));
      await Promise.all([io(net).put(1, a), io(net).put(1, b)]);
      expect([a, b]).toContain((await io(net).get()).blob);
    }
  });
  it("a fast-clock writer killed between parts and head does not block the next writer of that revision", async () => {
    const net = fakeRelays(1);
    await io(net).put(0, big("1"));
    const real = Date.now;
    vi.spyOn(Date, "now").mockImplementation(() => real() + 120_000);
    await expect(io(net, killed(net)).put(1, big("2"))).rejects.toThrow("app killed");
    vi.restoreAllMocks();
    expect((await io(net).get()).blob).toBe(big("1"));
    expect(await io(net).put(1, big("3"))).toBe(true);
    expect(await io(net).get()).toEqual({ rev: 2, blob: big("3") });
  });
});

/** A space as builds before 2.8.8 wrote it: a head with no marker, parts named id:rev:i. */
const sk = sha256(new Uint8Array([...s.key, 2]));
const signed = (d: string, content: string, at = 1000) => finalizeEvent({ kind: 30078, created_at: at, tags: [["d", d]], content }, sk);
const keep = (net: Net, r: number, e: Event) => net.relays[r].events.set(`${e.pubkey}:${dTag(e)}`, e);
const oldSpace = (net: Net, blob: string, rev = 3) => {
  const b = b64(Uint8Array.from(blob.match(/../g)!.map((x) => parseInt(x, 16)))), parts = b.match(/.{1,32000}/g)!;
  const events = [...parts.map((p, i) => signed(`${s.id}:${rev}:${i}`, p)), signed(s.id, JSON.stringify({ rev, h: sha256hex(b).slice(0, 32), n: parts.length }))];
  net.relays.forEach((_, r) => events.forEach((e) => keep(net, r, e)));
  return events;
};

describe("spaces written the old way", () => {
  it("are read, and the next write is in the new form", async () => {
    const net = fakeRelays();
    oldSpace(net, big("7"));
    expect(await io(net).get()).toEqual({ rev: 3, blob: big("7") });
    expect(await io(net).put(3, big("8"))).toBe(true);
    expect(await io(net).get()).toEqual({ rev: 4, blob: big("8") });
  });
});

describe("a bad copy of a part never beats a good one", () => {
  it("old form: one relay's newer, different copy of a part", async () => {
    const net = fakeRelays();
    oldSpace(net, big("7"));
    keep(net, 1, signed(`${s.id}:3:1`, "stale".repeat(10), 2000));
    expect((await io(net).get()).blob).toBe(big("7"));
  });
  it("new form: a wrong copy that one relay answers with", async () => {
    const net = fakeRelays();
    await io(net).put(0, big("7"));
    const part = [...net.relays[1].events.values()].find((e) => dTag(e).endsWith(":1"))!;
    keep(net, 1, signed(dTag(part), "bad".repeat(10), part.created_at + 100));
    expect((await io(net).get()).blob).toBe(big("7"));
  });
});

describe("no relay answered is not an empty space", () => {
  const cases = [["down", (n: Net) => n.relays.forEach((r) => (r.down = true))], ["silent", (n: Net) => n.relays.forEach((r) => (r.mute = true))]] as const;
  it.each(cases)("%s relays: reading and writing fail as retryable, and nothing is published", async (_name, cut) => {
    const net = fakeRelays();
    await io(net).put(0, "ab");
    const before = net.relays.map((r) => [...r.events.values()]);
    cut(net);
    const got = await io(net).get().catch((e: unknown) => e), put = await io(net).put(0, "cd").catch((e: unknown) => e);
    for (const e of [got, put]) {
      expect(e).toBeInstanceOf(Retryable);
      expect(plain(e).why).toBe("offline");
    }
    expect(net.relays.map((r) => [...r.events.values()])).toEqual(before);
  });
  it("a relay that was not heard from is never written over", async () => {
    const net = fakeRelays();
    net.relays[1].down = true;
    for (let i = 0; i < 5; i++) await io(net).put(i, "ab"); // only relay 0 has it
    net.relays[1].down = false;
    net.relays[0].mute = true; // slow: it takes writes, but doesn't answer
    const later = Date.now() + 60_000;
    vi.spyOn(Date, "now").mockReturnValue(later); // so its events would replace the ones there
    expect(await io(net).put(0, "cd")).toBe(true);
    net.relays[0].mute = false;
    expect((await io(net).get()).rev).toBe(5);
  });
  it("one relay with the newest and one with nothing: the newest is used", async () => {
    const net = fakeRelays();
    net.relays[1].down = true;
    for (let i = 0; i < 5; i++) await io(net).put(i, "ab");
    net.relays[1].down = false;
    expect((await io(net).get()).rev).toBe(5);
    net.relays[0].mute = true;
    net.relays[1].events.clear(); // (reading had put it back there)
    expect(await io(net).get()).toEqual({ rev: 0 }); // the other one did answer: it has nothing
  });
});

describe("the HTTP relay: a 200 that is not the relay's answer", () => {
  const page = () => new Response("<html>Sign in to this Wi-Fi</html>", { status: 200, headers: { "content-type": "text/html" } });
  const other = () => Response.json({ ok: true });
  it.each([["a web page", page], ["other JSON", other]])("%s: a write, a delta and a read all fail as retryable", async (_name, answer) => {
    vi.stubGlobal("fetch", async () => answer());
    const http = httpIo("http://relay.test", s.id);
    for (const call of [http.put(0, "ab"), http.append!(0, "ab"), http.get(), http.pull!(0)]) {
      const e = await call.then((v) => v, (err: unknown) => err);
      expect(e).toBeInstanceOf(Retryable);
      expect(plain(e).why).toBe("offline");
    }
  });
  it("the relay's own answer still counts", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ rev: 1 }));
    expect(await httpIo("http://relay.test", s.id).put(0, "ab")).toBe(true);
  });
});
