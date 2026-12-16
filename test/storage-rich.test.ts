// ADR 0066: relations, indexes, joins, cross-app queries, remote offline queue, mixed routing, expo Fs, 100k perf.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import type { Adapter, Doc, Placement, Schema } from "../spec/v3/storage";
import { crossApp, expoFs, filesAdapter, memoryFs, mixedAdapter, remoteAdapter, serveAdapter, sqliteAdapter, tinybaseAdapter, type Expo, type Rich, type Req } from "../packages/sync/storage/index";

const db = () => new DatabaseSync(":memory:");
const wrap = (d: DatabaseSync) => ({ execAsync: async (s: string) => void d.exec(s), runAsync: async (s: string, p: unknown[]) => void d.prepare(s).run(...(p as never[])), getAllAsync: async <T,>(s: string, p: unknown[]) => d.prepare(s).all(...(p as never[])) as T[] });
const sql = () => sqliteAdapter(wrap(db()));
const MAKERS: [string, () => Promise<Rich>][] = [["tinybase", async () => tinybaseAdapter()], ["sqlite", sql], ["files", async () => filesAdapter()], ["remote", async () => { const serve = serveAdapter(tinybaseAdapter()); return remoteAdapter(async (r) => serve(r)); }]];

const schema = (onDelete: "keep" | "cascade" | "null", many = false): Schema => ({ version: 1, relations: [{ from: "tasks", field: many ? "labels" : "project", to: many ? "labels" : "projects", many, onDelete }], indexes: [{ collection: "tasks", fields: ["title"], unique: true }] });

describe.each(MAKERS)("relations: %s", (_n, make) => {
  const seed = async (onDelete: "keep" | "cascade" | "null") => {
    const a = await make();
    await a.setSchema(schema(onDelete));
    await a.put("projects", { id: "p1", name: "Home" });
    await a.put("projects", { id: "p2", name: "Work" });
    for (const [id, project] of [["t1", "p1"], ["t2", "p1"], ["t3", "p2"], ["t4", "gone"]]) await a.put("tasks", { id, title: id, project });
    return a;
  };
  it("join gives each row its related docs; dangling links give none", async () => {
    const a = await seed("keep");
    const r = await a.join("tasks", { orderBy: [{ field: "id", dir: "asc" }] }, "project");
    expect(r.rows.map((x) => [x.doc.id, x.to.map((d) => d.name)])).toEqual([["t1", ["Home"]], ["t2", ["Home"]], ["t3", ["Work"]], ["t4", []]]);
    expect((await a.join("tasks", { where: { project: "p2" } }, "project")).rows).toHaveLength(1);
    await expect(a.join("tasks", {}, "nope")).rejects.toThrow();
  });
  it("many: a field holding a list of ids", async () => {
    const a = await make();
    await a.setSchema(schema("keep", true));
    await a.put("labels", { id: "x", n: "red" });
    await a.put("labels", { id: "y", n: "blue" });
    await a.put("tasks", { id: "t", title: "t", labels: ["x", "y", "zz"] });
    expect((await a.join("tasks", undefined, "labels")).rows[0].to.map((d) => d.n)).toEqual(["red", "blue"]);
  });
  it("onDelete keep leaves rows; null clears the field; cascade deletes (and is all-or-nothing)", async () => {
    let a = await seed("keep");
    await a.del("projects", "p1");
    expect((await a.get("tasks", "t1"))?.project).toBe("p1");
    a = await seed("null");
    await a.del("projects", "p1");
    expect(await a.get("tasks", "t1")).toEqual({ id: "t1", title: "t1" });
    expect((await a.get("tasks", "t3"))?.project).toBe("p2");
    a = await seed("cascade");
    await a.del("projects", "p1");
    expect((await a.query("tasks")).rows.map((d) => d.id)).toEqual(["t3", "t4"]);
    expect(await a.get("projects", "p1")).toBeUndefined();
  });
  it("a unique index refuses a second doc with the same value, but lets the same doc be saved again", async () => {
    const a = await seed("keep");
    await expect(a.put("tasks", { id: "t9", title: "t1" })).rejects.toThrow(/already/);
    expect(await a.get("tasks", "t9")).toBeUndefined();
    await a.put("tasks", { id: "t1", title: "t1", project: "p2" });
    expect((await a.get("tasks", "t1"))?.project).toBe("p2");
  });
});

