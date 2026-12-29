// A backup counts once it was read back and compared (ADR 0186): good, missing an app, cut off, wrong key, not checked yet, its ZIP of files; and the check changes nothing here.
import { readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { beforeEach, expect, it, vi } from "vitest";
import { host, ls, mem, secrets } from "./backupWorld";

let meanwhile: (() => void) | undefined, fullAt = -1; // from this byte on, reading the picked file finds the device full
let saver = false, mobile = false, picked: Uint8Array | null = null, sent: Uint8Array | null = null;
vi.doMock("expo-battery", () => ({ isLowPowerModeEnabledAsync: async () => saver }));
vi.doMock("expo-network", () => ({ NetworkStateType: { CELLULAR: "CELLULAR" }, getNetworkStateAsync: async () => ({ type: mobile ? "CELLULAR" : "WIFI" }) }));
const files = new Map<string, Response>(), name = (r: unknown) => decodeURIComponent(String(r).split("/__media/").pop()!);
vi.stubGlobal("caches", { open: async () => ({ match: async (r: unknown) => files.get(name(r))?.clone(), put: async (r: unknown, v: Response) => void files.set(name(r), v), delete: async (r: unknown) => files.delete(name(r)) }) });
vi.stubGlobal("location", { origin: "https://t.test" });
vi.doMock("@utopia/sync/files", async (orig) => ({ ...(await orig<object>()), sendFile: async (_: string, b: string | Blob) => (meanwhile?.(), (sent = typeof b === "string" ? strToU8(b) : new Uint8Array(await b.arrayBuffer())), true) }));
vi.doMock("expo-crypto", () => ({ CryptoDigestAlgorithm: { SHA256: "SHA-256" }, digest: (a: string, b: Uint8Array<ArrayBuffer>) => crypto.subtle.digest(a, b) }));
vi.doMock("../src/shell/bigFile", async (orig) => { const real = await orig<typeof import("../src/shell/bigFile")>(); return { ...real, pickBig: async () => {
  if (!picked) return null;
  const b = real.bigOf(new Blob([picked as Uint8Array<ArrayBuffer>])); let n = 0;
  return { size: b.size, read: async (at: number, len: number) => { if (n++ === fullAt) throw noRoom(); return b.read(at, len); } };
} }; });
const noRoom = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

const { AppState } = await import("react-native"); // as the world above mocks it
const { library } = await import("@utopia/device/device");
const { backupText, makeBackup, needsKey, parseBackup } = await import("@utopia/device/backup");
const { autoBackup, backupNow, listBackups, plan, readSlot, setPlan } = await import("@utopia/device/backups");
const { backupProof, checkFiles, checkPicked, zipSaved } = await import("../src/shell/backupCheck");
const { LEFT, packFiles, saveFiles } = await import("../src/shell/backupFiles");
const { kept } = await import("@utopia/device/mediaStore");
const { fileName, sum } = await import("@utopia/sync/folder");
const { parsePackage } = await import("@utopia/runtime/package");
const { bigOf } = await import("../src/shell/bigFile");

vi.spyOn(library, "syncSoon").mockImplementation(() => undefined as never); // the round after a save would write its own notes while a test runs
const HOUR = 3_600_000, WEEK = 7 * 24 * HOUR, now = Date.now();
const app = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const code = (c: string) => secrets.set("sync", JSON.stringify({ relay: "", code: c }));
/** All that is the person's: apps, data, History, inbox, bin, conflicts. The plan, the names of the backups made and whether the folder is sealed are notes of the backup's own. */
const mine = () => JSON.stringify([[...ls].filter(([k]) => !/^utopia:(autoBackup|backups?(Made|Part|Slot)|storeMode:Mock|reseal:Mock:mode)$/.test(k)).sort(), [...files.keys()]]);
let s = mem();
const only = () => [...s.f.keys()].at(-1)!;
const change = (f: (b: ReturnType<typeof makeBackup>) => void) => { const b = JSON.parse(s.f.get(only())!); f(b); s.f.set(only(), JSON.stringify(b)); };
/** A backup in the folder that waits for its check, after a good one. */
const waiting = async () => { await backupNow(false, true, now); saver = true; await backupNow(false, true, now + 1); saver = false; };

beforeEach(() => {
  meanwhile = undefined; fullAt = -1; ls.clear(); secrets.clear(); files.clear(); saver = mobile = false; picked = sent = null;
  library.ids().forEach(library.remove); ls.clear();
  library.install(app("habits")); library.install(app("bird-sightings"));
  library.save("habits", { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] });
  s = mem(); host.folder = s; ls.set("utopia:folderName", "Drive"); ls.set("utopia:storePlain", "1");
  setPlan({ to: "folder", every: "week" });
});

