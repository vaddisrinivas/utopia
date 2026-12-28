// @utopia/search contract: ShardedSearch index/query/remove, the hash embedder and cosine.
import { describe, expect, it } from "vitest";
import { ShardedSearch, hashEmbedder } from "@utopia/search";
import { cosine } from "@utopia/search/embed";

describe("search exports", () => {
  it("has the expected kinds", () => {
    expect(typeof ShardedSearch).toBe("function");
    expect(typeof cosine).toBe("function");
    expect(typeof hashEmbedder).toBe("object");
  });
});

describe("hashEmbedder + cosine", () => {
  it("is deterministic, 64-dim, and ranks a similar spelling above an unrelated word", () => {
    const a = hashEmbedder.embed("kitchen");
    expect(a).toHaveLength(hashEmbedder.dim);
    expect(Array.from(hashEmbedder.embed("kitchen"))).toEqual(Array.from(a));
    expect(cosine(a, a)).toBeGreaterThan(0.95);
    expect(cosine(a, hashEmbedder.embed("kitchens"))).toBeGreaterThan(cosine(a, hashEmbedder.embed("zzqx")));
  });
});

describe("ShardedSearch", () => {
  const docs = [{ id: "1", title: "Café menu" }, { id: "2", title: "Garden plan" }];
  it("indexes, finds diacritic-folded prefixes, filters by collection, and removes", async () => {
    const s = new ShardedSearch();
    for (const d of docs) await s.index("notes", d, ["title"]);
    await s.index("tasks", { id: "1", title: "cafe order" }, ["title"]);
    expect((await s.query("cafe")).map((h) => `${h.collection}/${h.id}`).sort()).toEqual(["notes/1", "tasks/1"]);
    expect((await s.query("cafe", { collections: ["tasks"] })).map((h) => h.collection)).toEqual(["tasks"]);
    expect(await s.query("   ")).toEqual([]);
    await s.remove("notes", "1");
    expect((await s.query("cafe")).map((h) => h.collection)).toEqual(["tasks"]);
  });
  it("unload forgets everything", async () => {
    const s = new ShardedSearch();
    for (const d of docs) await s.index("notes", d, ["title"]);
    s.unload();
    expect(await s.query("garden", { semantic: true })).toEqual([]);
  });
});
