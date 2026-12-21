// @utopia/search contract: ShardedSearch index/query/remove, persistence round trip, the hash embedder and cosine.
import { describe, expect, it } from "vitest";
import { ShardedSearch, backfill, follow, hashEmbedder, memoryPersist } from "@utopia/search";
import { cosine } from "@utopia/search/embed";

describe("search exports", () => {
  it("has the expected kinds", () => {
    expect(typeof ShardedSearch).toBe("function");
    for (const f of [backfill, follow, memoryPersist, cosine]) expect(typeof f).toBe("function");
    expect(typeof hashEmbedder).toBe("object");
  });
});

describe("hashEmbedder + cosine", () => {
  it("is deterministic, 64-dim, and ranks a similar spelling above an unrelated word", () => {
    const a = hashEmbedder.embed("kitchen") as Int8Array;
    expect(a).toHaveLength(hashEmbedder.dim);
    expect(Array.from(hashEmbedder.embed("kitchen") as Int8Array)).toEqual(Array.from(a));
    expect(cosine(a, a)).toBeGreaterThan(0.95);
    expect(cosine(a, hashEmbedder.embed("kitchens") as Int8Array)).toBeGreaterThan(cosine(a, hashEmbedder.embed("zzqx") as Int8Array));
  });
});

describe("ShardedSearch", () => {
  const docs = [{ id: "1", title: "Café menu" }, { id: "2", title: "Garden plan" }];
  it("indexes, finds diacritic-folded prefixes, filters by collection, and removes", async () => {
    const s = new ShardedSearch({ shards: 3 });
    for (const d of docs) await s.index("notes", d, ["title"]);
    await s.index("tasks", { id: "1", title: "cafe order" }, ["title"]);
    expect((await s.query("cafe")).map((h) => `${h.collection}/${h.id}`).sort()).toEqual(["notes/1", "tasks/1"]);
    expect((await s.query("cafe", { collections: ["tasks"] })).map((h) => h.collection)).toEqual(["tasks"]);
    expect(await s.query("   ")).toEqual([]);
    await s.remove("notes", "1");
    expect((await s.query("cafe")).map((h) => h.collection)).toEqual(["tasks"]);
  });
  it("flush writes dirty shards; a fresh instance loads them lazily", async () => {
    const persist = memoryPersist();
    const a = new ShardedSearch({ shards: 2, persist });
    for (const d of docs) await a.index("notes", d, ["title"]);
    expect(await a.flush()).toBeGreaterThan(0);
    expect(await a.flush()).toBe(0);
    const b = new ShardedSearch({ shards: 2, persist });
    expect(b.loaded).toBe(0);
    expect((await b.query("garden")).map((h) => h.id)).toEqual(["2"]);
    expect(b.loaded).toBe(2);
    b.unload();
    expect(b.loaded).toBe(0);
  });
});