it("good: by hand and automatic, in a folder and on this device; nothing here changes", async () => {
  const before = mine();
  await backupNow(true, false, now);
  expect(backupProof()).toMatchObject({ state: "good", said: "", to: "Drive", file: only(), good: { file: only() } });
  setPlan({ to: "file", last: undefined });
  expect(await autoBackup(now + WEEK)).toBe(true);
  expect(backupProof()).toMatchObject({ state: "good", to: "this device" });
  expect(mine()).toBe(before);
});

it("battery saver or mobile data: written, not read back, nothing trimmed; checked once that ends", async () => {
  setPlan({ keep: 1 });
  await backupNow(false, true, now);
  const first = only(), before = mine();
  await new Promise((ok) => setTimeout(ok, 1100)); // names go by the second
  mobile = true;
  const read = vi.spyOn(s, "read");
  await backupNow(false, true, now + 1);
  expect(read).not.toHaveBeenCalled();
  expect(backupProof()).toMatchObject({ state: "later", said: expect.stringMatching(/^Not checked yet: that waits/), good: { file: first } });
  expect(await listBackups(s)).toHaveLength(2);
  await autoBackup(now + 2);
  expect([backupProof().state, read.mock.calls.length]).toEqual(["later", 0]);
  mobile = false;
  await autoBackup(now + 3);
  expect(backupProof()).toMatchObject({ state: "good", good: { file: only() } });
  expect([await listBackups(s), s.trash, plan().want]).toEqual([[only()], [first], undefined]);
  expect(mine()).toBe(before);
});

it("a missing app or missing rows: said by name, the last good one stays, the file isn't offered, the next is due", async () => {
  for (const [f, said] of [
    [(b) => { delete b.apps["bird-sightings"]; }, /Missing or changed: Bird/],
    [(b) => { (b.data.habits!.habits as unknown[]).pop(); }, /Missing or changed: Habits \(habits 1\/2\)/],
    [(b) => { (b.data.habits as { habits: { name: string }[] }).habits[0]!.name = "Rum"; }, /Missing or changed: Habits$/],
  ] as [Parameters<typeof change>[0], RegExp][]) {
    ls.delete("utopia:autoBackup"); setPlan({ to: "folder", every: "week" });
    await waiting(); const good = plan().good; change(f);
    expect(await autoBackup(now + 2 * HOUR)).toBe(false);
    expect(backupProof()).toMatchObject({ state: "failed", said: expect.stringMatching(said), good });
    expect(await listBackups(s)).not.toContain(backupProof().file);
    expect(await autoBackup(now + WEEK + 4 * HOUR)).toBe(true);
    expect(backupProof().state).toBe("good");
  }
});

it("a cut-off file, and one that is gone, are not good", async () => {
  await waiting(); s.f.set(only(), s.f.get(only())!.slice(0, 200));
  const before = library.data("habits");
  await autoBackup(now + 2);
  expect(backupProof()).toMatchObject({ state: "failed", said: "This backup file is damaged or cut short" });
  expect(library.data("habits")).toEqual(before);
  setPlan({ bad: undefined }); await waiting(); s.f.delete(only());
  await autoBackup(now + 2 * HOUR);
  expect(backupProof().state).toBe("failed");
});

