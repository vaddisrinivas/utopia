import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { BASE, drime, OPS } from "../packages/drime/client";
import { drimeStore, drimeUser } from "../packages/drime/store";
// @ts-expect-error tsx-only script path
import { generate } from "../scripts/drime-client.mts";
import { syncFolder, type Snapshot } from "../src/utopia/folder";

const secrets = vi.hoisted(() => new Map<string, string>());
vi.mock("../src/utopia/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));

/** Drime's API in memory, as `fetch`: the calls drimeStore makes (packages/drime/openapi.yaml), tiny pages so paging is exercised. */
type E = { id: number; name: string; type: string; parent_id: number | null; hash: string; body: Uint8Array; trashed: boolean };
const API = "https://app.drime.cloud/api/v1";
const fake = () => {
  const entries: E[] = [], calls: string[] = [], urls: string[] = [], fail = { when: (_m: string, _p: string) => false };
  let n = 100;
  const add = (e: Partial<E> & { name: string }) => { const x: E = { id: ++n, type: "file", parent_id: null, hash: Buffer.from(`${n}|x`).toString("base64url"), body: new Uint8Array(), trashed: false, ...e }; entries.push(x); return x; };
  const json = (e: E) => ({ id: e.id, name: e.name, type: e.type, parent_id: e.parent_id, hash: e.hash, file_size: e.body.length });
  const fetch = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(url)), method = init.method ?? "GET", path = u.pathname.replace("/api/v1", ""), q = u.searchParams;
    urls.push(String(url));
    calls.push(`${method} ${path.replace(/\/download\/.+$/, "/download/:hash")}${q.has("folderId") ? " in folder" : q.get("type") === "folder" ? " folders" : ""}`);
    expect(u.origin + u.pathname.slice(0, 7)).toBe(API);
    if ((init.headers as Record<string, string>)?.authorization !== "Bearer tok") return Response.json({ message: "Unauthenticated." }, { status: 401 });
    if (fail.when(method, path)) return Response.json({ message: "Server Error" }, { status: 500 });
    const live = entries.filter((e) => !e.trashed);
    if (method === "GET" && path === "/users/me") return Response.json({ user: { id: 1, email: "me@example.com" }, status: "success" });
    if (method === "GET" && path === "/drive/file-entries") {
      expect(q.get("workspaceId")).toBe("0");
      const folder = q.get("folderId") ? Number(q.get("folderId")) : null;
      if (folder !== null && !live.some((e) => e.id === folder && e.type === "folder")) return Response.json({ message: "No query results" }, { status: 404 });
      const hits = live.filter((e) => e.parent_id === folder && (!q.get("type") || e.type === q.get("type")));
      const per = 2, page = Number(q.get("page") ?? 1), last = Math.max(1, Math.ceil(hits.length / per));
      return Response.json({ data: hits.slice((page - 1) * per, page * per).map(json), current_page: Math.min(page, last), last_page: last, per_page: per, total: hits.length });
    }
    if (method === "POST" && path === "/folders") {
      expect(q.get("workspaceId")).toBe("0");
      const b = JSON.parse(String(init.body));
      return Response.json({ status: "success", folder: json(add({ name: b.name, type: "folder", parent_id: b.parentId })) });
    }
    if (method === "POST" && path === "/uploads") {
      const form = await new Response(init.body as Uint8Array<ArrayBuffer>, { headers: { "content-type": String((init.headers as Record<string, string>)["content-type"]) } }).formData() as unknown as { get(k: string): File | string | null };
      const file = form.get("file") as File;
      expect([form.get("workspaceId"), file.name]).toEqual(["0", form.get("relativePath")]);
      return Response.json({ status: "success", fileEntry: json(add({ name: String(form.get("relativePath")), parent_id: Number(form.get("parentId")), body: new Uint8Array(await file.arrayBuffer()) })) }, { status: 201 });
    }
    const dl = path.match(/^\/file-entries\/download\/(.+)$/);
    if (method === "GET" && dl) {
      const e = live.find((x) => x.hash === dl[1]);
      return e ? new Response(e.body as Uint8Array<ArrayBuffer>) : Response.json({ message: "No query results" }, { status: 404 });
    }
    if (method === "POST" && path === "/file-entries/delete") {
      const b = JSON.parse(String(init.body));
      expect(b.deleteForever).toBe(false);
      for (const e of entries) if (b.entryIds.includes(e.id)) e.trashed = true;
      return Response.json({ status: "success" });
    }
    return new Response(null, { status: 400 });
  };
  return { entries, calls, urls, fail, fetch, add };
};
const app = (id: string) => ({ name: id, description: "", messages: [], utopia: { v: 1, id } }) as unknown as Snapshot["apps"][string];
const snap = (ids: string[], data: Snapshot["data"] = {}): Snapshot => ({ order: ids, apps: Object.fromEntries(ids.map((i) => [i, app(i)])), data, grants: {} });
const text = (e?: E) => (e ? new TextDecoder().decode(e.body) : undefined);
let d: ReturnType<typeof fake>;
const store = (memo = {}, token = "tok") => drimeStore(token, memo, d.fetch);
beforeEach(() => ((d = fake()), secrets.clear()));
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));
const folders = () => d.entries.filter((e) => e.type === "folder" && e.name === "Utopia" && !e.trashed);
const live = (name: string) => d.entries.filter((e) => e.name === name && !e.trashed);

