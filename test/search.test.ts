import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { ShardedSearch } from "@utopia/search";

const F = ["title", "body"];
describe("search (ADR 0066)", () => {
  it("indexes, prefix + fuzzy, removes, filters collections", async () => {
    const s = new ShardedSearch();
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
});

const file = `${homedir()}/.cache/utopia-2.7/items-100k.json`;
describe.skipIf(!existsSync(file))("100k items", () => {
  it("p95 query < 50 ms", async () => {
    const items = JSON.parse(readFileSync(file, "utf8")) as { id: string; app: string; title: string; body: string }[];
    const s = new ShardedSearch();
    const t0 = Date.now();
    // the fixture has a 20-word vocabulary (every query would match ~80% of docs); give each doc realistic rare terms
    for (let i = 0; i < items.length; i++) { const it = items[i]; await s.index(it.app, { ...it, body: `${it.body} tok${i % 5000}x name${(i * 7) % 20011}y` }, F); }
    const build = Date.now() - t0;
    const qs = ["tok42", "tok4999x", "nam1234", "name77y", "tok17x name5y", "tkn123", "nme900y", "tok31", "name1999", "okk"], ms: number[] = [];
    for (let r = 0; r < 6; r++) for (const q of qs) { const t = performance.now(); await s.query(q); ms.push(performance.now() - t); }
    ms.sort((x, y) => x - y);
    const p95 = ms[Math.floor(ms.length * 0.95)];
    const t2 = performance.now(); await s.query("invoice"); console.log(`common word (matches ~80% of docs): ${(performance.now() - t2).toFixed(0)}ms`);
    console.log(`search 100k: build ${build}ms, p95 ${p95.toFixed(1)}ms`);
    expect(p95).toBeLessThan(50);
  }, 180000);
});