it("sealed: good with the key; with another one it can't be checked, isn't called good, isn't removed, and no key is asked for", async () => {
  code("abcd-efgh-ijkl"); setPlan({ seal: true });
  await waiting(); const was = only(), good = plan().good;
  code("mnop-qrst-uvwx");
  await autoBackup(now + 2);
  expect(backupProof()).toMatchObject({ state: "shut", said: "No key on this device opens this backup, so it can't be checked.", good });
  expect([needsKey(), (await listBackups(s)).includes(was)]).toEqual([false, true]);
});

it("out of reach: it stays unchecked and is not called failed", async () => {
  await waiting(); const read = s.read; s.read = async () => { throw new Error("offline"); };
  await autoBackup(now + 2);
  expect([backupProof().state, plan().fail]).toEqual(["later", undefined]);
  s.read = read; await autoBackup(now + 3 * HOUR);
  expect(backupProof().state).toBe("good");
});

it("a file that went out waits until it is picked: whole, then cut off; an older one only opens", async () => {
  setPlan({ to: "file" }); const before = mine();
  await backupNow(true, false, now);
  expect(backupProof()).toMatchObject({ state: "later", said: expect.stringContaining("Check a backup file"), good: undefined });
  const file = sent!; picked = file.slice(0, file.length - 20);
  await expect(checkPicked()).rejects.toThrow("damaged or cut short");
  expect(backupProof().state).toBe("failed");
  picked = file; expect(await checkPicked()).toMatch(/^Checked/); // the cut copy came first, the whole one after it
  expect([backupProof().state, plan().last, plan().want]).toEqual(["good", expect.objectContaining({ verified: true }), undefined]);
  await new Promise((ok) => setTimeout(ok, 2)); await backupNow(true, false, now); picked = sent;
  expect(await checkPicked()).toMatch(/^Checked/);
  expect(backupProof().state).toBe("good");
  const known = ls.get("utopia:autoBackup");
  picked = strToU8(JSON.stringify({ utopia: "backup", v: 1, at: 7, order: ["habits"], apps: { habits: JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")) }, data: { habits: { habits: [{ id: "z", name: "Old" }] } } })); // from before folders and locks
  expect(await checkPicked()).toBe("It opens. What is in it wasn't compared: 1 apps (0 new here) · 1 list items");
  picked = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(picked)), data: { habits: { $sealed: "eA==", $k: "k" } } }));
  expect(await checkPicked()).toContain("1 apps (0 new here) · 0 list items · 1 locked app: Habits"); // named: nobody can count what is in it
  picked = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(picked)), data: {} }));
  expect([ls.get("utopia:autoBackup"), mine()]).toEqual([known, before]);
  expect(Object.keys(parseBackup(strFromU8(picked)).apps)).toEqual(["habits"]);
});

const photo = async (text: string) => { const b = strToU8(text) as Uint8Array<ArrayBuffer>, n = fileName("habits", sum(b), "jpg"); await kept.put(n, b, "image/jpeg"); return n; };
it("with photos: no ZIP, one not checked, a damaged and a lacking photo are not good; a whole one is", async () => {
  const a = await photo("one"), b = await photo("two");
  library.save("habits", { habits: [a, b].map((n, i) => ({ id: `r${i}`, name: "x", photo: `media:${n}` })) });
  await backupNow(true, false, now);
  expect(backupProof()).toMatchObject({ state: "part", said: "Not in this backup: 2 pictures.", good: undefined });
  await saveFiles(false); zipSaved(); // as Backup's button does
  expect(backupProof().state).toBe("later");
  const zip = sent!, inside = unzipSync(zip), before = mine();
  picked = zipSync({ ...inside, [a]: strToU8("onE") }, { level: 0 }); expect(await checkPicked()).toBe("1 file was changed or can't be opened here");
  expect(backupProof()).toMatchObject({ state: "failed", good: undefined });
  picked = zipSync({ [a]: inside[a]! }, { level: 0 }); expect(await checkPicked()).toBe("Not in this backup: 1 picture.");
  expect(backupProof().state).toBe("failed");
  picked = zip.slice(0, zip.length - 30); await expect(checkPicked()).rejects.toThrow("damaged or cut short"); expect(backupProof().said).toMatch(/cut short/);
  picked = zip; expect(await checkPicked()).toBe("Checked: all 2 files are whole");
  expect(backupProof()).toMatchObject({ state: "good", good: { file: only() } });
  expect(mine()).toBe(before);
});

