import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { davStore, fileName, fileOf, filesIn, folderFiles, putFiles, readFile, sum, type Snapshot, type Store, syncFolder as round } from "@utopia/sync/folder";
import * as crdt from "@utopia/runtime/session/crdt";
import { syncFolder } from "./folderRound";

// the phone folder (expo-file-system) and the browser folder (a File System Access handle kept in idb-keyval), in memory
const disks = vi.hoisted(() => ({ phone: new Map<string, string | Uint8Array>(), web: new Map<string, BlobPart>() }));
vi.mock("expo-file-system", () => {
  class File {
    constructor(readonly name: string) {}
    get uri() {
      return `file:///Utopia/${this.name}`;
    }
    text = async () => new Blob([disks.phone.get(this.name) ?? ""] as BlobPart[]).text();
    bytes = async () => new Uint8Array(await new Blob([disks.phone.get(this.name) ?? ""] as BlobPart[]).arrayBuffer());
    write = (t: string | Uint8Array) => void disks.phone.set(this.name, t);
    delete = () => void disks.phone.delete(this.name);
  }
  class Directory {
    name = "Utopia";
    list = () => [...disks.phone.keys()].map((n) => new File(n));
    createFile = (n: string) => (disks.phone.set(n, ""), new File(n));
  }
  return { File, Directory };
});
vi.mock("idb-keyval", () => {
  const web = disks.web, handle = {
    name: "Utopia",
    async *entries() {
      for (const n of web.keys()) yield [n, { kind: "file" }];
    },
    getFileHandle: async (n: string, o?: { create: boolean }) => {
      if (!web.has(n) && !o?.create) throw new DOMException("no file", "NotFoundError");
      if (!web.has(n)) web.set(n, "");
      return { getFile: async () => new Blob([web.get(n) ?? ""]), createWritable: async () => ((out: BlobPart[] = []) => ({ write: async (t: BlobPart) => void out.push(t), close: async () => void web.set(n, new Blob(out)) }))() };
    },
    removeEntry: async (n: string) => void web.delete(n),
    queryPermission: async () => "granted",
    requestPermission: async () => "granted",
  };
  return { get: async () => handle, set: async () => {}, del: async () => {} };
});
/** A WebDAV server in memory, as `fetch`. */
const dav = (files = new Map<string, BodyInit>()) => async (url: string | URL, init: RequestInit = {}) => {
  const n = decodeURIComponent(String(url).split("/").pop() ?? ""), method = init.method ?? "GET";
  if (method === "PROPFIND") return new Response(`<d:multistatus><d:href>/Utopia/</d:href>${[...files.keys()].map((k) => `<d:href>/Utopia/${encodeURIComponent(k)}</d:href>`).join("")}</d:multistatus>`, { status: 207 });
  if (method === "PUT") return files.set(n, init.body!), new Response(null, { status: 201 });
  if (method === "DELETE") return new Response(null, { status: files.delete(n) ? 204 : 404 });
  return files.has(n) ? new Response(files.get(n)) : new Response(null, { status: 404 });
};
const local = new Map([["utopia:folder", "file:///Utopia"]]);
beforeAll(() => vi.stubGlobal("localStorage", { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k) }));
afterAll(() => vi.unstubAllGlobals());
const phone = "@utopia/sync/store"; // vitest prefers store.web.ts, so name the phone file outright

const memory = (files: Record<string, string> = {}, bytes: Record<string, Uint8Array> = {}): Store & { files: Record<string, string>; bytes: Record<string, Uint8Array> } => ({
  files, bytes, name: "mem",
  list: async () => [...Object.keys(files), ...Object.keys(bytes)],
  read: async (n) => files[n] ?? null,
  write: async (n, t) => void (files[n] = t),
  readBytes: async (n) => bytes[n] ?? null,
  writeBytes: async (n, b) => void (bytes[n] = b),
  remove: async (n) => void (delete files[n], delete bytes[n]),
  url: async (n) => `mem:${n}`,
});
const app = (id: string) => ({ name: id, description: "", messages: [], utopia: { v: 1, id } }) as unknown as Snapshot["apps"][string];
const snap = (ids: string[], data: Snapshot["data"] = {}): Snapshot => ({ order: ids, apps: Object.fromEntries(ids.map((i) => [i, app(i)])), data, grants: {} });