describe("mixed: relations cross backends", () => {
  const ps: Placement[] = [{ workspace: "w", backend: "tinybase" }, { workspace: "w", collection: "tasks", backend: "sqlite" }, { workspace: "w", app: "other", collection: "x", backend: "files" }];
  const make = () => mixedAdapter(ps, (p) => (p.backend === "sqlite" ? sql() : p.backend === "files" ? filesAdapter() : tinybaseAdapter()), { workspace: "w", app: "todo" });
  it("joins tasks (SQLite) to projects (TinyBase) and cascades across them", async () => {
    const a = await make();
    await a.setSchema(schema("cascade"));
    await a.put("projects", { id: "p1", name: "Home" });
    await a.put("tasks", { id: "t1", title: "a", project: "p1" });
    expect((await a.join("tasks", undefined, "project")).rows[0].to[0].name).toBe("Home");
    await a.del("projects", "p1");
    expect((await a.query("tasks")).rows).toEqual([]);
  });
  it("tx rolls back on every backend; an app-scoped placement is not seen by other apps", async () => {
    const a = await make();
    await expect(a.tx(async (t) => { await t.put("tasks", { id: "1", title: "a" }); await t.put("projects", { id: "2" }); throw new Error("no"); })).rejects.toThrow("no");
    expect(await a.get("tasks", "1")).toBeUndefined();
    expect(await a.get("projects", "2")).toBeUndefined();
    await a.put("x", { id: "1" }); // not "other"'s collection: default backend
    const b = await mixedAdapter(ps, (p) => (p.backend === "files" ? filesAdapter() : tinybaseAdapter()), { workspace: "w", app: "other" });
    expect(b.backend).toBe("tinybase");
  });
  it("refuses a collection no placement covers", async () => {
    const a = await mixedAdapter([{ workspace: "w", collection: "only", backend: "tinybase" }], () => tinybaseAdapter(), { workspace: "w", app: "a" });
    await expect(a.get("else", "1")).rejects.toThrow(/set up/);
  });
});

describe("cross-app", () => {
  it("asks go through `allowed`; a join can reach another app's collection", async () => {
    const stores = { notes: tinybaseAdapter(), todo: tinybaseAdapter() };
    await stores.notes.put("notes", { id: "n1", title: "Milk" });
    await stores.todo.setSchema({ version: 1, relations: [{ from: "tasks", field: "note", to: "notes/notes", many: false, onDelete: "keep" }], indexes: [] });
    await stores.todo.put("tasks", { id: "t1", note: "n1" });
    const resolve = (_w: string, app: string) => stores[app as keyof typeof stores] as Adapter;
    const x = crossApp(resolve, "w", (by, app, c) => by === "todo" && app === "notes" && c === "notes");
    expect((await x.query("todo", "notes", "notes", { where: { title: { $prefix: "Mi" } } })).rows).toHaveLength(1);
    expect((await x.join("todo", "todo", "tasks", "note")).rows[0].to[0].title).toBe("Milk");
    expect(() => x.query("evil", "notes", "notes")).toThrow(/access/);
    await expect(x.join("evil", "todo", "tasks", "note")).rejects.toThrow(/access/);
  });
});