it("a file too large for the ZIP, or not on this device, is left out and not a failure; one it doesn't name is missing", async () => {
  const small = await photo("x"), large = await photo("y".repeat(500)), gone = "f-habits-0123456789abcdef.jpg", other = await photo("other");
  library.save("habits", { habits: [small, large, gone].map((n, i) => ({ id: `r${i}`, name: "x", photo: `media:${n}` })) });
  const zip = bigOf((await packFiles(makeBackup(), false, 100)).zip!);
  expect(await checkFiles(zip, [small, large, gone, other])).toEqual({ names: [small, gone, large], bad: [], lacks: [other], left: { [large]: "large", [gone]: "gone" } });
  const lone = zipSync({ [LEFT]: strToU8("{}") }); await expect(checkFiles(bigOf(new Blob([lone as Uint8Array<ArrayBuffer>])), [])).rejects.toThrow("That isn't a Utopia backup");
});

it("what is typed while the share sheet is open is not missed in the file", async () => {
  setPlan({ to: "file" }); meanwhile = () => library.save("habits", { habits: [{ id: "c", name: "Typed since" }] });
  await backupNow(true, false, now); picked = sent;
  expect(await checkPicked()).toMatch(/^Checked/); expect(backupProof().state).toBe("good");
});

it("a full device is no bad backup and no good one: what is known stays, and it says there is no room", async () => {
  await backupNow(true, false, now);
  const first = backupProof(), room = /^Storage is full/;
  for (const how of ["write", "read"] as const) {
    const full = vi.spyOn(s, how).mockRejectedValueOnce(noRoom());
    await expect(backupNow(true, false, now + HOUR)).rejects.toThrow(room);
    full.mockRestore();
    expect(backupProof()).toEqual(first);
  }
  setPlan({ to: "file" }); const set = localStorage.setItem.bind(localStorage), slot = vi.spyOn(localStorage, "setItem").mockImplementation((k, v) => { if (k === "utopia:backupSlot") throw noRoom(); set(k, v); });
  expect(await autoBackup(now + WEEK)).toBe(false);
  slot.mockRestore();
  expect([backupProof(), plan().fail?.msg]).toEqual([first, expect.stringMatching(room)]);
});

it("a full device while a picked backup or ZIP is checked: not checked, and nothing is noted of it", async () => {
  const photo = strToU8("a photo"), n = fileName("habits", await sum(photo), "image/jpeg");
  await kept.put(n, photo, ""); library.save("habits", { habits: [{ id: "a", name: "Run", photo: `media:${n}` }] });
  await backupNow(true, false, now); await saveFiles(false); picked = sent;
  const before = JSON.stringify(plan());
  for (fullAt = 0; fullAt < 5; fullAt++) { await expect(checkPicked(), `read ${fullAt}`).rejects.toThrow(/^Storage is full/); expect(JSON.stringify(plan())).toBe(before); }
  fullAt = -1; expect(await checkPicked()).toMatch(/^Checked/); expect(backupProof().state).toBe("good");
  setPlan({ to: "file" }); await backupNow(true, false, now + 1); picked = sent; fullAt = 1;
  await expect(checkPicked()).rejects.toThrow(/^Storage is full/); expect(backupProof().state).toBe("later");
});