it("a file that can't be deleted is said, on the web and over WebDAV; one that is gone already is fine", async () => {
  const { openFolder } = await import("@utopia/sync/store.web"), web = (await openFolder())!, { get } = await import("idb-keyval"), h = (await get("x")) as { removeEntry(n: string): Promise<void> };
  const spy = vi.spyOn(h, "removeEntry").mockRejectedValueOnce(new DOMException("in use", "NoModificationAllowedError")).mockRejectedValueOnce(new DOMException("gone", "NotFoundError"));
  await expect(web.remove("a")).rejects.toThrow("in use");
  await expect(web.remove("a")).resolves.toBeUndefined();
  spy.mockRestore();
  let status = 423;
  vi.stubGlobal("fetch", async () => new Response(null, { status }));
  await expect(davStore("https://dav.test/Utopia/").remove("a")).rejects.toThrow("423");
  status = 404;
  await expect(davStore("https://dav.test/Utopia/").remove("a")).resolves.toBeUndefined();
});

describe("a WebDAV file changed by somebody else just before it is written (ADR 0181)", () => {
  /** `meanwhile` happens as the PUT of `at` arrives. `kind`: the server checks If-Match, doesn't, or says no to any (a proxy that alters the ETag), or knows no If-Match, or breaks off once it has the file. */
  const server = (files: Map<string, BodyInit>, kind: "checks" | "ignores" | "refuses" | "can't" | "breaks off", at: string, meanwhile: () => void) => {
    const plain = dav(files), tag = async (n: string) => `"${sum(new Uint8Array(await new Response(files.get(n)).arrayBuffer()))}"`;
    let done = false;
    return async (url: string | URL, init: RequestInit = {}) => {
      const n = decodeURIComponent(String(url).split("/").pop() ?? ""), want = new Headers(init.headers).get("if-match");
      if (init.method === "PUT" && n === at && !done) { done = true; meanwhile(); }
      if (init.method === "PUT" && want && (kind === "refuses" || (kind === "checks" && want !== (await tag(n))))) return new Response(null, { status: 412 });
      if (init.method === "PUT" && want && kind === "can't") return new Response(null, { status: 501 });
      const r = await plain(url, init);
      if (init.method === "PUT" && want && kind === "breaks off") throw new TypeError("Failed to fetch");
      return (init.method ?? "GET") === "GET" && r.ok ? new Response(await r.arrayBuffer(), { headers: { etag: await tag(n) } }) : r;
    };
  };
  const FILE = "notes.data.json", page = (id: string, t: string) => ({ id, t }), notes = (...pages: object[]) => snap(["notes"], { notes: { pages } } as never);
  const start = async (kind: Parameters<typeof server>[1], change: boolean) => {
    const files = new Map<string, BodyInit>();
    vi.stubGlobal("fetch", dav(files));
    const base = await syncFolder(davStore("https://dav.test/Utopia/"), notes(page("1", "one")), null);
    vi.stubGlobal("fetch", server(files, kind, FILE, () => change && files.set(FILE, String(files.get(FILE)).replace("one", "by hand"))));
    return { files, base, got: await syncFolder(davStore("https://dav.test/Utopia/"), notes(page("1", "one"), page("2", "two")), base) };
  };
  it("where the server checks, the change is taken in, not written over", async () => {
    const { got, files } = await start("checks", true);
    expect([got.data.notes, String(files.get(FILE))]).toEqual([{ pages: [page("1", "by hand"), page("2", "two")] }, expect.stringContaining("by hand")]);
  });
  it.each(["checks", "ignores", "refuses", "can't", "breaks off"] as const)("with no change in between it is written (a server that %s)", async (kind) => {
    const { got, files } = await start(kind, false);
    expect([got.data.notes, String(files.get(FILE))]).toEqual([{ pages: [page("1", "one"), page("2", "two")] }, expect.stringContaining("two")]);
  });
});

