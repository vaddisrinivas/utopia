// @vitest-environment node
// Every kind of sync folder: a call that fails, a disk that is gone or a file the listing leaves out never counts as "deleted" (ADR 0170).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Connector } from "@utopia/runtime/connector";
import { driveStore } from "@utopia/runtime/session/drive";
import { drimeStore } from "@utopia/drime/store";
import { connectorStore, davStore, type Snapshot, type Store } from "@utopia/sync/folder";
import { macStore } from "@utopia/sync/macFolder";
import { drive, fake } from "./fakes";
import { syncFolder } from "./folderRound";

/** The one disk behind the phone's, the browser's and the Mac's folder; `call` counts what a round asks of it and lets the chosen one fail. */
const at = vi.hoisted(() => {
  const s = { files: new Map<string, string>(), n: 0, fail: -1, always: false, call: () => { if (s.always || s.n++ === s.fail) throw new DOMException("The disk is gone", "NotReadableError"); } };
  return s;
});
vi.mock("expo-file-system", () => {
  class File {
    constructor(readonly name: string) {}
    text = async () => (at.call(), at.files.get(this.name)!);
    write = (t: string) => { at.call(); at.files.set(this.name, t); };
    delete = () => { at.call(); at.files.delete(this.name); };
  }
  class Directory {
    name = "Utopia";
    get exists() { return !at.always; }
    list = () => { if (at.always) return []; at.call(); return [...at.files.keys()].map((n) => new File(n)); }; // a folder that is gone can list as empty
    createFile = (n: string) => (at.call(), at.files.set(n, ""), new File(n));
  }
  return { File, Directory };
});
vi.mock("idb-keyval", () => ({ get: async () => ({
  name: "Utopia",
  async *entries() { at.call(); for (const n of at.files.keys()) yield [n, { kind: "file" }]; },
  getFileHandle: async (n: string, o?: { create: boolean }) => {
    at.call();
    if (!at.files.has(n) && !o?.create) throw new DOMException("no file", "NotFoundError");
    return { getFile: async () => (at.call(), new Blob([at.files.get(n) ?? ""])), createWritable: async () => { let out = ""; return { write: async (t: string) => void (out = t), close: async () => { at.call(); at.files.set(n, out); } }; } };
  },
  removeEntry: async (n: string) => { at.call(); at.files.delete(n); },
  queryPermission: async () => "granted", requestPermission: async () => "granted",
}), set: async () => {}, del: async () => {} }));
const local = new Map([["utopia:folder", "file:///Utopia"]]);
beforeEach(() => {
  Object.assign(at, { files: new Map(), n: 0, fail: -1, always: false });
  vi.stubGlobal("localStorage", { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k) });
});

const failing = (f: typeof fetch) => (async (...a: Parameters<typeof fetch>) => { try { at.call(); } catch { return new Response("{}", { status: 503 }); } return f(...a); }) as typeof fetch;
const http = failing(async (url, init = {}) => {
  const n = decodeURIComponent(String(url).split("/").pop() ?? "");
  if (init.method === "PROPFIND" || !n) return new Response(["", ...at.files.keys()].map((k) => `<d:href>/Utopia/${k}</d:href>`).join(""), { status: 200 });
  if (init.method === "PUT") return at.files.set(n, await new Response(init.body).text()), new Response(null, { status: 201 });
  if (init.method === "DELETE") return new Response(null, { status: at.files.delete(n) ? 204 : 404 });
  return at.files.has(n) ? new Response(at.files.get(n)) : new Response(null, { status: 404 });
});
const S3 = { id: "s3", name: "S3", base: "https://s3.test/Utopia", auth: { type: "bearer" }, ops: { list: { path: "/" }, get: { path: "/{name}" }, put: { method: "PUT", path: "/{name}", body: "{data}" }, delete: { method: "DELETE", path: "/{name}" } } } as unknown as Connector;
const mac = { has: () => true, call: async (op: string, a: { name?: string; text?: string } = {}) => {
  try { at.call(); } catch { throw new Error("folder:disk"); }
  if (op === "folderList") return [...at.files.keys()];
  if (op === "folderRead") return at.files.get(a.name!) ?? null;
  return void (op === "folderWrite" ? at.files.set(a.name!, a.text!) : at.files.delete(a.name!));
} };
/** Each kind: a way to open it anew, as every round does. */
const kinds: [string, () => () => Promise<Store | null>][] = [
  ["phone folder", () => async () => (await import("../packages/sync/store")).openFolder()],
  ["browser folder", () => async () => (await import("../packages/sync/store.web")).openFolder()],
  ["Mac folder", () => async () => macStore(mac as never, "Utopia")],
  ["WebDAV", () => (vi.stubGlobal("fetch", http), async () => davStore("https://dav.test/Utopia/"))],
  ["own connector", () => async () => connectorStore(S3, { token: "t" }, http as never)],
  ["Google Drive", () => (vi.stubGlobal("fetch", failing(drive().fetch as typeof fetch)), async () => driveStore("tok"))],
  ["Drime", () => { const f = failing(fake().fetch as typeof fetch); return async () => drimeStore("tok", {}, f); }],
];
const app = (id: string) => ({ name: id, description: "", messages: [], utopia: { v: 1, id } });
const start = { order: ["notes", "habits"], apps: { notes: app("notes"), habits: app("habits") }, data: { notes: { pages: [{ id: "1", t: "one" }] }, habits: { list: [{ id: "h" }] } }, grants: {} } as unknown as Snapshot;
const none = { order: [], apps: {}, data: {}, grants: {} } as unknown as Snapshot;
const ids = (s: Snapshot) => [Object.keys(s.apps).sort(), (s.data.notes?.pages as { id: string }[] | undefined)?.map((p) => p.id).sort(), s.data.habits];
const whole = [["habits", "notes"], ["1", "2"], { list: [{ id: "h" }] }];

