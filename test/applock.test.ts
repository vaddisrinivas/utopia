// Per-app lock (T6): a locked app's data is sealed wherever it goes, opens only after the device's own check, travels to your other
// devices with its key wrapped by the sync key, merges field by field there, and other apps, flows and search read nothing from it.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

const m = vi.hoisted(() => ({ mac: false, os: { OS: "web" }, pass: true, level: 2, during: () => undefined as void, app: [] as ((s: string) => void)[] }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: m.os, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: (_: string, f: (s: string) => void) => (m.app.push(f), { remove() {} }) } })) }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => m.level, authenticateAsync: async () => (m.during(), { success: m.pass }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));

vi.mock("@utopia/sync/desktop", async (orig) => ({ ...(await orig<typeof import("@utopia/sync/desktop")>()), desktop: async () => (m.mac ? { has: (op: string) => op === "unlock", call: async () => m.pass } : null) }));

/** One device: its storage and its Keychain. Tests switch between two or three. */
type Dev = { store: Map<string, string>; keys: Map<string, string> };
const dev = (): Dev => ({ store: new Map(), keys: new Map() });
let A = dev(), B = dev(), C = dev(), cur = A;
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => void cur.store.set(k, String(v)), removeItem: (k: string) => void cur.store.delete(k), clear: () => cur.store.clear() } });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

vi.doMock("expo-router", () => ({ router: { push: () => undefined, replace: () => undefined } }));
const { library, native } = await import("@utopia/device/device");
const { comeOver } = await import("@utopia/device/startOver");
const { sealedStore, storeKey } = await import("@utopia/sync/sealed");
const plain = async (n: string) => sealedStore(folder, storeKey(library.vaultCode())).read(n); // what the folder holds, opened
const { clashKeys, copyKv, isLocked, isSealed, isShut, relock, sealCopies, setRelockMin, unlock, unseal } = await import("@utopia/sync/applock");
const crdt = await import("@utopia/runtime/session/crdt");
const { openRows } = await import("@utopia/sync/clashseal");
const { backupText, makeBackup, parseBackup, restoreApp, restoreBackup } = await import("@utopia/device/backup");
const { changesTo } = await import("@utopia/device/restore");
const { find, linkProblems, linked } = await import("@utopia/device/home");
const { startFlows } = await import("@utopia/runner/flows");
const { reminders } = await import("@utopia/native/reminders");
library.syncSoon = (() => undefined) as never; // rounds run by hand here