describe("folder sync", () => {
  it("two devices meet in one folder: union of apps, data merged, files are plain JSON", async () => {
    const f = memory();
    const a = await syncFolder(f, snap(["notes"], { notes: { pages: [{ id: "1" }] } }), null);
    expect(Object.keys(f.files).sort()).toEqual(["notes.data.json", "notes.utopia.json", "utopia.crdt.json", "utopia.json"]);
    const b = await syncFolder(f, snap(["money"], { money: { spent: [{ id: "x" }] } }), null);
    expect(Object.keys(b.apps).sort()).toEqual(["money", "notes"]);
    const a2 = await syncFolder(f, a, a);
    expect(Object.keys(a2.apps).sort()).toEqual(["money", "notes"]);
    expect(a2.data.money).toEqual({ spent: [{ id: "x" }] });
  });
  it("a removal on one device removes the files; conflict copies are ignored", async () => {
    const f = memory();
    const base = await syncFolder(f, snap(["a", "b"]), null);
    f.files["a (1).utopia.json"] = JSON.stringify(app("a"));
    const after = await syncFolder(f, snap(["a"]), base);
    expect(Object.keys(after.apps)).toEqual(["a"]);
    expect(f.files["b.utopia.json"]).toBeUndefined();
  });
  for (const left of [false, true]) it(`what is typed in an app another device removed gets no file, and deleted it doesn't come back${left ? " from the file 2.8.9 left there" : ""}`, async () => {
    local.delete("utopia:heldChanges"); const f = memory(), items = (...ids: string[]) => snap(["a"], { a: { items: ids.map((id) => ({ id, text: id })) } }), start = items("x"), A = crdt.seed(start), B = crdt.seed(start), of = (s: typeof A) => (crdt.snapshot(s) as Snapshot).data?.a;
    await round(f, A, null); await round(f, B, start);
    crdt.edit(A, start, items("x", "n")); crdt.edit(B, start, snap([]));
    await round(f, B, start); await round(f, A, start);
    expect([JSON.stringify(of(A)).includes('"n"'), Object.keys(f.files).filter((n) => n.startsWith("a."))]).toEqual([true, []]);
    const old = `${JSON.stringify(of(A), null, 1)}\n`; if (left) f.files["a.data.json"] = old;
    crdt.edit(A, crdt.snapshot(A), snap([])); // deleted, as when the app is put back and removed once more
    for (const s of [A, B, A]) { await round(f, s, start); expect([of(s), Object.keys(f.files).filter((n) => n.startsWith("a."))]).toEqual([undefined, []]); }
    expect((local.get("utopia:heldChanges") ?? "").includes('\\"n\\"')).toBe(left); // nobody can say that its lines are anywhere else: the person is asked
  });
  it.each(["its app never comes", "its app comes a round later"])("a data file that comes before its app, %s: its text is asked about", async (how) => {
    local.delete("utopia:heldChanges");
    const f = memory(), base = snap(["b"], { b: { t: "x" } }), s = crdt.seed(base);
    await round(f, s, null);
    f.files["budget.data.json"] = JSON.stringify({ text: "only here" });
    await round(f, s, base);
    if (how.endsWith("later")) { f.files["budget.utopia.json"] = JSON.stringify(app("budget")); await round(f, s, crdt.snapshot(s)); }
    expect(local.get("utopia:heldChanges")).toContain("only here");
  });
  it("publisher pins travel in the index with their apps", async () => {
    const f = memory();
    await syncFolder(f, { ...snap(["a"]), signers: { a: "k1" } }, null);
    expect(JSON.parse(f.files["utopia.json"]).signers).toEqual({ a: "k1" });
    expect((await syncFolder(f, snap(["b"]), null)).signers).toEqual({ a: "k1" });
  });
  it("a clash keeps the newer change; a device with no base doesn't bring deletions back", async () => {
    const f = memory();
    const start = await syncFolder(f, snap(["notes", "habits"], { notes: { pages: [{ id: "1", t: "a" }, { id: "2", t: "b" }] } }), null);
    // the phone edits page 1 last, deletes page 2 and removes Habits; the laptop edited page 1 earlier, then lost its base
    await syncFolder(f, { ...snap(["notes"], { notes: { pages: [{ id: "1", t: "phone" }] } }) }, start);
    const laptop = await syncFolder(f, { ...start, data: { notes: { pages: [{ id: "1", t: "laptop" }, { id: "2", t: "b" }] } } }, null);
    expect(laptop.data.notes).toEqual({ pages: [{ id: "1", t: "phone" }] });
    expect(Object.keys(laptop.apps)).toEqual(["notes"]);
    expect(f.files["habits.utopia.json"]).toBeUndefined();
  });
  it("a file the index names and the folder doesn't show yet is on its way, not deleted", async () => {
    for (const late of ["notes.data.json", "notes.utopia.json"]) {
      const f = memory(), one = snap(["notes", "habits"], { notes: { pages: [{ id: "1" }] } });
      await syncFolder(f, one, null);
      const file = f.files[late];
      delete f.files[late];
      const b = await syncFolder(f, snap(["habits"]), snap(["habits"]));
      expect([Object.keys(b.apps).sort(), b.data.notes]).toEqual([["habits", "notes"], one.data.notes]);
      expect(JSON.parse(f.files[late])).toEqual(JSON.parse(file));
    }
  });
  it("a file changed by hand against an edit here nobody has seen: both are kept, one as a conflict", async () => {
    const f = memory(), base = await syncFolder(f, snap(["notes"], { notes: { pages: [{ id: "1", t: "a" }] } }), null), index = f.files["utopia.json"];
    f.files["notes.data.json"] = JSON.stringify({ pages: [{ id: "1", t: "by hand" }] });
    const store = crdt.seed(base);
    crdt.edit(store, base, { ...base, data: { notes: { pages: [{ id: "1", t: "here" }] } } });
    expect(f.files["utopia.json"]).toBe(index);
    await round(f, store, base);
    const shown = (crdt.snapshot(store) as Snapshot).data.notes.pages, clash = crdt.open(store);
    expect([JSON.stringify(shown), ...clash.flatMap((c) => [c.other, c.keep])].join()).toMatch(/here.*by hand|by hand.*here/);
    expect(clash).toHaveLength(1);
  });
  it("a half-uploaded file stops the round instead of looking like a deletion", async () => {
    const f = memory();
    const base = await syncFolder(f, snap(["a", "b"]), null);
    f.files["b.utopia.json"] = '{"name": "b", "desc';
    await expect(syncFolder(f, base, base)).rejects.toThrow();
    expect(f.files["a.utopia.json"]).toBeDefined();
  });
  it("a file cut short, or older than the index, is refused until the new one lands", async () => {
    const f = memory(), v1 = { pages: [{ id: "1" }, { id: "2" }] };
    const laptop = await syncFolder(f, snap(["notes"], { notes: { pages: [{ id: "1" }] } }), null), old = f.files["notes.data.json"];
    await syncFolder(f, { ...laptop, data: { notes: v1 } }, laptop); // the phone adds page 2
    const index = f.files["utopia.json"], v1file = f.files["notes.data.json"];
    // on the laptop the new index came down first; the notes file is still the old one, then half downloaded
    f.files["notes.data.json"] = old;
    await expect(syncFolder(f, laptop, laptop)).rejects.toThrow("notes.data.json is still uploading");
    f.files["notes.data.json"] = v1file.slice(0, v1file.length - 8);
    await expect(syncFolder(f, laptop, laptop)).rejects.toThrow();
    expect(f.files["utopia.json"]).toBe(index);
    f.files["notes.data.json"] = v1file;
    expect((await syncFolder(f, laptop, laptop)).data.notes).toEqual(v1);
  });
  it("a folder from before 2.8.8 stays exactly as it is, and the app says why (ADR 0198)", async () => {
    const notes = { pages: [{ id: "1" }] }, old = (v: unknown) => JSON.stringify(v, null, 1); // how older versions write
    for (const sums of [undefined, { "notes.data.json": "0123456789abcdef" }]) {
      const f = memory({ "utopia.json": old({ app: "Utopia", order: ["notes"], grants: {}, sums }), "notes.utopia.json": old(app("notes")), "notes.data.json": old(notes) }), was = JSON.stringify(f.files);
      await expect(syncFolder(f, snap(["mine"], { mine: { n: [1] } }), null)).rejects.toThrow(/made by an older Utopia, before 2.8.8/);
      expect(JSON.stringify(f.files)).toBe(was);
    }
  });
  it("a change by hand or another program, which leaves the hashes alone, is taken rather than refused", async () => {
    const f = memory(), edited = { pages: [{ id: "1" }, { id: "2" }] };
    await syncFolder(f, snap(["notes"], { notes: { pages: [{ id: "1" }] } }), null);
    f.files["notes.data.json"] = JSON.stringify(edited, null, 1);
    const fresh = await syncFolder(f, snap([]), null); // even on a device with no last sync to compare with
    expect(fresh.data.notes).toEqual(edited);
    await expect(syncFolder(f, snap([]), null)).resolves.toMatchObject({ data: { notes: edited } });
  });
  it("a write that doesn't land stops the round before the index, and the next round heals", async () => {
    const f = memory(), write = f.write;
    const start = await syncFolder(f, snap(["a", "b"], { a: { n: [] }, b: { n: [] } }), null), index = f.files["utopia.json"];
    const next = { ...start, data: { a: { n: [{ id: "1" }] }, b: { n: [{ id: "2" }] } } };
    f.write = async (n, t) => (n === "b.data.json" ? Promise.reject(new Error("offline")) : write(n, t));
    await expect(syncFolder(f, next, start)).rejects.toThrow("offline");
    f.write = async (n, t) => void (n === "b.data.json" || (await write(n, t))); // the folder says yes but keeps nothing
    await expect(syncFolder(f, next, start)).rejects.toThrow("Couldn't save b.data.json");
    expect(f.files["utopia.json"]).toBe(index); // a.data.json is new, but the index never vouched for it...
    await expect(syncFolder(f, snap([]), null)).rejects.toThrow("a.data.json is still uploading"); // ...so a device with nothing to compare waits
    f.write = write;
    expect((await syncFolder(f, next, start)).data).toEqual(next.data); // the index still says what this device saw last, so it goes on
    await expect(syncFolder(f, snap([]), null)).resolves.toMatchObject({ data: next.data });
  });
  const stores: [string, () => Promise<Store | null>][] = [
    ["memory", async () => memory()],
    ["WebDAV", async () => (vi.stubGlobal("fetch", dav()), davStore("https://dav.test/Utopia/"))],
    ["phone folder", async () => ((await import(phone)) as typeof import("@utopia/sync/store")).openFolder()],
    ["browser folder", async () => (await import("@utopia/sync/store.web")).openFolder()],
  ];
  it.each(stores)("the %s store keeps a media file's bytes as they are", async (_, open) => {
    const s = (await open())!, all = Uint8Array.from({ length: 512 }, (_, i) => i % 256), n = fileName("audio-loop", bytesToHex(sha256(all)), "mp3");
    await s.writeBytes(n, all, "audio/mpeg");
    expect(await s.readBytes(n)).toEqual(all);
    expect(await readFile(s, n)).toEqual(all);
    expect(await s.list()).toContain(n);
    expect(await s.readBytes("f-x-0000000000000000.mp3")).toBeNull();
    await s.remove(n);
    expect(await s.list()).not.toContain(n);
  });
  it("a file somebody named with a bare % doesn't stop the folder from being listed", async () => {
    vi.stubGlobal("fetch", async () => new Response("<d:multistatus><d:href>/Utopia/</d:href><d:href>/Utopia/100% mine.txt</d:href><d:href>/Utopia/a%20b.json</d:href></d:multistatus>", { status: 207 }));
    expect(await davStore("https://dav.test/Utopia/").list()).toEqual(["100% mine.txt", "a b.json"]);
  });
  it("a media file the server can't give just now stops the move to readable files, which goes on later", async () => {
    const { convert, sealedStore } = await import("@utopia/sync/sealed"), files = new Map<string, BodyInit>(), ok = dav(files), key = new Uint8Array(32).fill(7), b = new TextEncoder().encode("a song"), n = `f-audio-loop-${sum(b)}.mp3`;
    let busy = false;
    vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit = {}) => (busy && !init.method && String(url).endsWith(".mp3") ? new Response(null, { status: 503 }) : ok(url, init)));
    const s = davStore("https://dav.test/Utopia/");
    await sealedStore(s, key).writeBytes(n, b, "audio/mpeg");
    busy = true;
    await expect(convert(s, key, true)).rejects.toThrow("503"); // counted as moved, it would stay sealed for good
    busy = false;
    expect(await convert(s, key, true)).toBe(1);
    expect(await s.readBytes(n)).toEqual(b);
  });
  it.each(stores)("a clean round trip through the %s store", async (_, open) => {
    const s = (await open())!, notes = { pages: [{ id: "1", t: "café ✓" }] }, money = { spent: [{ id: "x" }] };
    const a = await syncFolder(s, snap(["notes"], { notes }), null);
    await syncFolder(s, snap(["money"], { money }), null);
    const again = await syncFolder(s, a, a);
    expect(again.data).toEqual({ notes, money });
    expect(Object.keys(again.apps).sort()).toEqual(["money", "notes"]);
    const sums = JSON.parse((await s.read("utopia.json"))!).sums;
    expect(Object.keys(sums)).toEqual(["money.data.json", "money.utopia.json", "notes.data.json", "notes.utopia.json", "utopia.crdt.json"]);
    for (const n of Object.keys(sums)) expect(await s.read(n)).toMatch(/\}\n$/);
    expect((await s.list()).sort()).toEqual([...Object.keys(sums), "utopia.json"]);
  });
});

