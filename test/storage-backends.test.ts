// Every storage backend Utopia can fake in Node (memory, WebDAV, Google Drive, Drime): a backup restores to an identical state, the library's files are
// ciphertext there by default, an older plain folder is moved to sealed without losing a file, and "keep files readable" moves it back.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import type { Snapshot, Store } from "@utopia/sync/folder";
import { drive, fake } from "./fakes";
import { syncFolder } from "./folderRound";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));
let folderStore: Store | null = null;
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folderStore }));
const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { key: (i: number) => [...ls.keys()][i] ?? null, get length() { return ls.size; }, getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear() } });
const { library } = await import("@utopia/device/device");
const { makeBackup, backupText } = await import("@utopia/device/backup");
const { backupNow, backupTo, readBackup, listBackups, setPlan, plan } = await import("@utopia/device/backups");
const { davStore, putFiles, readFile, fileName, sum } = await import("@utopia/sync/folder");
const { drimeStore } = await import("@utopia/drime/store");
const { driveStore } = await import("@utopia/runtime/session/drive");
const { convert, homeStore, leftShut, setReadable, sealedStore, storeKey } = await import("@utopia/sync/sealed");

const SECRET = "Secret plan: tell nobody";
/** Where the raw (what the service really holds) bytes can be looked at: each backend's files as text. */
type Backend = { name: string; make: () => { store: Store; raw: () => Promise<string[]> } };
const memory = (): ReturnType<Backend["make"]> => {
  const f = new Map<string, Uint8Array>(), enc = new TextEncoder(), dec = new TextDecoder();
  const store: Store = {
    name: "Memory", list: async () => [...f.keys()], read: async (n) => (f.has(n) ? dec.decode(f.get(n)) : null), write: async (n, t) => void f.set(n, enc.encode(t)),
    readBytes: async (n) => f.get(n) ?? null, writeBytes: async (n, b) => void f.set(n, b), remove: async (n) => void f.delete(n), url: async () => "",
  };
  return { store, raw: async () => [...f.values()].map((b) => Buffer.from(b).toString("latin1")) };
};
/** A WebDAV server in memory: PROPFIND lists, GET/PUT/DELETE one file. */
const webdav = (): ReturnType<Backend["make"]> => {
  const f = new Map<string, Uint8Array>(), root = "https://dav.example.com/Utopia/";
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const n = decodeURIComponent(String(url).slice(root.length)), m = init.method ?? "GET";
    if (m === "PROPFIND") return new Response(`<multistatus><response><href>/Utopia/</href></response>${[...f.keys()].map((k) => `<response><href>/Utopia/${encodeURIComponent(k)}</href></response>`).join("")}</multistatus>`);
    if (m === "PUT") return (f.set(n, new Uint8Array(await new Response(init.body as BodyInit).arrayBuffer())), new Response(null, { status: 201 }));
    if (m === "DELETE") return (f.delete(n), new Response(null, { status: 204 }));
    return f.has(n) ? new Response(f.get(n) as Uint8Array<ArrayBuffer>) : new Response(null, { status: 404 });
  });
  return { store: davStore(root, "me", "pw"), raw: async () => [...f.values()].map((b) => Buffer.from(b).toString("latin1")) };
};
const googleDrive = (): ReturnType<Backend["make"]> => {
  const g = drive();
  vi.stubGlobal("fetch", g.fetch);
  return { store: driveStore("tok"), raw: async () => g.files.filter((x) => x.mimeType !== "application/vnd.google-apps.folder").map((x) => x.body) };
};
const drimeCloud = (): ReturnType<Backend["make"]> => {
  const d = fake();
  return { store: drimeStore("tok", {}, d.fetch), raw: async () => d.entries.filter((e) => e.type === "file" && !e.trashed).map((e) => Buffer.from(e.body).toString("latin1")) };
};
const BACKENDS: Backend[] = [{ name: "memory", make: memory }, { name: "WebDAV", make: webdav }, { name: "Google Drive", make: googleDrive }, { name: "Drime", make: drimeCloud }];

const app = (id: string) => ({ name: id, description: "", messages: [], utopia: { v: 1, id } }) as unknown as Snapshot["apps"][string];
const snap = (): Snapshot => ({ order: ["a", "b"], apps: { a: app("a"), b: app("b") }, data: { a: { notes: [{ id: "1", text: SECRET }] }, b: { n: [{ id: "x", text: "ok" }] } }, grants: {} });
const code = () => library.vaultCode();
const state = () => { const { at: _at, ...b } = makeBackup(); return JSON.parse(JSON.stringify(b)); };

beforeEach(() => {
  ls.clear();
  secrets.clear();
  library.ids().forEach(library.remove);
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "a", name: SECRET }] });
});