describe.each(kinds)("%s", (_, make) => {
  /** Another device put page 2 in the folder; this one has page 1 and knows nothing of it. */
  const filled = async () => {
    const open = make(), base = await syncFolder((await open())!, start, null);
    await syncFolder((await open())!, { ...base, data: { ...base.data, notes: { pages: [{ id: "2", t: "two" }, { id: "1", t: "one" }] } } } as Snapshot, base);
    return { open, base };
  };
  const round = async (open: () => Promise<Store | null>, mine: Snapshot, base: unknown) => { const s = await open(); if (!s) throw new Error("no folder"); return syncFolder(s, mine, base); };

  it("whatever call of a round fails, nothing is deleted, here or in the folder", async () => {
    for (let k = 0; k < 200; k++) {
      Object.assign(at, { files: new Map(), n: 0, fail: -1 });
      const { open, base } = await filled();
      Object.assign(at, { n: 0, fail: k });
      const got = await round(open, base, base).catch(() => null), done = at.n <= k;
      at.fail = -1;
      if (got) expect(ids(got)).toEqual(whole);
      expect(ids(await round(open, none, null))).toEqual(whole); // a new device
      expect(ids(await round(open, base, base))).toEqual(whole);
      if (done) return;
    }
    throw new Error("the round never ended");
  }, 60_000);

  it("the folder is gone: the round says so and the library stays", async () => {
    const { open, base } = await filled();
    const s = (await open())!;
    at.always = true;
    await expect(s.list().then(() => s.read("utopia.json"))).rejects.toThrow();
    await expect(s.read("utopia.crdt.json")).rejects.toThrow();
    await expect(round(open, base, base)).rejects.toThrow();
    at.always = false;
    expect(ids(await round(open, base, base))).toEqual(whole);
  });

  it("files the listing leaves out are on their way, not deleted; without the merge's own file the round waits", async () => {
    for (const late of ["notes.data.json", "habits.utopia.json"]) {
      const { open, base } = await filled();
      await (await open())!.remove(late);
      expect(ids(await round(open, base, base))).toEqual(whole);
      expect(await (await open())!.list()).toContain(late);
    }
    const { open, base } = await filled(), s = (await open())!, merge = (await s.read("utopia.crdt.json"))!;
    await s.remove("utopia.crdt.json");
    await expect(round(open, base, base)).rejects.toThrow("still uploading");
    await (await open())!.write("utopia.crdt.json", merge);
    expect(ids(await round(open, base, base))).toEqual(whole);
  });
});

it("turned off, a folder leaves no word that says it still syncs (SHELL2-6)", async () => {
  for (const load of [() => import("../packages/sync/store"), () => import("../packages/sync/store.web")]) {
    local.set("utopia:folderAt", "1");
    await (await load()).forgetFolder();
    expect(local.has("utopia:folderAt")).toBe(false);
    local.set("utopia:folder", "file:///Utopia");
  }
});