describe("Drime folder", () => {
  it("makes one Utopia folder at the top and reuses it: by id within a session, by name from a new one", async () => {
    const memo = {};
    await store(memo).write("a.json", "1");
    await store(memo).write("b.json", "2");
    expect(folders()).toHaveLength(1);
    const lookups = () => d.calls.filter((c) => c.endsWith(" folders")).length;
    expect([d.calls.filter((c) => c === "POST /folders").length, lookups()]).toEqual([1, 1]); // the second round knew the id
    d.add({ name: "Utopia", type: "folder", parent_id: 5 }); // one somewhere else doesn't count
    await store().write("c.json", "3"); // another device: no memo, finds it by name
    expect([folders().filter((f) => f.parent_id === null).length, lookups()]).toEqual([1, 2]);
    expect(d.entries.filter((e) => e.type === "file").every((e) => e.parent_id === folders()[0].id)).toBe(true);
  });

  it("round trip: write, list (paged), read, overwrite, trash; skips subfolders and files elsewhere", async () => {
    const s = store();
    await s.write("notes.utopia.json", '{"a":1}\n');
    const dir = folders()[0].id;
    d.add({ name: "sub", type: "folder", parent_id: dir });
    d.add({ name: "elsewhere.json", parent_id: null });
    for (const i of [1, 2, 3, 4]) await s.write(`n${i}.json`, `"${i}"`);
    const t = store();
    expect((await t.list()).sort()).toEqual(["n1.json", "n2.json", "n3.json", "n4.json", "notes.utopia.json"]); // three pages of two
    expect(await t.read("notes.utopia.json")).toBe('{"a":1}\n');
    expect(await t.read("missing.json")).toBeNull();
    await t.write("notes.utopia.json", '{"a":"é ✓"}\n');
    expect(await s.read("notes.utopia.json")).toBe('{"a":"é ✓"}\n'); // s listed the old copy, now trashed: it looks again
    expect(await store().read("notes.utopia.json")).toBe('{"a":"é ✓"}\n');
    expect(live("notes.utopia.json")).toHaveLength(1); // the old copy went to the trash
    await t.remove("n1.json");
    expect(d.entries.find((e) => e.name === "n1.json")?.trashed).toBe(true); // Drime's trash, not deleted
    expect(await store().list()).not.toContain("n1.json");
    live("n2.json")[0].trashed = true; // gone between the listing and the read
    expect(await t.read("n2.json")).toBeNull();
  });

  it("media files go up and come down as the same bytes; a second write replaces the first", async () => {
    const all = Uint8Array.from({ length: 512 }, (_, i) => i % 256), s = store();
    await s.writeBytes("f-audio-loop-0123456789abcdef.mp3", all, "audio/mpeg");
    expect(await store().readBytes("f-audio-loop-0123456789abcdef.mp3")).toEqual(all);
    await s.writeBytes("f-audio-loop-0123456789abcdef.mp3", all.slice(0, 3), "audio/mpeg");
    expect(await store().readBytes("f-audio-loop-0123456789abcdef.mp3")).toEqual(all.slice(0, 3));
    expect(live("f-audio-loop-0123456789abcdef.mp3")).toHaveLength(1);
    expect(await s.readBytes("f-x-0000000000000000.mp3")).toBeNull();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: (b: Blob) => `blob:${b.size}` }));
    expect(await s.url("f-audio-loop-0123456789abcdef.mp3")).toBe("blob:3"); // the token never goes into a link
  });

  it("copies of one name (an overwrite whose trash failed, two devices at once): every device reads the newest", async () => {
    await store().write("utopia.json", "old");
    d.fail.when = (m, p) => m === "POST" && p === "/file-entries/delete";
    await store().write("utopia.json", "new"); // the old copy couldn't be trashed: still a success
    expect(live("utopia.json").map(text)).toEqual(["old", "new"]);
    expect(await store().read("utopia.json")).toBe("new");
    d.fail.when = () => false;
    await store().write("utopia.json", "newer");
    expect(await store().read("utopia.json")).toBe("newer");
  });

  it("two devices merge through it with syncFolder; files are plain JSON in the one folder", async () => {
    const a = await syncFolder(store(), snap(["notes"], { notes: { pages: [{ id: "1" }] } }), null);
    const b = await syncFolder(store(), snap(["money"], { money: { spent: [{ id: "x" }] } }), null);
    expect(Object.keys(b.apps).sort()).toEqual(["money", "notes"]);
    const a2 = await syncFolder(store(), a, a);
    expect(a2.data.money).toEqual({ spent: [{ id: "x" }] });
    const names = d.entries.filter((e) => e.type === "file" && !e.trashed).map((e) => e.name).sort();
    expect(names).toEqual(["money.data.json", "money.utopia.json", "notes.data.json", "notes.utopia.json", "utopia.json"]);
    expect(JSON.parse(text(live("notes.data.json")[0])!)).toEqual({ pages: [{ id: "1" }] });
    expect(d.entries.some((e) => text(e)?.includes("tok"))).toBe(false); // the token never lands in the folder...
    expect(d.urls.some((u) => u.includes("tok"))).toBe(false); // ...or in a URL
  });

  it("a failed upload throws, and the round stops before the index", async () => {
    d.fail.when = (m, p) => m === "POST" && p === "/uploads";
    await expect(store().write("x", "1")).rejects.toThrow("Drime said 500: Server Error");
    await expect(syncFolder(store(), snap(["notes"]), null)).rejects.toThrow("Drime said 500");
    expect(live("utopia.json")).toHaveLength(0);
  });

  it("a wrong token throws instead of reading as an empty folder", async () => {
    await expect(store({}, "old").list()).rejects.toThrow("Drime said 401: Unauthenticated.");
    await expect(syncFolder(store({}, "old"), snap(["notes"]), null)).rejects.toThrow("401");
    await expect(drimeUser("old", d.fetch)).rejects.toThrow("401");
    expect(await drimeUser("tok", d.fetch)).toMatchObject({ id: 1 });
  });

  it("a Utopia folder deleted on the web is found or made again", async () => {
    const memo: { folder?: number } = {};
    await store(memo).write("a.json", "1");
    folders()[0].trashed = true;
    await store(memo).write("b.json", "2");
    expect(folders()).toHaveLength(1);
    expect(memo.folder).toBe(folders()[0].id);
    expect(await store(memo).list()).toEqual(["b.json"]);
  });

  it("Settings: off by default; a token is checked before it is kept, and kept only as a secret", async () => {
    const local = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k) });
    vi.stubGlobal("fetch", d.fetch);
    const { connectDrime, drimeOn, forgetDrime, openDrime } = await import("../src/utopia/drime");
    expect([drimeOn(), await openDrime()]).toEqual([false, null]);
    await expect(connectDrime("  ")).rejects.toThrow("access token");
    await expect(connectDrime("wrong")).rejects.toThrow("401");
    expect([drimeOn(), secrets.has("drime")]).toEqual([false, false]);
    local.set("utopia:folderBase", "{}");
    expect(await connectDrime(" tok ")).toBe("Drime");
    expect([drimeOn(), secrets.get("drime"), local.get("utopia:folderName"), local.has("utopia:folderBase")]).toEqual([true, "tok", "Drime", false]);
    await syncFolder((await openDrime())!, snap(["notes"]), null);
    expect([...local.values()].some((v) => v.includes("tok"))).toBe(false);
    forgetDrime();
    expect([drimeOn(), await openDrime()]).toEqual([false, null]);
  });
});

