// ADR 0066: the same conformance suite runs against every Adapter backend.
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Adapter, Change } from "../spec/v3/storage";
import { filesAdapter, memoryFs, mixedAdapter, remoteAdapter, serveAdapter, sqliteAdapter, tinybaseAdapter, type Fs } from "../packages/sync/storage/index";

const dirs: string[] = [];
afterEach(() => void dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const diskFs = (): Fs => {
  const root = mkdtempSync(join(tmpdir(), "adapter-"));
  dirs.push(root);
  return {
    read: async (p) => (existsSync(join(root, p)) ? new Uint8Array(readFileSync(join(root, p))) : undefined),
    write: async (p, b) => (mkdirSync(dirname(join(root, p)), { recursive: true }), writeFileSync(join(root, p), b)),
    remove: async (p) => rmSync(join(root, p), { force: true }),
    list: async (d) => (existsSync(join(root, d)) ? readdirSync(join(root, d)) : []),
  };
};
const node = () => {
  const db = new DatabaseSync(":memory:");
  return sqliteAdapter({ execAsync: async (s) => void db.exec(s), runAsync: async (s, p) => void db.prepare(s).run(...(p as never[])), getAllAsync: async <T,>(s: string, p: unknown[]) => db.prepare(s).all(...(p as never[])) as T[] });
};
export const remote = () => { const serve = serveAdapter(filesAdapter(memoryFs())); return remoteAdapter(async (req) => serve(req)); };
// Mixed: collection "t" on SQLite, "u" on files, everything else on TinyBase; the files backend also serves blobs.
export const mixed = () => mixedAdapter([{ workspace: "w", backend: "tinybase" }, { workspace: "w", collection: "t", backend: "sqlite" }, { workspace: "w", collection: "u", backend: "files" }, { workspace: "other", backend: "remote" }], (p) => (p.backend === "sqlite" ? node() : p.backend === "files" ? filesAdapter(memoryFs()) : tinybaseAdapter()), { workspace: "w", app: "a" });
const BACKENDS: [string, () => Promise<Adapter>][] = [["tinybase", async () => tinybaseAdapter()], ["sqlite", node], ["files (memory)", async () => filesAdapter(memoryFs())], ["files (disk)", async () => filesAdapter(diskFs())], ["remote", async () => remote()], ["mixed", mixed]];

describe.each(BACKENDS)("Adapter: %s", (name, make) => {
  const seed = async () => {
    const a = await make();
    for (const d of [{ id: "a", n: 3, tag: "x", done: true }, { id: "b", n: 1, tag: "y", done: false }, { id: "c", n: 2, tag: "x", done: false }, { id: "d", tag: "x" }]) await a.put("t", d);
    return a;
  };
  it("reports its backend", async () => expect((await make()).backend).toBe(name === "mixed" ? "tinybase" : name.split(" ")[0]));
  it("query: lt, gt, lte, gte, in, prefix (numbers vs numbers, text vs text, missing never matches)", async () => {
    const a = await make();
    for (const d of [{ id: "a", n: 3, s: "apple" }, { id: "b", n: 1, s: "apricot" }, { id: "c", n: 2, s: "banana" }, { id: "d", s: 5 }, { id: "e", n: "3" }]) await a.put("t", d);
    const ids = async (where: Record<string, unknown>) => (await a.query("t", { where })).rows.map((d) => d.id);
    expect(await ids({ n: { $gt: 1 } })).toEqual(["a", "c"]);
    expect(await ids({ n: { $gte: 2, $lt: 3 } })).toEqual(["c"]);
    expect(await ids({ n: { $lte: 2 } })).toEqual(["b", "c"]);
    expect(await ids({ s: { $prefix: "ap" } })).toEqual(["a", "b"]);
    expect(await ids({ s: { $gt: "b" } })).toEqual(["c"]);
    expect(await ids({ n: { $in: [1, 3] } })).toEqual(["a", "b"]);
    expect(await ids({ id: { $in: ["a", "zz", "e"] } })).toEqual(["a", "e"]);
    expect(await ids({ n: { $in: [] } })).toEqual([]);
    expect(await ids({ s: { $prefix: "ap" }, n: { $gt: 1 } })).toEqual(["a"]);
    expect(await a.aggregate("t", { n: { $gte: 2 } }, { op: "count" })).toBe(2);
    await expect(a.query("t", { where: { n: { $bogus: 1 } } })).rejects.toThrow();
  });
  it("put, get, replace, del; collections are separate", async () => {
    const a = await make();
    await a.put("t", { id: "1", v: { deep: [1, 2] } });
    await a.put("u", { id: "1", v: "other" });
    expect(await a.get("t", "1")).toEqual({ id: "1", v: { deep: [1, 2] } });
    await a.put("t", { id: "1", v: 2 });
    expect(await a.get("t", "1")).toEqual({ id: "1", v: 2 });
    await a.del("t", "1");
    expect(await a.get("t", "1")).toBeUndefined();
    expect(await a.get("u", "1")).toEqual({ id: "1", v: "other" });
    await a.del("t", "nope");
  });
  it("keeps odd ids and refuses a missing one", async () => {
    const a = await make();
    await a.put("t", { id: "a/b c?é" });
    expect((await a.query("t")).rows.map((d) => d.id)).toEqual(["a/b c?é"]);
    await expect(a.put("t", {} as never)).rejects.toThrow();
  });
  it("query: where, orderBy, limit, cursor", async () => {
    const a = await seed();
    const ids = async (q: Parameters<Adapter["query"]>[1]) => (await a.query("t", q)).rows.map((d) => d.id);
    expect(await ids({ where: { tag: "x" } })).toEqual(["a", "c", "d"]);
    expect(await ids({ where: { tag: "x", done: false } })).toEqual(["c"]);
    expect(await ids({ orderBy: [{ field: "n", dir: "desc" }] })).toEqual(["a", "c", "b", "d"]); // missing last
    expect(await ids({ orderBy: [{ field: "n", dir: "asc" }] })).toEqual(["b", "c", "a", "d"]);
    const p1 = await a.query("t", { orderBy: [{ field: "n", dir: "asc" }], limit: 3 });
    expect(p1.rows.map((d) => d.id)).toEqual(["b", "c", "a"]);
    const p2 = await a.query("t", { orderBy: [{ field: "n", dir: "asc" }], limit: 3, cursor: p1.cursor });
    expect(p2.rows.map((d) => d.id)).toEqual(["d"]);
    expect(p2.cursor).toBeUndefined();
    expect(await ids({ where: { tag: "none" } })).toEqual([]);
    expect((await a.query("empty")).rows).toEqual([]);
  });
  it("aggregate: count, sum, avg, min, max, groupBy", async () => {
    const a = await seed();
    expect(await a.aggregate("t", undefined, { op: "count" })).toBe(4);
    expect(await a.aggregate("t", { tag: "x" }, { op: "count" })).toBe(3);
    expect(await a.aggregate("t", undefined, { op: "sum", field: "n" })).toBe(6);
    expect(await a.aggregate("t", undefined, { op: "avg", field: "n" })).toBe(2);
    expect(await a.aggregate("t", undefined, { op: "min", field: "n" })).toBe(1);
    expect(await a.aggregate("t", undefined, { op: "max", field: "n" })).toBe(3);
    expect(await a.aggregate("t", undefined, { op: "sum", field: "n", groupBy: "tag" })).toEqual({ x: 5, y: 1 });
    expect(await a.aggregate("t", undefined, { op: "count", groupBy: "tag" })).toEqual({ x: 3, y: 1 });
  });
  it("tx commits, and a throw leaves everything as it was", async () => {
    const a = await seed();
    await a.tx(async (t) => { await t.put("t", { id: "e", n: 9 }); await t.del("t", "a"); });
    expect(await a.get("t", "e")).toBeTruthy();
    expect(await a.get("t", "a")).toBeUndefined();
    await expect(a.tx(async (t) => { await t.put("t", { id: "b", n: 100 }); await t.put("t", { id: "z" }); await t.del("t", "c"); throw new Error("no"); })).rejects.toThrow("no");
    expect(await a.get("t", "b")).toMatchObject({ n: 1 });
    expect(await a.get("t", "z")).toBeUndefined();
    expect(await a.get("t", "c")).toBeTruthy();
    expect(await a.tx(async () => 7)).toBe(7);
  });
  it("tx runs one at a time", async () => {
    const a = await make();
    await a.put("t", { id: "k", n: 0 });
    await Promise.all([1, 2, 3, 4, 5].map(() => a.tx(async (t) => { const d = (await t.get("t", "k"))!; await new Promise((r) => setTimeout(r, 1)); await t.put("t", { id: "k", n: (d.n as number) + 1 }); })));
    expect((await a.get("t", "k"))!.n).toBe(5);
  });
  it("subscribe hears puts and deletes until unsubscribed", async () => {
    const a = await make(), got: Change[] = [];
    const off = a.subscribe((c) => got.push(c));
    await a.put("t", { id: "1" });
    await a.del("t", "1");
    off();
    await a.put("t", { id: "2" });
    expect(got).toEqual([{ collection: "t", id: "1", kind: "put" }, { collection: "t", id: "1", kind: "del" }]);
  });
  it("files: content-addressed, ranged (files backend only)", async () => {
    const a = await make();
    if (!a.writeFile) return expect(a.readFile).toBeUndefined();
    const ref = await a.writeFile!(new Uint8Array([1, 2, 3, 4, 5]));
    expect(await a.writeFile!(new Uint8Array([1, 2, 3, 4, 5]))).toBe(ref);
    expect([...(await a.readFile!(ref))]).toEqual([1, 2, 3, 4, 5]);
    expect([...(await a.readFile!(ref, [1, 3]))]).toEqual([2, 3]);
    await expect(a.readFile!("00ff")).rejects.toThrow();
  });
});