it("a sealed photo is opened to be checked; without a sync code it isn't, and none is made", async () => {
  code("abcd-efgh-ijkl"); const a = await photo("one"); library.save("habits", { habits: [{ id: "r", name: "x", photo: `media:${a}` }] });
  const zip = bigOf((await packFiles(makeBackup(), true)).zip!);
  expect(await checkFiles(zip, [a])).toMatchObject({ bad: [], lacks: [] });
  secrets.clear(); expect(await checkFiles(zip, [a])).toMatchObject({ bad: [a] }); expect(secrets.has("sync")).toBe(false);
});

const day = () => new Promise((ok) => setTimeout(ok, 1100)); // names go by the second
it.each(["data", "pkg"])("an app whose %s can't be read here: failed by name, the good one stays, nothing is removed", async (part) => {
  setPlan({ keep: 1 }); await backupNow(false, true, now); const good = plan().good, whole = s.f.get(good!.file!);
  ls.set(`utopia:${part}:habits`, "{cut");
  for (const i of [1, 2]) {
    await day(); await expect(backupNow(false, true, now + i)).rejects.toThrow(/Missing or changed: .*[Hh]abits/);
    expect(backupProof()).toMatchObject({ state: "failed", said: expect.stringMatching(/abits/), good });
  }
  expect([s.trash, s.f.get(good!.file!) === whole]).toEqual([[], true]);
  expect(await autoBackup(now + 3 * HOUR)).toBe(false); expect(s.f.size).toBe(3); // not one more file every hour
});

it("an app that fell off the list, and entries without their app, are missed", async () => {
  ls.set("utopia:apps", JSON.stringify(["habits"]));
  await expect(backupNow(false, true, now)).rejects.toThrow(/Bird/);
  ls.set("utopia:apps", JSON.stringify(["bird-sightings", "habits"])); ls.set("utopia:data:gone-app", '{"rows":[{"id":"1"}]}');
  await day(); await expect(backupNow(false, true, now)).rejects.toThrow(/gone-app/);
});

it("a changed app file, order or home folder is seen", async () => {
  ls.set("utopia:folders", JSON.stringify([{ id: "f1", name: "Daily", apps: ["habits"] }]));
  for (const [f, said] of [[(b) => { (b.apps.habits as { name: string }).name = "Other"; }, /Habits/], [(b) => { b.order.reverse(); }, /Order of the apps/], [(b) => { b.folders[0]!.name = "Else"; }, /Home folders/]] as [Parameters<typeof change>[0], RegExp][]) {
    ls.delete("utopia:autoBackup"); setPlan({ to: "folder", every: "week" });
    await waiting(); expect(plan().good).toBeTruthy(); change(f); await autoBackup(now + 2 * HOUR);
    expect(backupProof()).toMatchObject({ state: "failed", said: expect.stringMatching(said) });
  }
});