describe("remote", () => {
  const flaky = () => {
    const server = tinybaseAdapter(), serve = serveAdapter(server);
    const st = { up: true, sent: [] as Req[] };
    return { server, st, send: async (r: Req) => { if (!st.up) throw new Error("offline"); st.sent.push(r); return serve(r); } };
  };
  it("offline: writes land locally, queue in order, and flush when the server is back", async () => {
    const { server, st, send } = flaky();
    const a = remoteAdapter(send);
    st.up = false;
    await a.put("t", { id: "1", v: 1 });
    await a.put("t", { id: "2", v: 2 });
    await a.del("t", "1");
    expect(a.pending).toBe(3);
    expect((await a.query("t")).rows.map((d) => d.id)).toEqual(["2"]); // reads from this device's copy
    expect(await server.get("t", "2")).toBeUndefined();
    st.up = true;
    expect(await a.flush()).toBe(0);
    expect((await server.query("t")).rows.map((d) => d.id)).toEqual(["2"]);
  });
  it("a refusal from the server surfaces and is not queued; a new write waits behind the queue", async () => {
    const { server, st, send } = flaky();
    await server.setSchema({ version: 1, relations: [], indexes: [{ collection: "t", fields: ["k"], unique: true }] });
    const a = remoteAdapter(send);
    await a.put("t", { id: "1", k: "a" });
    await expect(a.put("t", { id: "2", k: "a" })).rejects.toThrow(/already/);
    expect(a.pending).toBe(0);
    st.up = false;
    await a.put("t", { id: "3", k: "c" });
    st.up = true;
    await a.put("t", { id: "4", k: "d" });
    expect(a.pending).toBe(0);
    expect((await server.query("t")).rows.map((d) => d.id)).toEqual(["1", "3", "4"]);
  });
  it("a wrong token is refused in plain words", async () => {
    const serve = serveAdapter(tinybaseAdapter(), "secret");
    const a = remoteAdapter(async (r) => serve({ ...r, token: "nope" } as Req));
    await expect(a.put("t", { id: "1" })).rejects.toThrow(/isn't allowed/);
  });
  it("files travel as base64 and stay content-addressed", async () => {
    const serve = serveAdapter(filesAdapter());
    const a = remoteAdapter(async (r) => serve(r));
    const ref = await a.writeFile!(new Uint8Array([9, 8, 7]));
    expect([...(await a.readFile!(ref, [1, 3]))]).toEqual([8, 7]);
  });
});

describe("expo-file-system binding", () => {
  // A fake of the expo File/Directory classes over a Map, to prove the binding (paths, folders, list, missing files).
  const fake = (): Expo => {
    const files = new Map<string, Uint8Array>(), dirs = new Set<string>();
    const join = (u: string[]) => u.join("/").replace(/\/+/g, "/").replace(/\/$/, "");
    class File { path: string; constructor(...u: string[]) { this.path = join(u); } get exists() { return files.has(this.path); } async bytes() { return files.get(this.path)!; } write(b: Uint8Array) { if (!dirs.has(this.path.replace(/\/[^/]*$/, ""))) throw new Error("no folder"); files.set(this.path, b); } create() {} delete() { files.delete(this.path); } }
    class Directory { path: string; constructor(...u: string[]) { this.path = join(u); } get exists() { return dirs.has(this.path); } create() { dirs.add(this.path); } list() { return [...files.keys()].filter((k) => k.startsWith(this.path + "/")).map((k) => ({ name: k.slice(this.path.length + 1) })); } }
    dirs.add("file:///data");
    return { File, Directory } as unknown as Expo;
  };
  it("runs the files adapter on it", async () => {
    const a = filesAdapter(expoFs(fake(), "file:///data/"));
    await a.put("t", { id: "a b", v: 1 });
    await a.put("t", { id: "c", v: 2 });
    expect((await a.query("t", { where: { v: { $gt: 1 } } })).rows.map((d) => d.id)).toEqual(["c"]);
    await a.del("t", "c");
    expect((await a.query("t")).rows.map((d) => d.id)).toEqual(["a b"]);
    const ref = await a.writeFile!(new Uint8Array([1, 2, 3]));
    expect([...(await a.readFile!(ref))]).toEqual([1, 2, 3]);
    await expect(a.readFile!("00")).rejects.toThrow();
  });
});

const BIG = `${homedir()}/.cache/utopia-2.7/items-100k.json`;
describe.skipIf(!existsSync(BIG))("100k items on SQLite", () => {
  it("an index is used and range + prefix queries agree with a plain scan", async () => {
    const items = JSON.parse(readFileSync(BIG, "utf8")) as Doc[], d = db(), a = await sqliteAdapter(wrap(d));
    d.exec("BEGIN"); // load fast: one transaction, straight into the table
    const ins = d.prepare("INSERT INTO docs (c, id, json) VALUES ('items', ?, ?)");
    for (const x of items) ins.run(x.id, JSON.stringify(x));
    d.exec("COMMIT");
    await a.setSchema({ version: 1, relations: [], indexes: [{ collection: "items", fields: ["app", "updatedAt"], unique: false }] });
    const lo = items[1000].updatedAt as number, where = { app: "notes", updatedAt: { $gt: lo } };
    const plan = d.prepare("EXPLAIN QUERY PLAN SELECT json FROM docs WHERE c = ? AND json_extract(json, '$.app') = ? AND typeof(json_extract(json, '$.updatedAt')) IN ('integer','real') AND json_extract(json, '$.updatedAt') > ?").all("items", "notes", lo).map((r) => String(r.detail)).join(" ");
    expect(plan).toMatch(/ix_items_app_updatedAt/);
    const got = (await a.query("items", { where, limit: 1e6 })).rows.map((x) => x.id).sort();
    expect(got).toEqual(items.filter((x) => x.app === "notes" && (x.updatedAt as number) > lo).map((x) => x.id).sort());
    expect(got.length).toBeGreaterThan(0);
    const pre = (await a.query("items", { where: { id: { $prefix: "i99" } }, limit: 1e6 })).rows.length;
    expect(pre).toBe(items.filter((x) => x.id.startsWith("i99")).length);
    expect(await a.aggregate("items", where, { op: "count" })).toBe(got.length);
  }, 30_000);
});
