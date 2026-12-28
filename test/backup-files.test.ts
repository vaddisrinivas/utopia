// The photos and recordings a backup only names, in a ZIP beside it (ADR 0180): there and back, a locked app's never readable, what is left out said.
import { readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { beforeEach, expect, it, vi } from "vitest";
import { ls, secrets } from "./backupWorld";

vi.doMock("@utopia/sync/desktop", async (orig) => ({ ...(await orig<object>()), desktop: async () => ({ has: (op: string) => op === "unlock", call: async () => true }) })); // the Mac app checks it is you

const files = new Map<string, Response>(), name = (r: unknown) => decodeURIComponent(String(r).split("/__media/").pop()!);
vi.stubGlobal("caches", { open: async () => ({ match: async (r: unknown) => files.get(name(r))?.clone(), put: async (r: unknown, v: Response) => void files.set(name(r), v), delete: async (r: unknown) => files.delete(name(r)) }) });
vi.stubGlobal("location", { origin: "https://t.test" });
let picked: Uint8Array | null = null; const sent: { name: string; bytes: Uint8Array }[] = [];
vi.doMock("expo-crypto", () => ({ CryptoDigestAlgorithm: { SHA256: "SHA-256" }, digest: (a: string, b: Uint8Array<ArrayBuffer>) => crypto.subtle.digest(a, b) }));
vi.doMock("@utopia/sync/files", async (orig) => ({ ...(await orig<object>()), pickBytes: async () => picked, sendFile: async (n: string, b: Blob) => (sent.push({ name: n, bytes: await all(b) }), true) }));
vi.doMock("../src/shell/bigFile", async (orig) => { const real = await orig<typeof import("../src/shell/bigFile")>(); return { ...real, pickBig: async () => picked && real.bigOf(new Blob([picked as Uint8Array<ArrayBuffer>])) }; });
const all = async (b: Blob | Uint8Array | null) => (b instanceof Blob ? new Uint8Array(await b.arrayBuffer()) : b!);
const { library } = await import("@utopia/device/device");
const { backupText, restoreBackup } = await import("@utopia/device/backup");
const { kept, sweep } = await import("@utopia/device/mediaStore");
const { fileName, sum } = await import("@utopia/sync/folder");
const { LEFT, packFiles, pickEither, saveFiles } = await import("../src/shell/backupFiles");
const { parsePackage } = await import("@utopia/runtime/package");
const { subscribe } = await import("@utopia/util/toast");

const app = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const bytes = (s: string) => strToU8(s) as Uint8Array<ArrayBuffer>, held = async (n: string) => { const f = await kept.get(n); return f && new TextDecoder().decode(f.bytes); };
/** A file an app keeps, as `keep` names it. */
const add = async (id: string, text: string, ext = "jpg") => { const n = fileName(id, sum(bytes(text)), ext); await kept.put(n, bytes(text), "image/jpeg"); return n; };
const names = (id: string, list: string, ...ns: string[]) => library.save(id, { [list]: ns.map((n, i) => ({ id: `r${i}`, name: `n${i}`, photo: `media:${n}` })) });
const inZip = (z: Uint8Array) => Object.keys(unzipSync(z)).filter((n) => n !== LEFT);
beforeEach(() => { ls.clear(); secrets.clear(); files.clear(); sent.length = 0; picked = null; library.install(app("habits")); library.install(app("bird-sightings")); });

it("wipe, restore the backup, take its files: the photo opens again, whichever comes first", async () => {
  const a = await add("habits", "a photo"), b = await add("habits", "a talk", "m4a"); names("habits", "habits", a, b);
  const text = backupText(); expect(await saveFiles(false)).toBe("2 files saved");
  expect(sent[0].name).toMatch(/^utopia-backup-files-\d{4}-\d\d-\d\d\.zip$/);
  expect(Object.keys(unzipSync(sent[0].bytes)).sort()).toEqual([a, b].sort()); // any unzip tool opens it
  for (const filesFirst of [true, false]) {
    ls.clear(); files.clear();
    const back = async () => { picked = sent[0].bytes; expect(await pickEither()).toEqual({ said: "2 files brought back" }); };
    if (filesFirst) await back();
    picked = bytes(text); const got = await pickEither(); restoreBackup((got as { file: Parameters<typeof restoreBackup>[0] }).file, "replace");
    if (!filesFirst) await back();
    expect([await held(a), await held(b)]).toEqual(["a photo", "a talk"]);
  }
});

it("a locked app's file is never written readable, also when another app names it; its sync code opens it again", async () => {
  secrets.set("sync", JSON.stringify({ relay: "", code: "abcd-efgh-ijkl" }));
  const both = await add("habits", "secret and shared"), own = await add("habits", "secret"), open = await add("bird-sightings", "a bird");
  names("habits", "habits", both, own); names("bird-sightings", "sightings", both, open); await library.setLock("habits", true);
  const got = await packFiles(), out = got.out, zip = await all(got.zip), inside = unzipSync(zip);
  expect([Object.keys(inside).sort(), out]).toEqual([[`${both}.sealed`, `${own}.sealed`, open].sort(), []]);
  expect(Buffer.from(zip).includes("secret")).toBe(false);
  files.clear(); picked = zip; expect(await pickEither()).toEqual({ said: "3 files brought back" });
  expect(await held(own)).toBe("secret");
  files.clear(); secrets.set("sync", JSON.stringify({ relay: "", code: "mnop-qrst-uvwx" }));
  expect((await pickEither() as { said: string }).said).toMatch(/^1 file brought back. 2 files were changed or can't be opened here$/);
  expect(await held(own)).toBeNull();
});

it("over the limit the largest stays out, and what isn't here too: said by kind and app", async () => {
  const small = await add("habits", "x"), large = await add("habits", "y".repeat(500), "m4a"), gone = "f-habits-0123456789abcdef.glb"; names("habits", "habits", small, large, gone);
  const { zip, out } = await packFiles(undefined, false, 100); expect(JSON.parse(strFromU8(unzipSync(await all(zip))[LEFT]))).toEqual({ [large]: "large", [gone]: "gone" });
  expect([inZip(await all(zip)), out.sort()]).toEqual([[small], [gone, large].sort()]);
  expect(await saveFiles(false)).toBe("2 files saved. Not in the file: 1 3D model (Habits). Too large (at most 200 MB together), not on this device, or in an app whose lock a backup can't open.");
});

it("a changed file is not taken, one that is here is not touched, and a ZIP of something else is refused", async () => {
  const n = await add("habits", "mine"), m = fileName("habits", sum(bytes("other")), "jpg");
  picked = zipSync({ [n]: bytes("mine"), [m]: bytes("not what its name says"), "../evil.js": bytes("x") });
  const was = files.get(n);
  expect((await pickEither() as { said: string }).said).toBe("1 file brought back. 1 file was changed or can't be opened here");
  expect([files.get(n) === was, files.size]).toEqual([true, 1]);
  picked = zipSync({ "readme.txt": bytes("x") }); await expect(pickEither()).rejects.toThrow("That isn't a Utopia backup");
  picked = sent[0]?.bytes ?? bytes("PK damaged"); await expect(pickEither()).rejects.toThrow("damaged or cut short");
});

it("with a locked app no backup can give back, its files stay out, are named, and no sync code is made for them", async () => {
  const own = await add("habits", "secret"), open = await add("bird-sightings", "a bird"); names("habits", "habits", own); names("bird-sightings", "sightings", open);
  const { apps, data } = JSON.parse(backupText()), { zip, out } = await packFiles({ apps, data, locks: { habits: {} as never } });
  expect([inZip(await all(zip)), out, secrets.get("sync")]).toEqual([[open], [own], undefined]);
  picked = zipSync({ [`${own}.sealed`]: bytes("sealed elsewhere") }); expect((await pickEither() as { said: string }).said).toMatch(/1 file was changed or can't be opened here$/); expect(secrets.get("sync")).toBeUndefined();
});

it("a file of an app whose lock was cut off stays out and is named, also when an open app names it too", async () => {
  const both = await add("habits", "secret and shared"), open = await add("bird-sightings", "a bird"); names("habits", "habits", both); names("bird-sightings", "sightings", both, open);
  const { apps, data } = JSON.parse(backupText()); delete data.habits;
  const { zip, out } = await packFiles({ apps, data, locks: {}, unsealed: ["habits"] }); expect(JSON.parse(strFromU8(unzipSync(await all(zip))[LEFT]))).toEqual({ [both]: "locked" });
  expect([inZip(await all(zip)), out]).toEqual([[open], [both]]);
});

it("files taken before their app stay while it may still come, though this device had let go of them", async () => {
  const n = await add("habits", "a photo"), DAY = 864e5, t = Date.now(); picked = zipSync({ [n]: bytes("a photo") }); files.clear();
  library.daySeen(t); await sweep([n]); await pickEither(); await sweep([n]);
  for (let d = 1; d < 20; d++) { library.daySeen(t + d * DAY); await sweep([n]); } expect(await held(n)).toBe("a photo");
  for (let d = 20; d < 40; d++) { library.daySeen(t + d * DAY); await sweep([n]); } expect(await held(n)).toBeNull(); // its app never came
});

it("a full device says there is no room, not that the file is damaged", async () => {
  const n = fileName("habits", sum(bytes("a photo")), "jpg"); picked = zipSync({ [n]: bytes("a photo") });
  const put = vi.spyOn(kept, "put").mockRejectedValueOnce(Object.assign(new Error("full"), { name: "QuotaExceededError" }));
  await expect(pickEither()).rejects.toThrow("Storage is full: free some space and try again"); put.mockRestore();
  expect(await pickEither()).toEqual({ said: "1 file brought back" });
});

it("in a ZIP packed again with compression, one damaged file doesn't stop the others", async () => {
  const text = (s: string) => `${s} `.repeat(300), of = (s: string) => fileName("habits", sum(bytes(text(s))), "jpg"), [a, b, c] = ["one", "two", "three"].map(of);
  const zip = zipSync({ [a]: bytes(text("one")), [b]: bytes(text("two")), [c]: bytes(text("three")) }, { level: 9 }), at = Buffer.from(zip).indexOf(b) + b.length;
  zip.fill(0xff, at, at + 8); picked = zip; // its packed bytes, just after its name
  expect((await pickEither() as { said: string }).said).toBe("2 files brought back. 1 file was changed or can't be opened here");
  expect([await held(a), await held(b), await held(c)]).toEqual([text("one"), null, text("three")]);
});

it("says that it is working, and lets the screen draw it, before the first file is read and sealed", async () => {
  names("habits", "habits", await add("habits", "a photo")); const seen: string[] = [], off = subscribe((s) => { if (s) seen.push(s.msg); });
  let drawn = false; const get = vi.spyOn(kept, "get").mockImplementationOnce(async () => (seen.push(drawn ? "read" : "read too early"), null));
  const done = saveFiles(true).catch(() => ""); setTimeout(() => (drawn = true), 0); await done; off(); get.mockRestore();
  expect(seen.slice(0, 2)).toEqual(["One moment…", "read"]);
});