describe.each(BACKENDS)("$name", ({ make }) => {
  it("a sealed backup restores to an identical state, and the service never holds a readable copy", async () => {
    const { store, raw } = make(), s = (await homeStore(store, code()))!, before = state();
    const name = await backupTo(s, backupText(), 10);
    expect((await raw()).join("")).not.toContain(SECRET);
    expect(await listBackups(s)).toEqual([name]);
    library.ids().forEach(library.remove); // a wiped device
    expect(library.ids()).toEqual([]);
    const { restoreBackup } = await import("@utopia/device/backup");
    restoreBackup(await readBackup(s, name), "replace");
    expect(state()).toEqual(before);
  });

  it("a folder round is ciphertext at rest and a second device reads the same library back", async () => {
    const { store, raw } = make(), s = (await homeStore(store, code()))!;
    await syncFolder(s, snap(), null);
    expect((await raw()).join("")).not.toContain(SECRET);
    expect((await store.read("utopia.json"))!.startsWith("utopia-sealed-1:")).toBe(true);
    const other = await syncFolder((await homeStore(store, code()))!, { order: [], apps: {}, data: {}, grants: {} }, null);
    expect(other.data).toEqual(snap().data);
    expect(Object.keys(other.apps).sort()).toEqual(["a", "b"]);
  });

  it("an older plain folder is moved to sealed in place, no file lost; readable moves it back", async () => {
    const { store, raw } = make();
    await syncFolder(store, snap(), null); // what an older build wrote: plain files
    const names = (await store.list()).sort();
    expect((await raw()).join("")).toContain(SECRET);
    const s = (await homeStore(store, code()))!;
    expect((await store.list()).sort()).toEqual(names);
    expect((await raw()).join("")).not.toContain(SECRET);
    expect((await syncFolder(s, snap(), snap())).data).toEqual(snap().data); // still reads, and a further round changes nothing it shouldn't
    setReadable(true);
    await homeStore(store, code());
    expect((await raw()).join("")).toContain(SECRET);
    expect((await store.list()).sort()).toEqual(names);
  });

  it("media files and your own files: media sealed, yours untouched", async () => {
    const { store, raw } = make(), s = (await homeStore(store, code()))!, bytes = new TextEncoder().encode(`${SECRET} photo bytes`);
    const n = fileName("habits", sum(bytes), "png");
    await store.writeBytes("holiday.jpg", bytes, "image/jpeg"); // not Utopia's
    expect(await putFiles(s, new Set([n]), async () => ({ bytes, mime: "image/png" }))).toEqual([]);
    expect(await readFile(s, n)).toEqual(bytes);
    expect((await store.readBytes(n))!.length).toBeGreaterThan(bytes.length); // sealed: nonce, tag
    expect(await store.readBytes("holiday.jpg")).toEqual(bytes);
    expect((await raw()).filter((t) => t.includes(SECRET)).length).toBe(1); // only holiday.jpg
  });

  it("readable files: a locked app's media and what a broken-off round left of it are sealed, readable again once the lock is off, and no other file is touched", async () => {
    const { store, raw } = make(), bytes = new TextEncoder().encode(`${SECRET} photo bytes`), own = fileName("habits", sum(bytes), "png"), other = fileName("habits-two", sum(bytes), "png"), cut = "utopia.crdt.json.0a1b2c3d.unfinished", old = "habits.data.json.0a1b2c3d.unfinished";
    setReadable(true);
    const put = async () => { const s = (await homeStore(store, code()))!; await putFiles(s, new Set([own, other]), async () => ({ bytes, mime: "image/png" })); return s; }, open = async () => (await raw()).filter((t) => t.includes(SECRET)).length;
    let s = await put(); for (const n of [cut, old]) await s.write(n, SECRET);
    expect(await open()).toBe(4); // as 2.8.9 left them
    ls.set("utopia:locks", JSON.stringify({ habits: {} }));
    s = await put();
    expect([await open(), await readFile(s, own), await readFile(s, other), await s.read(cut), await s.read(old)]).toEqual([1, bytes, bytes, SECRET, SECRET]);
    await s.write(cut, `${SECRET} again`); await store.remove(own); s = await put();
    expect([await open(), await readFile(s, own)]).toEqual([1, bytes]);
    ls.delete("utopia:locks");
    s = await put();
    expect([await open(), await readFile(s, own)]).toEqual([4, bytes]);
  });

  it("a different sync code can't open sealed files", async () => {
    const { store } = make(), s = (await homeStore(store, code()))!;
    await s.write("utopia.json", "{}");
    await expect(sealedStore(store, storeKey("another-code-here")).read("utopia.json")).rejects.toThrow(/another sync code/);
  });
});

