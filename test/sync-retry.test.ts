// @no-shell
// A failed read of the relay is a retryable error, never an empty space; and the v1 → v2 upgrade keeps reading the old space until its marker is confirmed.
import * as crdt from "@utopia/runtime/session/crdt";
import { storeIo } from "@utopia/runtime/session/drive";
import type { Store } from "@utopia/sync/folder";
import { Retryable, seal, space, space2, syncCrdt, type Io } from "@utopia/runtime/session/sync";

afterEach(() => vi.unstubAllGlobals());

describe("a failed GET is never an empty space", () => {
  const seen = (rev: number) => { const log = { rev, sets: 0 }; return { log, get: () => log.rev, set: (n: number) => void (log.sets++, (log.rev = Math.max(log.rev, n))) }; };
  it.each([[429], [500], [503]])("HTTP %i throws a retryable error, not the older-copy error, and the revision seen stays", async (status) => {
    vi.stubGlobal("fetch", async () => new Response("slow down", { status }));
    const s = seen(7);
    const err = await syncCrdt("http://relay.test", space2("retry-code"), crdt.seed({}), s).catch((e) => e);
    expect(err).toBeInstanceOf(Retryable);
    expect(String(err.message)).not.toMatch(/older copy|new sync code/);
    expect(s.log).toEqual({ rev: 7, sets: 0 });
  });
  it("a network error is retryable too", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
    await expect(syncCrdt("http://relay.test", space2("retry-code"), crdt.seed({}))).rejects.toBeInstanceOf(Retryable);
  });
  it("a 404 is a space nobody has written yet", async () => {
    const puts: string[] = [];
    vi.stubGlobal("fetch", async (_u: string, init?: RequestInit) => (init?.method === "PUT" ? (puts.push(String(init.body)), Response.json({ rev: 1 })) : puts.length ? Response.json({ rev: 1, blob: JSON.parse(puts[0]).blob }) : new Response("{}", { status: 404 })));
    const st = crdt.seed({});
    crdt.edit(st, {}, { k: 1 });
    await syncCrdt("http://relay.test", space2("retry-code"), st);
    expect(puts).toHaveLength(1);
  });
  it("a storage file that can't be read or parsed is retryable, only a missing one is rev 0", async () => {
    const store = (read: () => Promise<string | null>) => ({ read }) as unknown as Store;
    expect(await storeIo(store(async () => null), "x.json", 0).get()).toEqual({ rev: 0 });
    await expect(storeIo(store(async () => { throw new Error("offline"); }), "x.json", 0).get()).rejects.toThrow("offline");
    await expect(storeIo(store(async () => "{not json"), "x.json", 0).get()).rejects.toBeInstanceOf(Retryable);
  });
});

describe("the v1 space is read every round until its marker is confirmed", () => {
  const code = "migrate-retry", old = space(code), s = space2(code);
  type Box = { rev: number; blob?: string };
  /** an Io over a box; `fail` makes the next calls of that kind throw */
  const boxIo = (box: Box, fail: { get?: Error; put?: Error } = {}): Io & { gets: number } => ({
    gets: 0,
    async get() { this.gets++; if (fail.get) throw fail.get; return { ...box }; },
    async put(rev, blob) { if (fail.put) throw fail.put; if (rev !== box.rev) return false; box.rev = rev + 1; box.blob = blob; return true; },
  });
  const v1Write = (box: Box, value: Record<string, unknown>) => { const st = crdt.seed({}); crdt.edit(st, {}, value); box.rev++; box.blob = seal(old.key, crdt.wire(st), old.id, box.rev, true); };
  const flags = () => { const f = { moved: false }; return { f, get: () => 0, set: () => undefined, moved: () => f.moved, move: () => void (f.moved = true) }; };

  it("a marker write that throws is retried next round, and an older device's edit in between is not stranded", async () => {
    const v1: Box = { rev: 0 }, v2: Box = { rev: 0 }, st = crdt.seed({}), seen = flags();
    v1Write(v1, { a: 1 });
    await expect(syncCrdt(boxIo(v2), s, st, seen, undefined, boxIo(v1, { put: new Error("marker write failed") }))).rejects.toThrow("marker write failed");
    expect(seen.f.moved).toBe(false);
    expect(crdt.snapshot(st)).toEqual({ a: 1 });
    v1Write(v1, { a: 1, b: 2 }); // an older device syncs again before the marker lands
    const lio = boxIo(v1);
    await syncCrdt(boxIo(v2), s, st, seen, undefined, lio);
    expect(crdt.snapshot(st)).toEqual({ a: 1, b: 2 });
    expect(v1.blob).toMatch(/^75743400/); // the marker is there now
    expect(seen.f.moved).toBe(true);
    const gets = lio.gets;
    await syncCrdt(boxIo(v2), s, st, seen, undefined, lio);
    expect(lio.gets).toBe(gets); // confirmed: v1 is left alone
  });

  it("a 429 reading the v1 space during a round fails the round with a retryable error and writes nothing", async () => {
    const v1: Box = { rev: 0 }, v2: Box = { rev: 0 }, st = crdt.seed({}), seen = flags();
    v1Write(v1, { a: 1 });
    await syncCrdt(boxIo(v2), s, st, seen, undefined, boxIo(v1, { put: new Error("marker write failed") })).catch(() => undefined); // v2 written, marker not
    const before = { ...v2 };
    await expect(syncCrdt(boxIo(v2), s, st, seen, undefined, boxIo(v1, { get: new Retryable("Sync relay said 429") }))).rejects.toBeInstanceOf(Retryable);
    expect(v2).toEqual(before);
    expect(seen.f.moved).toBe(false);
  });

  it("a marker seen on the v1 space (another device wrote it) is confirmed without writing", async () => {
    const v1: Box = { rev: 0 }, v2: Box = { rev: 0 }, seen = flags();
    v1Write(v1, { a: 1 });
    await syncCrdt(boxIo(v2), s, crdt.seed({}), seen, undefined, boxIo(v1));
    const rev = v1.rev;
    const other = flags();
    await syncCrdt(boxIo(v2), s, crdt.seed({}), other, undefined, boxIo(v1));
    expect([other.f.moved, v1.rev]).toEqual([true, rev]);
  });
});