it("a locked app the backup can't give back, or left out half locked, is named and never good", async () => {
  await backupNow(false, true, now); const good = plan().good, plainText = ls.get("utopia:data:habits")!;
  ls.set("utopia:syncBase", JSON.stringify({ locks: { habits: { s: "1" } } })); // the lock went out with a round, and its key isn't here
  ls.set("utopia:locks", JSON.stringify({ habits: { s: "1" } }));
  await day(); await backupNow(false, true, now + 1);
  expect(parseBackup(s.f.get(only())!).data.habits).toBeUndefined();
  expect(backupProof()).toMatchObject({ state: "part", said: "Not in this backup: Habits. Habits is locked: unlock it first", good });
  ls.delete("utopia:locks"); expect(backupProof().state).toBe("part"); // unlocked since: that backup is still without it
  ls.set("utopia:locks", JSON.stringify({ habits: { s: "1" } })); ls.set("utopia:data:habits", JSON.stringify({ $sealed: "eA==", $k: "k" }));
  await day(); await backupNow(false, true, now + 2);
  expect(backupProof()).toMatchObject({ state: "part", said: expect.stringMatching(/can't open these locked apps: Habits/), good });
  ls.delete("utopia:locks"); ls.set("utopia:data:habits", plainText);
  await day(); await backupNow(false, true, now + 3); expect(backupProof().state).toBe("good");
});

it("a copy of the folder's backup settles nothing about the one in the folder", async () => {
  await waiting(); picked = strToU8(s.f.get(only())!); s.f.delete(only());
  expect(await checkPicked()).toMatch(/^It opens\. What is in it wasn't compared/);
  expect(backupProof().state).toBe("later");
  await autoBackup(now + 2 * HOUR); expect(backupProof().state).toBe("failed");
});

it("one that waits is still checked after a later one failed, and is then the good one", async () => {
  await waiting(); const was = plan().want!.file, write = s.write; await day();
  s.write = async () => { throw new Error("full"); };
  await expect(backupNow(false, true, now + HOUR)).rejects.toThrow("full"); s.write = write;
  expect([backupProof().state, plan().want?.file]).toEqual(["failed", was]);
  setPlan({ every: "off" }); await autoBackup(now + 2 * HOUR);
  expect(backupProof()).toMatchObject({ state: "failed", good: { file: was } });
});

it("another ZIP is refused, a worse one doesn't replace one that passed, and one saved anew waits only for what is new", async () => {
  const a = await photo("one"), row = (n: string, i: number) => ({ id: `r${i}`, name: "x", photo: `media:${n}` });
  library.save("habits", { habits: [row(a, 0)] }); await backupNow(false, true, now);
  await saveFiles(false); zipSaved(); expect(backupProof().state).toBe("later"); picked = sent; await checkPicked();
  const good = backupProof(); expect(good.state).toBe("good");
  for (const bad of [zipSync({ "holiday.txt": strToU8("x") }), zipSync({ "holiday.txt": strToU8("x") }).slice(0, 40)]) { picked = bad; await expect(checkPicked()).rejects.toThrow("That isn't a Utopia backup"); }
  picked = zipSync({ [a]: strToU8("onE") }, { level: 0 }); expect(await checkPicked()).toMatch(/changed/);
  picked = sent!.slice(0, sent!.length - 30); await expect(checkPicked()).rejects.toThrow("cut short");
  expect(backupProof()).toEqual(good); zipSaved(); expect(backupProof()).toEqual(good);
  const b = await photo("two"); library.save("habits", { habits: [row(a, 0), row(b, 1)] }); await day(); await backupNow(false, true, now + 1);
  expect(backupProof().state).toBe("later"); await saveFiles(false); picked = sent; await checkPicked(); expect(backupProof().state).toBe("good");
});

it("a photo damaged on this device is left out and said, not a failure", async () => {
  const a = await photo("one"), b = await photo("two");
  library.save("habits", { habits: [a, b].map((n, i) => ({ id: `r${i}`, name: "x", photo: `media:${n}` })) });
  await kept.put(b, strToU8("twO") as Uint8Array<ArrayBuffer>, "image/jpeg");
  await backupNow(false, true, now); await saveFiles(false); picked = sent;
  expect(await checkPicked()).toMatch(/^Checked: all 1 files are whole.*Damaged on this device: 1 picture$/);
  expect(backupProof()).toMatchObject({ state: "good", said: expect.stringContaining("Damaged on this device: 1 picture") });
});

it("this device's one copy: one that lacks a half-locked app never takes the place of a whole one", async () => {
  setPlan({ to: "file" }); await autoBackup(now); const whole = readSlot(), good = plan().good; expect(good).toBeTruthy();
  ls.set("utopia:syncBase", JSON.stringify({ locks: { habits: { s: "1" } } })); ls.set("utopia:locks", JSON.stringify({ habits: { s: "1" } }));
  expect(await autoBackup(now + WEEK)).toBe(false);
  expect([readSlot() === whole, backupProof()]).toEqual([true, expect.objectContaining({ state: "failed", said: "Habits is locked: unlock it first", good })]);
  ls.delete("utopia:locks"); expect(await autoBackup(now + WEEK + 2 * HOUR)).toBe(true); expect([readSlot() === whole, backupProof().state]).toEqual([false, "good"]);
});

it("this device's one copy, sealed under a sync code that isn't here now: one without a half-locked app doesn't take its place", async () => {
  code("abcd-efgh-ijkl"); setPlan({ to: "file", seal: true }); await autoBackup(now); const sealed = readSlot(); expect(sealed).toContain('"sealed"');
  code("mnop-qrst-uvwx"); ls.set("utopia:syncBase", JSON.stringify({ locks: { habits: { s: "1" } } })); ls.set("utopia:locks", JSON.stringify({ habits: { s: "1" } }));
  expect(await autoBackup(now + WEEK)).toBe(false);
  expect([readSlot() === sealed, backupProof().said]).toEqual([true, "Habits is locked: unlock it first"]);
});

it("this device's one copy: with a photo in no ZIP it is replaced, and the one that is gone isn't called the last good one", async () => {
  setPlan({ to: "file" }); await autoBackup(now); const was = readSlot(); expect(plan().good).toBeTruthy();
  library.save("habits", { habits: [{ id: "r", name: "x", photo: `media:${await photo("one")}` }] });
  expect(await autoBackup(now + WEEK)).toBe(true);
  expect([readSlot() === was, backupProof().state, backupProof().good]).toEqual([false, "part", undefined]);
});

it("after an update: the last whole backup of 2.8.9 is known by its file, and stays when a later one is only part", async () => {
  setPlan({ keep: 1 }); await backupNow(false, true, now); const first = only();
  ls.set("utopia:autoBackup", JSON.stringify({ to: "folder", every: "week", keep: 1, last: { at: now, to: "Drive", verified: true } })); // as 2.8.9 left it
  library.save("habits", { habits: [{ id: "r", name: "x", photo: `media:${await photo("one")}` }] });
  await day(); await backupNow(false, true, now + 1);
  expect([backupProof().state, plan().good?.file, s.f.has(first), s.trash]).toEqual(["part", first, true, []]);
});

it("a listed app whose file is gone and that has no entries is missed; one in Recently removed whose keys stayed is not", async () => {
  library.remove("bird-sightings"); ls.set("utopia:data:bird-sightings", '{"sightings":[{"id":"1"}]}'); // the process ended before its keys went
  await backupNow(false, true, now); expect(backupProof().state).toBe("good");
  ls.set("utopia:apps", JSON.stringify(["habits", "bird-sightings"])); ls.delete("utopia:data:bird-sightings");
  await day(); await expect(backupNow(false, true, now + 1)).rejects.toThrow(/bird-sightings/);
  ls.set("utopia:apps", JSON.stringify(["habits"])); ls.set("utopia:trash", "[]"); ls.set("utopia:pkg:lost-app", "{cut");
  await day(); await expect(backupNow(false, true, now + 2)).rejects.toThrow(/lost-app/);
});

it("an earlier key of a locked app that is not in the file is missed", async () => {
  code("abcd-efgh-ijkl"); const lock = { s: "00", w: "00" };
  ls.set("utopia:locks", JSON.stringify({ habits: lock, "habits#aa": lock })); ls.set("utopia:data:habits", JSON.stringify({ $sealed: "eA==", $k: "aa" }));
  await waiting(); expect(Object.keys(parseBackup(s.f.get(only())!).locks!)).toContain("habits#aa");
  change((b) => { delete b.locks!["habits#aa"]; }); await autoBackup(now + 2 * HOUR);
  expect(backupProof()).toMatchObject({ state: "failed", said: expect.stringMatching(/Missing or changed: Habits/) });
});

it("an app today's check refuses is set aside with its lock's earlier keys", async () => {
  const { setAside } = await import("@utopia/device/backup"), b = JSON.parse(backupText()), lock = { s: "00", w: "00" };
  b.apps.habits = JSON.parse(JSON.stringify(app("habits"))); b.apps.habits.messages[0].createSurface.components.push({ id: "zz", component: "NoSuchThing" });
  b.locks = { habits: lock, "habits#aa": lock, "bird-sightings#bb": lock };
  const got = parseBackup(JSON.stringify(b)); expect(got.left?.map((l) => l.id)).toEqual(["habits"]);
  setAside(got); expect(JSON.parse(ls.get("utopia:bad:backup:habits")!)).toMatchObject({ lock, ring: { "habits#aa": lock } });
});

it("by hand while an automatic one runs: one after the other, never both at once", async () => {
  let at = 0, most = 0; const write = s.write;
  s.write = async (n, t) => { most = Math.max(most, ++at); await new Promise((ok) => setTimeout(ok, 30)); await write(n, t); at--; };
  const auto = autoBackup(now), hand = backupNow(true, false, now + 1), twice = await autoBackup(now + 2);
  expect([await auto, await hand, twice, most]).toEqual([true, undefined, false, 1]); expect(backupProof().state).toBe("good");
});

it("Utopia was closed while it checked: not checked again every minute, but with the next one", async () => {
  await backupNow(false, true, now); const good = plan().good; await day();
  const read = s.read, stop = Promise.withResolvers<never>(); let tries = 0;
  s.read = () => (tries++, stop.promise); const dead = backupNow(false, true, now + WEEK).catch(() => undefined); await vi.waitFor(() => expect(tries).toBe(1));
  const left = ls.get("utopia:autoBackup")!; vi.resetModules(); // the process is gone; a new one starts with what was stored
  host.folder = s; s.read = read; ls.set("utopia:autoBackup", left);
  const again = await import("@utopia/device/backups"), proof = await import("../src/shell/backupCheck");
  (await import("@utopia/device/device")).library.syncSoon = (() => undefined) as never;
  expect(await again.autoBackup(now + WEEK + HOUR * 2)).toBe(false);
  expect(proof.backupProof()).toMatchObject({ state: "failed", said: expect.stringContaining("closed while it checked"), good });
  expect(await again.autoBackup(now + 2 * WEEK + HOUR)).toBe(true); expect(proof.backupProof().state).toBe("good");
  stop.reject(new Error("closed")); await dead; // so that the next test has its turn
});

it("in the background, where Android stops timers: the file is written first, and the check needs none", async () => {
  const wait = globalThis.setTimeout, held: (() => void)[] = []; let stopped = true;
  vi.stubGlobal("setTimeout", ((f: () => void, ms?: number) => (stopped ? held.push(f) : wait(f, ms))) as never);
  const run = backupNow(false, true, now);
  try { await vi.waitFor(() => expect(s.f.size).toBe(1)); } finally { stopped = false; held.splice(0).forEach((f) => f()); vi.stubGlobal("setTimeout", wait); }
  await run; expect(backupProof().state).toBe("good");
  setPlan({ to: "file" }); const app = AppState as { currentState?: string }; app.currentState = "background"; stopped = true;
  vi.stubGlobal("setTimeout", ((f: () => void) => held.push(f)) as never);
  const slot = autoBackup(now + WEEK);
  try { await vi.waitFor(() => expect(readSlot()).toBeTruthy()); } finally { delete app.currentState; vi.stubGlobal("setTimeout", wait); held.forEach((f) => f()); }
  expect(await slot).toBe(true);
});

it("a plan from before: a verified backup counts as good", () => {
  ls.set("utopia:autoBackup", JSON.stringify({ to: "folder", last: { at: 5, to: "Drive", verified: true } }));
  expect(backupProof()).toMatchObject({ state: "good", at: 5, good: { at: 5, to: "Drive" } });
  expect([readSlot(), typeof backupText()]).toEqual([null, "string"]);
});
