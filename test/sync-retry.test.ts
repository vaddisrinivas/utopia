// @no-shell
// A failed read of the relay is a retryable error, never an empty space.
import * as crdt from "@utopia/runtime/session/crdt";
import { storeIo } from "@utopia/runtime/session/drive";
import type { Store } from "@utopia/sync/folder";
import { Retryable, space2, syncCrdt } from "@utopia/runtime/session/sync";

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