describe("backups", () => {
  it("a sealed backup opens; one an older version sealed (no `k`) says so, and stays where it is as it was (ADR 0199)", async () => {
    const { backupText: text, needsKey, parseBackup, preview, renewSeal } = await import("@utopia/device/backup"), { readBackup } = await import("@utopia/device/backups");
    const { seal, space } = await import("@utopia/runtime/session/sync");
    const { sha256 } = await import("@noble/hashes/sha2.js");
    const f = JSON.parse(text(true));
    expect(f.k).toBe(2);
    expect(parseBackup(JSON.stringify(f)).apps.habits).toBeTruthy();
    const v1 = sha256(new Uint8Array([...space(code()).key, 4])), b = makeBackup();
    const old = JSON.stringify({ utopia: "backup", v: 1, at: b.at, sealed: seal(v1, b) }), name = "utopia-backup-2026-11-01.json", { store } = memory(), s = (await homeStore(store, code()))!;
    expect(() => parseBackup(old)).toThrow("made by an older Utopia");
    expect(needsKey()).toBe(false); // no recovery key is asked for: none would open it
    expect(renewSeal(old)).toBe(old); // moving a storage to the current key takes it along unread
    await s.write(name, old);
    await expect(readBackup(s, name)).rejects.toThrow("made by an older Utopia");
    await backupTo(s, text(true), 1);
    expect(await s.read(name)).toBe(old); // later backups, and the trimming to the last one, leave it
    expect(preview(parseBackup(text())).apps).toBeGreaterThan(0); // one that isn't sealed opens as before
  });

  it("verifies a backup by reading it back and opening it; a store that returns something else fails and keeps the old backups", async () => {
    const { store } = memory(), s = (await homeStore(store, code()))!;
    await backupTo(s, backupText(), 10, new Date(2026, 11, 1));
    const bad: Store = { ...s, read: async (n) => ((await s.read(n)) ?? "").slice(0, -3) };
    await expect(backupTo(bad, backupText(), 1, new Date(2026, 11, 2))).rejects.toThrow(/Couldn't save/);
    expect((await s.list()).filter((n) => n.startsWith("utopia-backup-"))).toHaveLength(2); // the failed one is left, nothing older was trimmed
    expect(await listBackups(s)).toEqual(["utopia-backup-2026-12-01-000000.json"]); // and it doesn't count as a backup
  });

  it("restores one app as it was at a time, undoably", async () => {
    const { store } = memory(), s = (await homeStore(store, code()))!, { restoreApp } = await import("@utopia/device/backup");
    const name = await backupTo(s, backupText(), 10, new Date(2026, 11, 1));
    library.save("habits", { habits: [{ id: "a", name: "changed later" }] });
    restoreApp(await readBackup(s, name), "habits");
    expect(library.data("habits")).toEqual({ habits: [{ id: "a", name: SECRET }] });
    expect(library.history("habits")[0].why).toBe("Before a restore");
    expect(JSON.stringify(library.history("habits")[0].data)).toContain("changed later");
  });

  it("a backup to Storage is sealed and recorded as verified; one exported as a file is not", async () => {
    const { store, raw } = memory();
    folderStore = store;
    setPlan({ to: "folder" });
    await backupNow();
    expect(plan().last?.verified).toBe(true);
    expect((await raw()).join("")).not.toContain(SECRET);
    expect(await listBackups(store)).toHaveLength(1);
  });
});

describe("convert", () => {
  it("puts a file back as it was and stops when one doesn't read back", async () => {
    const { store } = memory();
    await store.write("utopia.json", "{\"a\":1}\n");
    const flaky: Store = { ...store, read: async (n) => ((await store.read(n)) ?? "").replace(/^utopia-sealed-1:.*/, "garbage") };
    await expect(convert(flaky, storeKey(code()), false)).rejects.toThrow(/Couldn't move/);
    expect(await store.read("utopia.json")).toBe("{\"a\":1}\n");
  });
  it("a backup sealed under an earlier code stays as it is, and the rest is made readable", async () => {
    const { store } = memory(), mine = storeKey(code()), old = "utopia-backup-2026-01-01.json";
    await sealedStore(store, storeKey("another-code-here")).write(old, "{}"); const was = await store.read(old);
    await sealedStore(store, mine).write("utopia.json", "{\"a\":1}\n");
    expect(await convert(store, mine, true)).toBe(1);
    expect([await store.read(old), await store.read("utopia.json")]).toEqual([was, "{\"a\":1}\n"]);
  });
  it("Settings names a file no key opens only while it is there and still doesn't open", async () => {
    const { store } = memory(), later = { ...store, name: "later" }, [gone, opens, shut] = ["01", "02", "03"].map((d) => `utopia-backup-2026-01-${d}.json`);
    await sealedStore(store, storeKey(code())).write(opens, "{}"); await sealedStore(store, storeKey("another-code-here")).write(shut, "{}");
    for (const k of ["utopia:reseal:later", "utopia:reseal:later:mode"]) localStorage.setItem(k, JSON.stringify({ k: "kept", bad: [gone, opens, shut] }));
    localStorage.setItem("utopia:storeMode:later", "sealed");
    expect(leftShut()).toEqual([gone, opens, shut]);
    await homeStore(later, code());
    expect(leftShut()).toEqual([shut]);
    expect(JSON.parse(localStorage.getItem("utopia:reseal:later")!).k).toBe("kept");
    await store.remove(shut); await homeStore(later, code());
    expect(leftShut()).toEqual([]);
  });
});
