import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { ShardedSearch, backfill, follow, memoryPersist } from "../packages/search";
import { remote, serve, type Port } from "../packages/search/worker";
import { tinybaseAdapter } from "../packages/sync/storage";

const F = ["title", "body"];
describe("search (ADR 0066)", () => {
  it("indexes, prefix + fuzzy, removes, filters collections", async () => {
    const s = new ShardedSearch({ shards: 3 });
    await s.index("notes", { id: "1", title: "Garden invoice", body: "pay the gardener" }, F);
    await s.index("tasks", { id: "2", title: "Call plumber", body: "kitchen sink" }, F);
    expect((await s.query("gard"))[0]).toMatchObject({ collection: "notes", id: "1" });
    expect((await s.query("plumbr"))[0].id).toBe("2");
    expect(await s.query("gard", { collections: ["tasks"] })).toEqual([]);
    await s.index("notes", { id: "1", title: "Changed", body: "" }, F);
    expect(await s.query("gardener")).toEqual([]);
    await s.remove("tasks", "2");
    expect(await s.query("plumber", { fuzzy: false })).toEqual([]);
  });
  it("semantic fallback finds near spellings", async () => {
    const s = new ShardedSearch();
    await s.index("n", { id: "1", title: "reimbursement", body: "" }, F);
    await s.index("n", { id: "2", title: "banana", body: "" }, F);
    expect((await s.query("reimbursements receipt", { semantic: true, fuzzy: false }))[0].id).toBe("1");
  });
  it("persists shards and loads them lazily", async () => {
    const p = memoryPersist(), a = new ShardedSearch({ shards: 4, persist: p });
    for (let i = 0; i < 40; i++) await a.index("c", { id: "d" + i, title: "word" + i, body: "x" }, F);
    expect(await a.flush()).toBeGreaterThan(1);
    const b = new ShardedSearch({ shards: 4, persist: p });
    expect(b.loaded).toBe(0);
    await b.remove("c", "d1"); // touches one shard only
    expect(b.loaded).toBe(1);
    expect((await b.query("word7"))[0].id).toBe("d7");
    expect(b.loaded).toBe(4);
  });
  it("follows adapter changes and backfills", async () => {
    const ad = tinybaseAdapter(), s = new ShardedSearch();
    await ad.put("notes", { id: "a", title: "old note", body: "" });
    expect(await backfill(s, ad, "notes", F)).toBe(1);
    const off = follow(s, ad, (c) => (c === "notes" ? F : undefined));
    await ad.put("notes", { id: "b", title: "fresh idea", body: "" });
    await ad.del("notes", "a");
    await new Promise((r) => setTimeout(r, 20));
    expect((await s.query("fresh"))[0].id).toBe("b");
    expect(await s.query("old", { fuzzy: false })).toEqual([]);
    off();
  });
  it("works through a worker port", async () => {
    const a: Port = { postMessage: (m) => queueMicrotask(() => b.onmessage?.({ data: m })), onmessage: null };
    const b: Port = { postMessage: (m) => queueMicrotask(() => a.onmessage?.({ data: m })), onmessage: null };
    serve(b, new ShardedSearch());
    const r = remote(a);
    await r.index("c", { id: "1", title: "hello world", body: "" }, F);
    expect((await r.query("hello"))[0].id).toBe("1");
  });
});

const file = `${homedir()}/.cache/utopia-2.7/items-100k.json`;
describe.skipIf(!existsSync(file))("100k items", () => {
  it("p95 query < 50 ms, shards load lazily", async () => {
    const items = JSON.parse(readFileSync(file, "utf8")) as { id: string; app: string; title: string; body: string }[];
    const p = memoryPersist(), s = new ShardedSearch({ shards: 1, persist: p });
    const t0 = Date.now();
    // the fixture has a 20-word vocabulary (every query would match ~80% of docs); give each doc realistic rare terms
    for (let i = 0; i < items.length; i++) { const it = items[i]; await s.index(it.app, { ...it, body: `${it.body} tok${i % 5000}x name${(i * 7) % 20011}y` }, F); }
    const build = Date.now() - t0;
    await s.flush();
    const s2 = new ShardedSearch({ shards: 1, persist: p });
    expect(s2.loaded).toBe(0);
    const t1 = Date.now();
    await s2.query("warmup");
    const load = Date.now() - t1;
    const qs = ["tok42", "tok4999x", "nam1234", "name77y", "tok17x name5y", "tkn123", "nme900y", "tok31", "name1999", "okk"], ms: number[] = [];
    for (let r = 0; r < 6; r++) for (const q of qs) { const t = performance.now(); await s2.query(q); ms.push(performance.now() - t); }
    ms.sort((x, y) => x - y);
    const p95 = ms[Math.floor(ms.length * 0.95)];
    const t2 = performance.now(); await s2.query("invoice"); console.log(`common word (matches ~80% of docs): ${(performance.now() - t2).toFixed(0)}ms`);
    console.log(`search 100k: build ${build}ms, load ${load}ms, p95 ${p95.toFixed(1)}ms, shard ${(p.m.get("search/0")!.length / 1e6).toFixed(1)}MB`);
    expect(p95).toBeLessThan(50);
  }, 180000);
});