describe("media files", () => {
  const bytes = new TextEncoder().encode("a sound"), n = fileName("audio-loop", bytesToHex(sha256(bytes)), "MP3"), zero = `f-a-${"0".repeat(16)}.png`;
  it("are named by their bytes, with a safe app id and a known extension only", () => {
    expect(n).toBe(`f-audio-loop-${sum(bytes)}.mp3`);
    expect(fileName("Bad App/..", "ABCDEF0123456789ff", "my diary")).toBe("f-utopia-abcdef0123456789.bin"); // never user text
    expect(fileName("", sum(bytes), "jpeg")).toBe(`f-utopia-${sum(bytes)}.jpeg`);
  });
  it("are found wherever data names them, and only there", () => {
    const phone = `file:///var/mobile/Containers/Data/Application/AB-12/Documents/${n}`;
    expect([fileOf(`media:${n}`), fileOf(phone)]).toEqual([n, n]);
    expect(fileOf("media:k2x9abc")).toBeUndefined(); // an older web-only id
    expect(fileOf(`https://example.org/${n}`)).toBeUndefined();
    expect([...filesIn({ sounds: [{ uri: `media:${n}` }], notes: `![x](${phone}) and media:${zero}`, other: `x${zero}`, n: 1 })]).toEqual([n, zero]);
  });
  it("go up only where the folder lacks them; one not all there reads as missing; apps' files aren't the person's", async () => {
    const f = memory({}, { [n]: bytes }), other = Uint8Array.of(1, 2, 3), m = fileName("audio-loop", bytesToHex(sha256(other)), "m4a");
    const get = vi.fn(async (x: string) => (x === m ? { bytes: other, mime: "audio/mp4" } : null)), write = f.writeBytes;
    f.writeBytes = async () => Promise.reject(new Error("offline"));
    expect(await putFiles(f, new Set([n, m, zero]), get)).toEqual([m]); // didn't go up: next round, and the data still syncs
    f.writeBytes = write;
    get.mockClear();
    expect(await putFiles(f, new Set([n, m, zero]), get)).toEqual([]);
    expect(get.mock.calls.map(([x]) => x)).toEqual([m, zero]); // n was there already; zero isn't on this device
    expect(f.bytes[m]).toEqual(other);
    f.bytes[m] = other.slice(0, 2); // still uploading
    expect(await readFile(f, m)).toBeNull();
    expect(await folderFiles(memory({ "utopia.json": "{}", "notes.data.json.1a2b3c4d.unfinished": "{" }, { [n]: bytes, "holiday.jpg": bytes, "my novel.unfinished": bytes }))).toEqual([{ id: "holiday.jpg", name: "holiday.jpg", url: "mem:holiday.jpg" }, { id: "my novel.unfinished", name: "my novel.unfinished", url: "mem:my novel.unfinished" }]);
  });
});