describe("Drime client", () => {
  it("is what the generator makes from the spec now (rerun: npx tsx scripts/drime-client.mts)", () => {
    expect(readFileSync("packages/drime/client.ts", "utf8")).toBe(generate(readFileSync("packages/drime/openapi.yaml", "utf8")));
  });

  it("has every operation of the spec, with its method and path; undocumented ones say where they come from", () => {
    const spec = load(readFileSync("packages/drime/openapi.yaml", "utf8")) as { servers: { url: string }[]; paths: Record<string, Record<string, { operationId?: string; "x-undocumented"?: boolean; "x-source"?: string }>> };
    const ops = Object.entries(spec.paths).flatMap(([p, item]) => Object.entries(item).filter(([, o]) => o.operationId).map(([m, o]) => [o.operationId!, m.toUpperCase(), p, o] as const));
    expect(new Set(ops.map((o) => o[0])).size).toBe(ops.length);
    expect(Object.keys(OPS).sort()).toEqual(ops.map((o) => o[0]).sort());
    for (const [id, m, p] of ops) expect(OPS[id as keyof typeof OPS].slice(0, 2)).toEqual([m, p]);
    const extra = ops.filter((o) => o[3]["x-undocumented"]);
    expect(extra.length).toBeGreaterThan(10);
    expect(extra.every((o) => o[3]["x-source"] && o[2] in spec.paths)).toBe(true);
    expect(BASE).toBe(spec.servers[0].url);
    for (const id of ["indexEntry", "createFolder", "upload", "downloadFileByHash", "deleteEntries", "getLoggedUser"]) expect(ops.find((o) => o[0] === id)?.[3]["x-undocumented"]).toBeUndefined(); // the store uses documented routes only
  });

  it("fills paths and queries (arrays comma-joined), sends JSON, and names Drime's reason on errors", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const call = drime("tok", { base: "https://x.test/api", fetch: async (url, init = {}) => (seen.push({ url: String(url), init }), url.toString().includes("move") ? Response.json({ message: "This action is unauthorized." }, { status: 403 }) : Response.json({ ok: 1 })) });
    await call("indexEntry", { query: { parentIds: [1, 2], query: "a b", page: undefined } });
    await call("downloadFileByHash", { path: { hash: "Mz/I" } });
    await expect(call("entriesMove", { query: { workspaceId: 0 }, body: { entryIds: [1], destinationId: null } })).rejects.toMatchObject({ status: 403, message: "Drime said 403: This action is unauthorized." });
    expect(seen.map((s) => s.url)).toEqual(["https://x.test/api/drive/file-entries?parentIds=1%2C2&query=a%20b", "https://x.test/api/file-entries/download/Mz%2FI", "https://x.test/api/file-entries/move?workspaceId=0"]);
    expect(seen[2].init).toMatchObject({ method: "POST", body: '{"entryIds":[1],"destinationId":null}', headers: { authorization: "Bearer tok", "content-type": "application/json" } });
  });
});