const app = (f: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
const mine = { habits: [{ id: "a", name: "Morning run" }, { id: "b", name: "Read" }] };
const LOCKED = { $locked: true };
/** Another device: what's open here locks first, as it would on that phone. */
const on = (d: Dev) => (relock(), (cur = d));
const stored = () => cur.store.get("utopia:data:habits") ?? "";

beforeEach(() => {
  [A, B, C] = [dev(), dev(), dev()];
  on(A);
  files.clear();
  Object.assign(m, { mac: false, pass: true, level: 2, during: () => undefined });
  m.os.OS = "ios";
  for (const d of [A, B]) d.keys.set("sync", SYNC);
  library.install(app("habits"));
  library.grant("habits");
  library.save("habits", mine);
});
afterEach(() => vi.useRealTimers());

describe("a locked app's data", () => {
  it("is sealed where it's stored, open after locking, shut after relock, open again after the check", async () => {
    await library.setLock("habits", true);
    expect(stored()).not.toContain("Morning run");
    expect(isSealed(JSON.parse(stored()))).toBe(true);
    expect(A.keys.get("lock.habits")).toMatch(/^[0-9a-f]{64}$/); // the Keychain, this device only
    expect(library.data("habits")).toEqual(mine);
    library.save("habits", { habits: [...mine.habits, { id: "c", name: "Stretch" }] });
    expect(stored()).not.toContain("Stretch");
    relock();
    expect(isShut("habits")).toBe(true);
    expect(library.data("habits")).toEqual(LOCKED);
    expect(JSON.stringify(library.snapshot())).not.toMatch(/Morning run|Stretch/);
    expect(await unlock("habits", "Habits")).toBe(true);
    expect((library.data("habits")!.habits as { name: string }[]).map((h) => h.name)).toEqual(["Morning run", "Read", "Stretch"]);
  });

  it("what it left in the inbox before it was locked shows only that it is closed", async () => {
    await import("../src/shell/sys/inbox"); await import("../src/shell/sys/share");
    const { scope } = await import("../src/shell/capabilities"), { addRequest } = await import("../src/shell/sys/requests"), { ask } = await import("@utopia/sync/requests");
    const box = scope(["inbox"], true), see = async () => (await box.warm(), JSON.stringify(box.state()));
    addRequest(ask({ id: "q", app: "habits", record: "a", from: "Sam", at: 1, base: { name: "x" }, change: { name: "Asked words" } }));
    await scope(["share.save"], true).run("share.save", { app: "habits", key: "habits" }, { text: "Shared words" });
    library.note({ app: "habits", title: "Reminder words", body: "Rang words", src: { kind: "reminder" } });
    library.note({ app: "habits", title: "Two devices changed Habits", body: "Both versions are kept." });
    cur.store.set("utopia:reminders", JSON.stringify([{ app: "habits", id: "r", title: "Later words", body: "", start: Date.now() + 9e6, at: Date.now() + 9e6, v: "1" }]));
    const words = [/Asked words/, /Shared words/, /Reminder words/, /Later words/];
    for (const x of words) expect(await see(), "control").toMatch(x);
    await library.setLock("habits", true);
    relock();
    for (const x of words) expect.soft(await see()).not.toMatch(x);
    expect(await see()).toContain("Two devices changed Habits");
  });

  const during = (f: () => void) => (m.during = () => { m.during = () => undefined; f(); }), names = () => (library.data("habits")!.habits as { name: string }[]).map((h) => h.name);
  it("what is saved while the check is on screen is kept: turning the lock on", async () => {
    during(() => library.save("habits", { habits: [...mine.habits, { id: "n", name: "Meanwhile" }] }));
    await library.setLock("habits", true);
    expect(names()).toEqual(["Morning run", "Read", "Meanwhile"]);
  });
  it("what is saved while the check is on screen is kept: turning the lock off", async () => {
    await library.setLock("habits", true);
    library.save("habits", { habits: [...mine.habits, { id: "n", name: "Meanwhile" }] });
    const later = stored();
    library.save("habits", mine);
    relock();
    during(() => cur.store.set("utopia:data:habits", later)); // while it is shut here, another tab with the app open saves, or a round brings it
    await library.setLock("habits", false);
    expect(names()).toEqual(["Morning run", "Read", "Meanwhile"]);
  });

  it("stays sealed when the check fails, and can't be saved over or turned off", async () => {
    await library.setLock("habits", true);
    relock();
    m.pass = false;
    expect(await unlock("habits", "Habits")).toBe(false);
    expect(isShut("habits")).toBe(true);
    expect(library.data("habits")).toEqual(LOCKED);
    expect(() => library.save("habits", { habits: [] })).toThrow("Habits is locked");
    expect(await library.setLock("habits", false)).toBe(false);
    expect(stored()).not.toContain("Morning run");
    expect(isLocked("habits")).toBe(true);
    library.install(app("bird-sightings"));
    m.level = 0; // no passcode on this phone: nothing could open it again
    await expect(library.setLock("bird-sightings", true)).rejects.toThrow(/passcode/);
    expect(isLocked("bird-sightings")).toBe(false);
  });

  it("reaches a second device through a snapshot: the key wrapped by the sync key, kept in that phone's Keychain", async () => {
    await library.setLock("habits", true);
    const snap = library.snapshot();
    expect(snap.locks?.habits.w).toMatch(/^[0-9a-f]+$/);
    expect(JSON.stringify(snap)).not.toContain("Morning run");
    on(B);
    library.apply(snap);
    expect(B.keys.get("lock.habits")).toBe(A.keys.get("lock.habits"));
    expect(library.data("habits")).toEqual(LOCKED);
    expect(await unlock("habits", "Habits")).toBe(true);
    expect(library.data("habits")).toEqual(mine);
    on(C); // another sync code: the wrap doesn't open, the data stays sealed
    C.keys.set("sync", JSON.stringify({ relay: "https://relay.example.test", code: "zzzz-yyyy-xxxx" }));
    library.apply(snap);
    expect(C.keys.has("lock.habits")).toBe(false);
    await expect(unlock("habits", "Habits")).rejects.toThrow("Habits's key isn't on this device");
    expect(library.data("habits")).toEqual(LOCKED);
  });

  it("through the folder a locked app holds what both devices added, the later text where both changed one, and the folder holds only ciphertext", async () => {
    await library.setLock("habits", true);
    await library.syncFolder();
    on(B);
    await library.syncFolder();
    await unlock("habits", "Habits");
    library.save("habits", { habits: [{ id: "c", name: "Stretch" }, { id: "a", name: "Run at dawn" }, mine.habits[1]] });
    await library.syncFolder();
    on(A);
    await unlock("habits", "Habits");
    library.save("habits", { habits: [{ id: "d", name: "Swim laps" }, { id: "a", name: "Run at six" }, mine.habits[1]] });
    await library.syncFolder();
    const got = library.data("habits")!.habits as { id: string; name: string }[];
    expect(got.map((h) => h.id).sort()).toEqual(["a", "b", "c", "d"]);
    expect(got.find((h) => h.id === "a")!.name).toBe("Run at six");
    expect(library.conflicts().filter((c) => !c.done).map((c) => c.other)).toEqual(["Run at dawn"]);
    expect([...files.values()].join("\n")).not.toMatch(/Morning run|Stretch|Swim laps|Run at/);
    expect(JSON.parse((await plain("utopia.json"))!).locks.habits.w).toBeTruthy();
    on(B);
    await library.syncFolder();
    await unlock("habits", "Habits");
    expect((library.data("habits")!.habits as { id: string }[]).map((h) => h.id).sort()).toEqual(["a", "b", "c", "d"]);
  });

  // Two sealings of one text differ, but they are opened before anything is asked (424): only another text is a question.
  it.each([["the same text", "same"], ["another text", "other"]])("a phone put back from an image types %s with a time it used before", async (_, text) => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_000_000 });
    await library.setLock("habits", true); await library.syncFolder(); await library.syncFolder();
    const image: Dev = { store: new Map(A.store), keys: new Map(A.keys) }, now = Date.now();
    const go = async (d: Dev, name: string) => { on(d); vi.setSystemTime(now + 1000); expect(await unlock("habits", "Habits")).toBe(true); library.save("habits", { habits: [{ id: "a", name }] }); await library.syncFolder(); vi.setSystemTime(now + 60_000); await library.syncFolder(); };
    await go(A, "same"); await go(image, text);
    expect(library.conflicts().length).toBe(text === "same" ? 0 : 1); expect(JSON.stringify([library.data("habits"), library.conflicts()])).toContain(text);
  });
  it("typed after the clock was put right stays, over a folder", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_000_000 });
    await library.setLock("habits", true); await library.syncFolder();
    vi.setSystemTime(Date.now() + 36e5); library.save("habits", { habits: [{ id: "a", name: "ahead" }] }); await library.syncFolder();
    vi.setSystemTime(Date.now() - 36e5 + 5000); library.save("habits", { habits: [{ id: "a", name: "right" }] }); await library.syncFolder(); await library.syncFolder();
    expect(library.data("habits")).toEqual({ habits: [{ id: "a", name: "right" }] }); expect(library.conflicts()).toEqual([]);
  });
  it.each([false, true])("comes back on a new phone from a backup made before the app's next save, with device keys on (a device removed since: %s)", async (removed) => {
    const { keep } = await import("@utopia/sync/devicesync"), { addRecovery, approve, enable, requests, revoke, round } = await import("@utopia/sync/devicekeys"), { openWithKey } = await import("@utopia/device/backup");
    const CODE = "abcd-efgh-ijkl", boxes = new Map<string, { rev: number; blob?: string }>();
    const io = (s: { id: string }) => { const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!; return { get: async () => ({ ...b }), put: async (rev: number, blob: string) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) }; };
    await library.setLock("habits", true);
    await enable(keep, CODE, io, "Phone"); library.snapshot(); // the lock's key moves on; the entries stay under the one before it
    const words = await addRecovery(keep, io);
    if (removed) {
      let lost: ReturnType<typeof keep.get> = null;
      await round({ get: () => lost, set: (s) => { lost = s; } }, CODE, io, "Lost");
      const { id } = (await requests(keep.get()!, io))[0]; await approve(keep, io, id); await revoke(keep, io, id);
    }
    const file = backupText(true);
    on(C); C.keys.set("sync", SYNC);
    expect(() => parseBackup(file)).toThrow("another sync code");
    restoreBackup(await openWithKey(words), "replace");
    expect(await unlock("habits", "Habits")).toBe(true);
    expect(library.data("habits")).toEqual(mine);
  });
  it("whose key is gone from here and can't be had from the file is named, and its backup is never the good one; one the file opens is", async () => {
    const { backupNow, plan, setPlan } = await import("@utopia/device/backups"), { backupProof } = await import("../src/shell/backupCheck"), { shutIn } = await import("@utopia/device/backup"), day = Date.now();
    setPlan({ to: "folder", every: "week" }); cur.store.set("utopia:folderName", "Drive");
    await library.setLock("habits", true); await backupNow(false, true, day);
    expect(backupProof().state).toBe("good"); const good = plan().good, whole = parseBackup(backupText()); expect(shutIn(whole)).toEqual([]);
    relock(); for (const k of [...A.keys.keys()]) if (k.startsWith("lock.")) A.keys.delete(k); // the Keychain lost it, and the code is another one now
    A.keys.set("sync", JSON.stringify({ relay: "https://relay.example.test", code: "mnop-qrst-uvwx" }));
    await new Promise((ok) => setTimeout(ok, 1100)); await backupNow(false, true, day + 1); // names go by the second
    expect(backupProof()).toMatchObject({ state: "part", said: expect.stringMatching(/can't open these locked apps: Habits/), good });
  });
  it("comes back from a backup: sealed in the file, its key from the wrap and the sync code", async () => {
    await library.setLock("habits", true);
    const text = JSON.stringify(makeBackup());
    expect(text).not.toContain("Morning run");
    library.remove("habits");
    expect(A.keys.has("lock.habits")).toBe(false); // the key goes with the app
    restoreBackup(parseBackup(text), "replace");
    expect(A.keys.get("lock.habits")).toMatch(/^[0-9a-f]{64}$/);
    expect(library.data("habits")).toEqual(LOCKED);
    await unlock("habits", "Habits");
    expect(library.data("habits")).toEqual(mine);
    restoreBackup(parseBackup(text), "merge"); // sealed data merges whole, never mixed with the clear
    expect(isSealed(JSON.parse(stored()))).toBe(true);
    expect(library.data("habits")).toEqual(mine);
  });

  it("shows nothing of an earlier, plain conflict while the app is shut", async () => {
    await library.setLock("habits", true);
    relock();
    const { compare } = await import("@utopia/sync/conflicts");
    expect(compare({ app: "habits", path: "habits/habits/a/name", keep: "Morning run", other: "Evening run", at: 1 } as never)).toEqual({ locked: true, fields: [] });
  });

  it("a Replace import that lifts the lock of an open app leaves the copy it kept restorable", async () => {
    const before = makeBackup();
    await library.setLock("habits", true);
    library.save("habits", { habits: [...mine.habits, { id: "late", name: "Added after the backup" }] });
    restoreBackup(before, "replace");
    expect(isLocked("habits")).toBe(false);
    library.restore("habits", library.history("habits").find((h) => h.why === "Before an import")!.at);
    expect(JSON.stringify(library.data("habits"))).toContain("Added after the backup");
  });

  it("turning it off takes the check, decrypts data and History, drops the key and the wrap, everywhere", async () => {
    await library.setLock("habits", true);
    library.keep("habits", "Before a test");
    expect(cur.store.get("utopia:history:habits")).not.toContain("Morning run");
    await library.syncFolder();
    on(B);
    await library.syncFolder();
    expect(isLocked("habits")).toBe(true);
    on(A);
    expect(await library.setLock("habits", false)).toBe(true);
    expect(JSON.parse(stored())).toEqual(mine);
    expect(library.history("habits")[0].data).toEqual(mine);
    expect(A.keys.has("lock.habits")).toBe(false);
    expect(library.snapshot().locks).toBeUndefined();
    await library.syncFolder();
    expect(await plain("habits.data.json")).toContain("Morning run");
    on(B);
    await library.syncFolder();
    expect(isLocked("habits")).toBe(false);
    expect(B.keys.has("lock.habits")).toBe(false);
    expect(library.data("habits")).toEqual(mine);
  });
});

describe("while locked, nothing else reads it", () => {
  it("search, other apps' uses, widgets, flows, the AI context and reminders say locked", async () => {
    const habits = library.get("habits")!, myDay = app("my-day");
    library.install(myDay);
    library.grant("my-day");
    expect(find("run", [habits]).hits).toHaveLength(1); // no lock yet: as any app
    await library.setLock("habits", true);
    expect(isShut("habits")).toBe(false); expect(find("run", [habits]).hits).toEqual([]); // open, and still not in search: it has a lock (ad767e91f)
    relock();
    expect(find("run", [habits]).hits).toEqual([]);
    expect(linked(myDay)).toEqual({ habits: { habits: null } });
    expect(linkProblems(myDay)["habits/habits"]).toBe("Habits is locked");
    expect(JSON.stringify(library.data("habits"))).toBe('{"$locked":true}'); // what the AI chat's context gets
    library.install(app("bird-sightings"));
    library.save("workflows", { flows: [{ id: "f1", name: "Bird → habit", on: "bird-sightings/sightings", then: "habits/habits", item: { name: "{species}" } }] } as never);
    library.setFlows("bird-sightings", true);
    library.setFlows("habits", true);
    const stop = startFlows(), before = stored();
    library.save("bird-sightings", { sightings: [{ id: "new-wren", species: "Wren" }] });
    stop();
    expect(stored()).toBe(before);
    expect(library.inbox()[0]).toMatchObject({ title: "Bird → habit failed", body: "Habits is locked" });
    await unlock("habits", "Habits");
    m.os.OS = "web";
    await native("notify", { id: "r1", title: "Morning run", body: "6 am, park", inSeconds: 600 }, "habits");
    expect(reminders().find((r) => r.app === "habits")).toMatchObject({ title: "Habits", body: "Locked: open the app to see it" });
  });
});

describe("relock", () => {
  it("a full storage doesn't keep the person out, and the app still counts as open for the next relock", async () => {
    await library.setLock("habits", true);
    relock();
    A.store.set("utopia:watchBase:habits", JSON.stringify(mine)); // a copy from before the lock, to be sealed at this unlock
    const set = localStorage.setItem;
    localStorage.setItem = () => { throw new Error("full"); };
    try { expect(await unlock("habits")).toBe(true); } finally { localStorage.setItem = set; }
    expect(library.data("habits")).toEqual(mine);
    relock();
    expect(await unlock("habits")).toBe(true);
    expect(A.store.get("utopia:watchBase:habits")).not.toContain("Morning run"); // the next one sealed it
  });
  it("locks again after 5 minutes in the background (a setting), and on coming back after that", async () => {
    vi.useFakeTimers();
    await library.setLock("habits", true);
    const go = (s: string) => m.app.forEach((f) => f(s));
    go("background");
    vi.advanceTimersByTime(4 * 6e4);
    expect(isShut("habits")).toBe(false);
    go("active"); // back within the time: still open, the clock stops
    vi.advanceTimersByTime(10 * 6e4);
    expect(isShut("habits")).toBe(false);
    go("background");
    vi.advanceTimersByTime(5 * 6e4);
    expect(isShut("habits")).toBe(true);
    expect(library.data("habits")).toEqual(LOCKED);
    await unlock("habits", "Habits");
    go("background");
    vi.setSystemTime(Date.now() + 6 * 6e4); // the phone slept: no timer ran
    go("active");
    expect(isShut("habits")).toBe(true);
    await unlock("habits", "Habits");
    go("background");
    vi.setSystemTime(Date.now() - 864e5); // and its clock was set back meanwhile: nothing says how long it was, so it locks
    go("active");
    expect(isShut("habits")).toBe(true);
    setRelockMin(1);
    await unlock("habits", "Habits");
    go("background");
    vi.advanceTimersByTime(61e3);
    expect(isShut("habits")).toBe(true);
    setRelockMin(5);
  });
});

describe("plain copies beside a locked app", () => {
  const base = () => JSON.stringify({ apps: {}, data: { habits: mine } });
  const content = () => { const s = crdt.seed({ data: { habits: mine, other: { n: 1 } } }); return JSON.stringify(s.getMergeableContent()); };
  const copies = () => ["shareBase:habits", "watchBase:habits", "crdt:beforeKeys", "crdt", "syncBase", "unsent"].map((k) => cur.store.get(`utopia:${k}`) ?? "").join("");

  it("are sealed or cleared when the lock is turned on, and read as before once it is off", async () => {
    cur.store.set("utopia:shareBase:habits", base());
    cur.store.set("utopia:watchBase:habits", JSON.stringify(mine));
    cur.store.set("utopia:crdt:beforeKeys", content());
    await library.syncFolder(); // a round has stored the library's plain rows
    expect(copies()).toContain("Morning run");
    library.save("habits", { habits: [{ id: "a", name: "Evening run" }, mine.habits[1]] });
    library.nearWire(); // its answer never comes: what the cell was before is kept (device.ts `utopia:unsent`)
    expect(cur.store.get("utopia:unsent")).toContain("Morning run");
    library.save("habits", mine);
    await library.setLock("habits", true);
    expect(copies()).not.toContain("Morning run");
    expect(cur.store.get("utopia:crdt:beforeKeys")).toContain("other");
    cur.store.set("utopia:unsent", JSON.stringify({ made: [1], ws: {}, cells: ["habits", "other"].map((id) => [JSON.stringify(["data", id, "habits", "a"]), "name", [`${id} text`, "s"], "t"]) })); // locked by another device
    sealCopies("habits");
    expect(JSON.parse(cur.store.get("utopia:unsent")!)).toMatchObject({ made: [1], cells: [[expect.stringContaining("other"), "name", ["other text", "s"], "t"]] });
    await library.setLock("habits", false);
    expect(library.sharedBase("habits").data!.habits).toEqual(mine);
  });

  it("the copy from before a key change keeps no conflict of a locked app that the store in use has too", async () => {
    await library.syncFolder();
    const clash = (app: string, other: string) => ({ app, path: `${app}/x`, other, at: 1_700_000_000_000 }), s = crdt.load(JSON.parse(cur.store.get("utopia:crdt")!));
    crdt.record(s, [clash("habits", "Evening run"), clash("other", "Other text")]);
    cur.store.set("utopia:crdt", JSON.stringify(s.getMergeableContent()));
    crdt.record(s, [clash("habits", "Only in the copy")].map((c) => ({ ...c, at: c.at + 1 })));
    cur.store.set("utopia:crdt:beforeKeys", JSON.stringify(s.getMergeableContent()));
    await library.setLock("habits", true);
    const copy = cur.store.get("utopia:crdt:beforeKeys")!;
    expect(copy).not.toContain("Evening run");
    expect(copy).toContain("Other text");
    expect(copy).toContain("Only in the copy"); // the last copy of a version is never dropped
    expect(library.conflicts().map((c) => c.other)).toEqual(expect.arrayContaining(["Evening run", "Other text"]));
  });

  it("a watch exchange keeps its merge base sealed, and reads it back", async () => {
    await library.setLock("habits", true);
    copyKv.set("utopia:watchBase:habits", JSON.stringify(mine));
    expect(cur.store.get("utopia:watchBase:habits")).not.toContain("Morning run");
    expect(JSON.parse(copyKv.get("utopia:watchBase:habits")!)).toEqual(mine);
  });

  /** Turns the lock on or off, and the app is killed at the `n`th write after the key and lock record are in place. */
  const killed = async (on: boolean, n: number) => {
    const set = cur.store.set, at = cur.store.get("utopia:locks");
    let left = n, dead = false;
    cur.store.set = ((k: string, v: string) => { if (dead || ((!on || cur.store.get("utopia:locks") !== at) && left-- <= 0)) { dead = true; throw new Error("app killed"); } return set.call(cur.store, k, v); }) as typeof set;
    await library.setLock("habits", on).catch(() => undefined);
    cur.store.set = set;
    relock();
  };
  for (const order of ["AB", "BA"]) for (const off of [600_000, 3600_000]) for (const end of ["key", "off"]) it(`a line changed and locked where the clock is ${off / 60_000} min ahead, and on the other device too, ${order}, ended by ${end}: both texts are kept or asked about`, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let t = Date.now(); const go = (d: Dev) => { on(d); vi.setSystemTime((t += 60_000) + (d === A ? off : 0)); }, settle = async () => { for (const d of [A, B, A, B]) { go(d); await library.syncFolder(); } };
    await settle();
    for (const d of order) { go(d === "A" ? A : B); library.save("habits", { habits: [{ id: "a", name: d === "A" ? "Mine" : "Theirs" }, mine.habits[1]] }); if (d === "A") await library.setLock("habits", true); else await library.syncFolder(); }
    await settle(); t += 7200_000; await settle();
    if (end === "off") { go(A); await unlock("habits"); await library.setLock("habits", false); }
    await settle(); t += 7200_000; await settle(); await settle();
    for (const d of [A, B]) { go(d); if (end === "key") expect(await unlock("habits")).toBe(true); expect(isLocked("habits")).toBe(end === "key"); const seen = JSON.stringify([library.data("habits"), library.conflicts().filter((c) => !c.done)]); expect(["Mine", "Theirs"].filter((x) => !seen.includes(x)), seen).toEqual([]); }
  });
  // The short way in skipped the check and forgot the code the lock's key is wrapped with: a browser has no other copy of that key (2.8.9).
  it.each([["ios", false], ["web", false], ["web", true]] as const)("a device that never synced takes another one's sync code: after its check the lock opens here and there, and a refused check changes nothing (%s, had a relay: %s)", async (os, relay) => {
    m.mac = os === "web"; m.os.OS = os;
    A.keys.set("sync", JSON.stringify({ relay: relay ? "https://relay.example.test" : "", code: "abcd-efgh-ijkl" }));
    const to = { relay: "https://relay.example.test", code: "mnop-qrst-uvwx" };
    B.keys.set("sync", JSON.stringify(to));
    await library.setLock("habits", true); relock();
    const was = [A.store.get("utopia:locks"), stored()];
    m.pass = false; expect(await comeOver(to)).toBe(false);
    expect([library.vaultCode(), A.store.get("utopia:locks"), stored()]).toEqual(["abcd-efgh-ijkl", ...was]);
    m.pass = true; expect(await comeOver(to)).toBe(true); expect(library.vaultCode()).toBe(to.code);
    expect(library.data("habits")).toEqual(LOCKED);
    expect(await unlock("habits", "Habits")).toBe(true); expect(library.data("habits")).toMatchObject(mine);
    for (const d of [A, B, A]) { on(d); await library.syncFolder(); }
    for (const d of [A, B]) { on(d); expect(library.data("habits")).toEqual(LOCKED); expect(await unlock("habits", "Habits")).toBe(true); expect(library.data("habits")).toMatchObject(mine); }
  });
  it.each([0, 1, 2])("killed while the lock is turned on, %i writes in: the next time it is opened, data and History are sealed", async (n) => {
    library.keep("habits", "Before an update");
    await killed(true, n);
    expect(isLocked("habits")).toBe(true);
    expect(await unlock("habits")).toBe(true);
    expect(library.data("habits")).toMatchObject(mine);
    expect(stored() + cur.store.get("utopia:history:habits")).not.toContain("Morning run");
    expect(unseal("habits", library.history("habits")[0].data)).toMatchObject(mine);
  });
  describe("killed while the lock is turned on, before anyone opens it again", () => {
    const has = (t: unknown) => (typeof t === "string" ? t : JSON.stringify(t) ?? "").includes("Morning run");
    const everywhere = async () => (await Promise.all([...files.keys()].map((n) => plain(n).catch(() => "")))).some(has);
    const settle = async () => { for (const d of [A, B, A, B]) { on(d); await library.syncFolder(); } on(A); };
    const ids = () => (library.data("habits") as typeof mine).habits.map((h) => h.id);
    /** The key can't be read just now: the Keychain says nothing until the phone was unlocked once. */
    const noKey = () => { const keys = A.keys; A.keys = new Map([...keys].filter(([n]) => !n.startsWith("lock.") && n !== "sync")); return () => void (A.keys = keys); };
    it.each(["ios", "web"])("a sync keeps the lock, leaves nothing readable of it anywhere, and locks the other device too (%s)", async (os) => {
      m.mac = os === "web"; // the Mac app: the key is kept only wrapped by the sync code
      m.os.OS = os;
      await settle(); // B has it in the clear
      library.save("habits", { habits: [...mine.habits, { id: "c", name: "New here" }] });
      await killed(true, 0);
      await settle();
      expect(isLocked("habits")).toBe(true);
      expect([has(stored()), has(cur.store.get("utopia:crdt")), await everywhere()]).toEqual([false, false, false]);
      on(B);
      expect([isLocked("habits"), has(stored()), has(cur.store.get("utopia:crdt"))]).toEqual([true, false, false]);
      for (const d of [A, B]) {
        on(d);
        expect(await unlock("habits")).toBe(true);
        expect(ids()).toEqual(["a", "b", "c"]);
        expect(library.conflicts().filter((c) => !c.done)).toEqual([]);
        if (os === "web") expect([...d.keys.keys()].filter((n) => n.startsWith("lock."))).toEqual([]);
      }
    });
    it("a backup made then holds nothing readable", async () => {
      await killed(true, 0);
      const b = makeBackup();
      expect([has(b), isSealed(b.data.habits), !!b.locks?.habits]).toEqual([false, true, true]);
    });
    it("without the key it stays out of sync and backup, keeps its lock and its newest entries, and goes along once the key is there", async () => {
      await settle();
      library.save("habits", { habits: [...mine.habits, { id: "c", name: "New here" }] });
      await killed(true, 0);
      const back = noKey(), b = makeBackup();
      expect([b.data.habits, b.locks?.habits, (b as { unsealed?: string[] }).unsealed]).toEqual([undefined, undefined, ["habits"]]);
      expect(library.snapshot().data!.habits).toEqual(JSON.parse(cur.store.get("utopia:syncBase")!).data.habits); // as the round had it that ran before the lock (setLock), nothing newer
      library.apply(library.snapshot()); // what a round does at its end
      expect([isLocked("habits"), stored().includes("New here")]).toEqual([true, true]);
      back();
      await settle();
      expect([isLocked("habits"), has(stored()), await everywhere()]).toEqual([true, false, false]);
      on(B);
      expect(await unlock("habits")).toBe(true);
      expect(ids()).toEqual(["a", "b", "c"]);
    });
    it.each(["replace", "merge", "one app"])("a backup made without its entries leaves them as they are when restored (%s)", async (how) => {
      await settle();
      library.save("habits", { habits: [...mine.habits, { id: "c", name: "New here" }] });
      await killed(true, 0);
      const back = noKey(), b = parseBackup(backupText());
      cur.store.delete("utopia:locks"); // later: the lock is gone and the entries are plain
      back();
      expect([ids(), changesTo(b).filter((c) => c.id === "habits")]).toEqual([["a", "b", "c"], []]);
      if (how === "one app") expect(() => restoreApp(b, "habits")).toThrow("isn't in this backup");
      else restoreBackup(b, how as "replace" | "merge");
      expect(ids()).toEqual(["a", "b", "c"]);
    });
    /** Everything that lies anywhere, the folder also as the sync code opens it. */
    const all = async (...d: Dev[]) => [...files.values(), ...(await Promise.all([...files.keys()].map((n) => plain(n)))), ...d.flatMap((x) => [...x.store.values()])].join("\n");
    it.each([[false, {}], [true, {}], [true, { s: "00000000", w: "00" }]])("its key gone, with no wrapped copy that opens, it is sealed under a new one: nothing readable leaves, and the rest syncs (a folder kept readable: %s, the copy: %j)", async (open, copy) => {
      if (open) for (const d of [A, B]) d.store.set("utopia:storePlain", "1");
      await settle();
      library.save("habits", { habits: [...mine.habits, { id: "c", name: "New here" }] });
      await killed(true, 0);
      A.keys.delete("lock.habits"); // the Keychain has lost it; the copy is from another sync code, or there was none yet
      cur.store.set("utopia:locks", JSON.stringify({ habits: copy }));
      library.install(app("bird-sightings"));
      await settle();
      expect([(await all(A, B)).includes("New here"), JSON.parse(B.store.get("utopia:apps")!).includes("bird-sightings")]).toEqual([false, true]);
      for (const d of [A, B]) { on(d); expect([isLocked("habits"), await unlock("habits"), ids()]).toEqual([true, true, ["a", "b", "c"]]); }
    });
    it("a lock another device has sealed with keeps its key: no new one, nothing readable leaves, and the other device still opens its own", async () => {
      await library.setLock("habits", true);
      await settle();
      const lies = JSON.stringify({ habits: [...mine.habits, { id: "c", name: "New here" }] });
      cur.store.set("utopia:data:habits", lies); A.keys.delete("lock.habits"); // its data is plain again, the key gone
      const was = JSON.parse(cur.store.get("utopia:locks")!), broken = JSON.stringify(Object.fromEntries(Object.keys(was).map((r) => [r, { ...was[r], w: "00" }])));
      cur.store.set("utopia:locks", broken);
      relock();
      await library.syncFolder();
      expect([(await all(B)).includes("New here"), stored()]).toEqual([false, lies]);
      on(B); await library.syncFolder();
      expect([await unlock("habits"), ids()]).toEqual([true, ["a", "b"]]);
    });
    it("a lock that can't be finished here, over data last synced in the clear: the round says so and sends nothing of that app", async () => {
      await settle();
      library.save("habits", { habits: [...mine.habits, { id: "c", name: "New here" }] });
      await killed(true, 0);
      const set = cur.store.set, before = [...files];
      cur.store.set = ((k: string, v: string) => { if (k === "utopia:data:habits") throw new Error("full"); return set.call(cur.store, k, v); }) as typeof set; // the key is there, the room isn't
      await expect(library.syncFolder()).rejects.toThrow("Habits is locked: unlock it first");
      expect([...files].filter(([n]) => n.startsWith("habits."))).toEqual(before.filter(([n]) => n.startsWith("habits."))); // the others went (below)
      on(B); await library.syncFolder(); expect([ids(), [...B.store.values()].join().includes("New here"), library.conflicts()]).toEqual([["a", "b"], false, []]);
      on(A); cur.store.set = set;
      await settle();
      expect((await all(A, B)).includes("New here")).toBe(false);
      on(B); expect([await unlock("habits"), ids()]).toEqual([true, ["a", "b", "c"]]);
    });
    it.each([0, 1, 2])("a line changed on both devices is asked about when a lock was cut off here and finished later, %i refused rounds in between", async (rounds) => {
      await settle();
      library.save("habits", { habits: [{ id: "a", name: "Mine" }, mine.habits[1]] });
      await killed(true, 0);
      const set = cur.store.set, full = ((k: string, v: string) => { if (k === "utopia:data:habits") throw new Error("full"); return set.call(cur.store, k, v); }) as typeof set;
      on(B); library.save("habits", { habits: [{ id: "a", name: "Theirs" }, mine.habits[1]] }); await library.syncFolder();
      on(A);
      A.store.set = full;
      for (let i = 0; i < rounds; i++) await expect(library.syncFolder()).rejects.toThrow("Habits is locked");
      A.store.set = set;
      await settle(); await settle();
      const [shown, asked] = rounds ? ["Mine", "Theirs"] : ["Theirs", "Mine"]; // left out of a round, it gets its time when it goes out: later than all this device has told, so nobody counts as having seen it
      for (const d of [A, B]) {
        on(d); await unlock("habits");
        expect([library.data("habits"), ...library.conflicts().filter((c) => !c.done).map((c) => [c.keep, c.other])]).toEqual([{ habits: [{ id: "a", name: shown }, mine.habits[1]] }, [shown, asked]]);
      }
    });
    it("one app that can't be sealed here doesn't hold back the other apps", async () => {
      await settle();
      await killed(true, 0);
      const set = cur.store.set;
      cur.store.set = ((k: string, v: string) => { if (k === "utopia:data:habits") throw new Error("full"); return set.call(cur.store, k, v); }) as typeof set;
      library.install(app("bird-sightings"));
      await library.syncFolder().catch(() => undefined);
      cur.store.set = set;
      on(B); await library.syncFolder();
      expect(JSON.parse(B.store.get("utopia:apps")!)).toContain("bird-sightings");
    });
    // What was typed here before the lock was cut off never went out, so an edit made over there meanwhile has not seen it: neither may take the other's place unasked.
    for (const end of ["key", "off"] as const) for (const rounds of [0, 1, 2]) for (const first of [true, false]) it(`a text typed before that lock and one typed over there are both kept: the lock ends by ${end}, ${rounds} rounds here after theirs, one before: ${first}`, async () => {
      await settle(); library.save("habits", { habits: [{ id: "a", name: "MINE" }, mine.habits[1]] }); await killed(true, 0);
      const set = cur.store.set, code = A.keys.get("sync")!, nap = () => new Promise((ok) => setTimeout(ok, 5)), go = () => library.syncFolder().catch(() => undefined);
      cur.store.set = ((k: string, v: string) => { if (k === "utopia:data:habits") throw new Error("full"); return set.call(cur.store, k, v); }) as typeof set;
      await nap(); if (first) await go(); await nap();
      on(B); await library.syncFolder(); library.save("habits", { habits: [{ id: "a", name: "THEIRS" }, mine.habits[1]] }); await library.syncFolder();
      on(A); for (let i = 0; i < rounds; i++) await go();
      cur.store.set = set;
      if (end === "off") { A.keys.delete("lock.habits"); cur.store.set("utopia:locks", JSON.stringify({ habits: { s: "00000000", w: "00" } })); A.keys.delete("sync"); await library.setLock("habits", false); A.keys.set("sync", code); }
      await settle(); await settle();
      const seen: string[] = [];
      for (const d of [A, B]) { on(d); if (isLocked("habits")) await unlock("habits"); seen.push(JSON.stringify([library.data("habits"), library.conflicts().filter((c) => !c.done)])); }
      expect(seen.join()).toContain("MINE"); expect(seen.join()).toContain("THEIRS");
    });
    it("a lock cut off here, its key and the sync code gone: turned off, only its record goes, and the rounds run again", async () => {
      await settle();
      library.save("habits", { habits: [...mine.habits, { id: "c", name: "New here" }] });
      await killed(true, 0);
      A.keys.delete("lock.habits");
      cur.store.set("utopia:locks", JSON.stringify({ habits: { s: "00000000", w: "00" } }));
      const code = A.keys.get("sync")!;
      A.keys.delete("sync"); // no new key without it
      expect(await library.setLock("habits", false)).toBe(true);
      expect([isLocked("habits"), ids()]).toEqual([false, ["a", "b", "c"]]);
      A.keys.set("sync", code);
      await settle();
      on(B); expect([isLocked("habits"), ids()]).toEqual([false, ["a", "b", "c"]]);
    });
    it("a sealed copy on the other device is never replaced by a readable one", async () => {
      await library.setLock("habits", true);
      await settle();
      await library.setLock("habits", false); // the other device isn't told yet
      await killed(true, 0);
      await settle();
      on(B);
      expect([isLocked("habits"), has(stored()), has(cur.store.get("utopia:crdt"))]).toEqual([true, false, false]);
      expect(await unlock("habits")).toBe(true);
      expect(library.data("habits")).toMatchObject(mine);
    });
    it("a lock the person turned off ends on the other device too", async () => {
      await library.setLock("habits", true);
      await settle();
      expect(await library.setLock("habits", false)).toBe(true);
      await settle();
      for (const d of [A, B]) { on(d); expect(isLocked("habits")).toBe(false); expect(library.data("habits")).toMatchObject(mine); }
    });
  });
  it("a full storage doesn't keep anyone out of an app whose lock was cut off", async () => {
    await killed(true, 0);
    const set = cur.store.set;
    cur.store.set = ((k: string, v: string) => { if (v.length > (cur.store.get(k)?.length ?? 0)) throw new Error("full"); return set.call(cur.store, k, v); }) as typeof set;
    const opened = await unlock("habits").catch((e: Error) => e.message);
    cur.store.set = set;
    expect(opened).toBe(true);
    expect(library.data("habits")).toMatchObject(mine);
  });
  it("a lock that was turned off stays off: opening it again seals nothing", async () => {
    library.keep("habits", "Before an update");
    await library.setLock("habits", true);
    await library.setLock("habits", false);
    sealCopies("habits");
    relock();
    expect(isLocked("habits")).toBe(false);
    expect(library.data("habits")).toMatchObject(mine);
    expect(stored()).toContain("Morning run");
    expect(cur.store.get("utopia:history:habits")).toContain("Morning run");
  });
  it.each([0, 1, 2])("killed while the lock is turned off, %i writes in: everything is still there", async (n) => {
    library.keep("habits", "Before an update");
    await library.setLock("habits", true);
    relock();
    await killed(false, n);
    if (isLocked("habits")) expect(await unlock("habits")).toBe(true);
    expect(library.data("habits")).toMatchObject(mine);
    expect(unseal("habits", library.history("habits")[0].data)).toMatchObject(mine);
  });
  it("an app locked before this is cleaned when it is next opened", async () => {
    await library.setLock("habits", true);
    cur.store.set("utopia:watchBase:habits", JSON.stringify(mine));
    relock();
    await unlock("habits", "Habits");
    expect(cur.store.get("utopia:watchBase:habits")).not.toContain("Morning run");
  });

  // ADR 0143: a conflict from before the lock
  const clashed = () => {
    library.keepBoth(crdt.differ({ data: { habits: mine } }, { data: { habits: { habits: [{ id: "a", name: "Evening swim" }] } } }));
    return library.conflicts().find((c) => c.other === "Evening swim")!;
  };
  const kept = () => cur.store.get("utopia:crdt")!;
  const wire = async () => (await Promise.all([...files.keys()].filter((n) => n.endsWith(".json")).map((n) => plain(n).catch(() => "")))).join("");

  it("a conflict from before the lock is sealed in the store, listed as before, settled and taken back", async () => {
    const c = clashed();
    expect(kept()).toContain("Evening swim"); // the form older builds wrote
    const before = JSON.parse(kept());
    await library.setLock("habits", true);
    expect(kept()).not.toMatch(/Evening swim|Morning run/);
    expect(openRows(JSON.parse(kept()), clashKeys()).content[0][0].k[0][c.id!]).toEqual(before[0][0].k[0][c.id!]); // opened: the row as it was, its own hash and stamps with it
    expect(Object.values<any>(JSON.parse(kept())[0][0].k[0]).map(([r]) => [Object.keys(r).sort(), r.a[0], r.p[0]])).toEqual([[["a", "n", "o", "p", "t"], "habits", "habits"]]); // one row for the app: not what it is about, nor how many
    expect(library.conflicts().find((x) => x.id === c.id)).toMatchObject({ keep: "Morning run", other: "Evening swim" });
    library.settle(c.id!, "other");
    expect(kept()).not.toMatch(/Evening swim|Morning run/); // nor the value it replaced
    expect(JSON.stringify(library.data("habits"))).toContain("Evening swim");
    library.settle(c.id!, "undo");
    expect(library.conflicts().find((x) => x.id === c.id)!.done).toBeUndefined();
    await library.setLock("habits", false);
    library.keepBoth(crdt.differ({ data: { habits: mine } }, { data: { habits: { habits: [{ id: "b", name: "Write" }] } } }));
    expect(kept()).toContain("Evening swim"); // the lock is off: readable again
  });

  it("a sealed conflict reaches the other devices under its own stamp, sealed in the folder (ADR 0206), and is sealed there too", async () => {
    const c = clashed();
    await library.syncFolder();
    on(B);
    library.install(app("habits"));
    await library.syncFolder();
    expect(kept()).toContain("Evening swim");
    on(A);
    await library.setLock("habits", true);
    await library.syncFolder();
    expect(await wire()).not.toMatch(/Evening swim|Morning run/); // nor under the sync code's seal: it is off with readable files
    expect(await wire()).toContain("$clash");
    on(B);
    await library.syncFolder(); // the lock arrives with this round
    expect(isLocked("habits")).toBe(true);
    expect(kept()).not.toMatch(/Evening swim|Morning run/);
    expect(library.allConflicts().find((x) => x.id === c.id)).toMatchObject({ other: "Evening swim" });
    expect(library.conflicts().filter((x) => x.app === "habits").map((x) => [x.path, x.other])).toEqual([["habits", undefined]]); // shut: only that there is something
  });

  it("a round without the key passes the sealed text on as it is, doesn't drop the conflict, and says nothing twice", async () => {
    const c = clashed();
    await library.setLock("habits", true);
    await library.syncFolder();
    const keys = new Map(A.keys), locks = A.store.get("utopia:locks")!;
    relock();
    for (const k of [...A.keys.keys()]) if (k.startsWith("lock.")) A.keys.delete(k); // a Keychain that doesn't answer
    A.store.set("utopia:locks", JSON.stringify({ habits: {} }));
    const notes = library.inbox().length, sent = /"\{\\"\$clash.*"/.exec(await wire())![0];
    await library.syncFolder();
    expect(library.inbox().length).toBe(notes);
    expect(kept()).not.toMatch(/Evening swim/);
    expect(await wire()).not.toMatch(/Evening swim/);
    expect(await wire()).toContain(sent); // it goes on as it is
    expect(library.conflicts().filter((x) => x.app === "habits")).toHaveLength(1);
    A.keys = keys; A.store.set("utopia:locks", locks);
    expect(library.allConflicts().find((x) => x.id === c.id)).toMatchObject({ keep: "Morning run", other: "Evening swim" });
  });
});