/** `f`, counting how often each file is read. */
const counted = (f: ReturnType<typeof memory>) => { const reads: Record<string, number> = {}; return { reads, store: { ...f, read: async (n: string) => { reads[n] = (reads[n] ?? 0) + 1; return f.read(n); } } }; };
const five = ["a", "b", "c", "d", "e"], notes = (x: Record<string, string> = {}) => snap(five, Object.fromEntries(five.map((id) => [id, { text: x[id] ?? id }])));
it("only a file the round writes is looked at once more before it is written", async () => {
  const f = memory(), was = await syncFolder(f, notes(), null), still = counted(f), one = counted(f);
  await syncFolder(still.store, was, was); await syncFolder(one.store, notes({ a: "new" }), was);
  const all = (r: Record<string, number>) => Object.values(r).reduce((x, y) => x + y, 0);
  process.stderr.write(`SAID reads of a round over five apps: nothing changed ${all(still.reads)}, one app's data changed ${all(one.reads)}\n`);
  expect(five.flatMap((id) => [still.reads[`${id}.data.json`], still.reads[`${id}.utopia.json`], one.reads[`${id}.utopia.json`]])).toEqual(five.flatMap(() => [1, 1, 1]));
  expect(five.map((id) => one.reads[`${id}.data.json`])).toEqual([4, 1, 1, 1, 1]); // as the round begins, before its write, after it, and before the index
});
/** `f`, where somebody saves `text` as `n` right after the round's first look at `at`. */
const meanwhile = (f: ReturnType<typeof memory>, at: string, n: string, text: string): Store => { let did = false; return { ...f, read: async (x) => { const t = await f.read(x); if (x === at && !did) { did = true; f.files[n] = text; } return t; } }; };
it("a file that came after the round looked is read before it is written over", async () => {
  const f = memory(), was = await syncFolder(f, snap(["a"]), null);
  expect(f.files["a.data.json"]).toBeUndefined();
  const now = await syncFolder(meanwhile(f, "a.utopia.json", "a.data.json", '{ "hand": "by hand" }'), snap(["a"], { a: { text: "mine" } }), was);
  expect(now.data.a).toEqual({ text: "mine", hand: "by hand" });
  expect(JSON.parse(f.files["a.data.json"]!)).toEqual(now.data.a);
});
it("a file saved during the round is read again before it is removed", async () => {
  const f = memory(), was = await syncFolder(f, notes(), null), s = meanwhile(f, "a.data.json", "a.data.json", '{ "text": "by hand" }');
  let seen = false, unseen = false;
  await syncFolder({ ...s, read: async (n) => { const t = await s.read(n); if (t?.includes("by hand")) seen = true; return t; }, remove: async (n) => { if (n === "a.data.json" && !seen) unseen = true; await s.remove(n); } }, snap(five.slice(1), Object.fromEntries(five.slice(1).map((id) => [id, { text: id }]))), was);
  expect([seen, unseen]).toEqual([true, false]);
});
it("two devices with a round at the same time, over and over: every round ends, and both edits arrive on both", async () => {
  const ended: Record<string, number> = {};
  for (let seed = 1; seed <= 25; seed++) {
    let r = seed;
    const f = memory(), start = await syncFolder(f, notes(), null), rest = async () => { for (let i = (r = (r * 16807) % 2147483647) % 4; i > 0; i--) await new Promise((ok) => setImmediate(ok)); };
    const slow: Store = { ...f, read: async (n) => { await rest(); return f.read(n); }, write: async (n, t) => { await rest(); return f.write(n, t); }, list: async () => { await rest(); return f.list(); } };
    const ds = [{ base: start, mine: notes({ a: "of one", b: "of one" }) }, { base: start, mine: notes({ b: "of two", c: "of two" }) }];
    const turn = (d: (typeof ds)[number]) => syncFolder(slow, d.mine, d.base).then((now) => { d.base = d.mine = now; return "through"; }, (e: Error) => e.message.replace(/^\S+ /, "")).then((x) => (ended[x] = (ended[x] ?? 0) + 1));
    for (let i = 0; i < 4; i++) await Promise.all(ds.map(turn));
    for (const d of [...ds, ...ds]) await turn(d);
    for (const d of ds) expect([d.mine.data.a, d.mine.data.c], `run ${seed}`).toEqual([{ text: "of one" }, { text: "of two" }]);
    expect(ds[0]!.mine.data.b, `run ${seed}`).toEqual(ds[1]!.mine.data.b);
  }
  process.stderr.write(`SAID two at once: ${JSON.stringify(ended)}\n`);
});
