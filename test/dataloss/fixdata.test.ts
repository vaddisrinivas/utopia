// 2.8.7 FIXDATA: each case reproduces one data-loss finding (SCOPE-287, HUNT-A) on two devices sharing a folder.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

const m = vi.hoisted(() => ({ os: { OS: "web" } })); // web while modules load (no native set-up), then a phone
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: m.os, Alert: {}, Linking: {}, Share: {}, AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));

type Dev = { store: Map<string, string>; keys: Map<string, string>; full?: boolean };
const dev = (): Dev => ({ store: new Map(), keys: new Map() });
let A = dev(), B = dev(), cur = A;
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k: string) => cur.store.get(k) ?? null,
  setItem: (k: string, v: string) => { if (cur.full && /^utopia:(data|history):/.test(k)) throw new Error("QuotaExceededError"); cur.store.set(k, String(v)); },
  removeItem: (k: string) => void cur.store.delete(k), clear: () => cur.store.clear(), key: (i: number) => [...cur.store.keys()][i] ?? null, get length() { return cur.store.size; },
} });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

const { library } = await import("@utopia/device/device");
const { isLocked, isSealed, relock, unlock } = await import("@utopia/sync/applock");
const { removeMany, resetData } = await import("@utopia/device/undo");
library.syncSoon = (() => undefined) as never;
m.os.OS = "ios";

const app = (f: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
const run = { id: "a", name: "Run" }, read = { id: "b", name: "Read" };
const on = (d: Dev) => (relock(), (cur = d));
const sync = async (d: Dev) => { on(d); await library.syncFolder(); };
const stored = () => cur.store.get("utopia:data:habits") ?? "";
const names = () => ((library.data("habits")?.habits ?? []) as { name: string }[]).map((h) => h.name).sort();
const add = (id: string, name: string) => library.save("habits", { ...library.data("habits"), habits: [...((library.data("habits")?.habits ?? []) as { id: string; name: string }[]), { id, name }] });
const both = async () => { await sync(A); await sync(B); await sync(A); };

beforeEach(() => {
  [A, B] = [dev(), dev()];
  files.clear();
  for (const d of [A, B]) d.keys.set("sync", SYNC);
  on(A);
  library.install(app("habits"));
  library.grant("habits");
  library.save("habits", { habits: [run, read] });
});

describe("locked data and undo", () => {
  it("Undo of Reset data keeps a locked app sealed and locked", async () => {
    await library.setLock("habits", true);
    const undo = resetData("habits");
    undo();
    expect(isLocked("habits")).toBe(true);
    expect(stored()).not.toContain("Run");
    await unlock("habits", "Habits");
    expect(names()).toEqual(["Read", "Run"]);
  });

  it("Undo of Reset data after the lock was turned on or off meanwhile follows the lock as it is now", async () => {
    let undo = resetData("habits");
    await library.setLock("habits", true);
    undo();
    expect(isLocked("habits")).toBe(true);
    expect(stored()).not.toContain("Run");
    expect(names()).toEqual(["Read", "Run"]);
    undo = resetData("habits");
    await library.setLock("habits", false);
    undo();
    expect(isLocked("habits")).toBe(false);
    expect(stored()).toContain("Run");
    expect(names()).toEqual(["Read", "Run"]);
    undo = resetData("habits");
    await library.setLock("habits", true);
    relock();
    expect(undo).toThrow("is locked"); // shut: nothing is written in the clear; History keeps the copy
    expect(isLocked("habits")).toBe(true);
    await unlock("habits", "Habits");
    library.restore("habits", library.history("habits").find((h) => h.why === "Before Reset data")!.at);
    expect(names()).toEqual(["Read", "Run"]);
  });

  it("Undo of removing more than five apps brings a shut locked app back sealed, with its key", async () => {
    await library.setLock("habits", true);
    relock();
    const before = stored(), ids = [...Array(6)].map((_, i) => `h${i}`);
    for (const id of ids) library.install({ ...app("habits"), utopia: { ...app("habits").utopia, id } });
    removeMany(["habits", ...ids])();
    expect(stored()).toBe(before);
    await unlock("habits", "Habits");
    expect(names()).toEqual(["Read", "Run"]);
  });
});

describe("Replace import", () => {
  it("won't take a shut lock and its data with a backup made before it", async () => {
    const { makeBackup, parseBackup, restoreBackup } = await import("@utopia/device/backup");
    const old = parseBackup(JSON.stringify(makeBackup()));
    await library.setLock("habits", true);
    relock();
    const before = stored();
    expect(() => restoreBackup(old, "replace")).toThrow("is locked");
    expect([stored(), isLocked("habits")]).toEqual([before, true]);
  });
});

describe("Removed", () => {
  it("keeps the copy when the data can't be written back", () => {
    library.remove("habits");
    cur.full = true;
    expect(() => library.untrash(library.trash()[0].at)).toThrow();
    expect(library.get("habits")).toBeNull();
    cur.full = false;
    library.untrash(library.trash()[0].at);
    expect(names()).toEqual(["Read", "Run"]);
  });
});

describe("across devices", () => {
  beforeEach(async () => { await both(); });

  it("Reset data reaches the other device and stays reset, and a later edit there is whole", async () => {
    on(A);
    resetData("habits");
    expect(library.data("habits")).toBeUndefined();
    await sync(A);
    await sync(A); // the folder's old data file must not bring it back
    expect(library.data("habits")).toBeUndefined();
    await sync(B);
    expect(names()).toEqual([]);
    add("c", "Swim");
    await both();
    expect(names()).toEqual(["Swim"]);
  });

  for (const first of ["the locking device", "the editing device"]) {
    it(`an item added elsewhere while an app is being locked survives, sealed (${first} syncs first)`, async () => {
      on(B);
      add("c", "Swim"); // not synced yet
      on(A);
      await library.setLock("habits", true);
      if (first === "the locking device") await both(); else { await sync(B); await sync(A); }
      await sync(B); await sync(A);
      for (const d of [A, B]) {
        on(d);
        expect(isLocked("habits")).toBe(true);
        expect(isSealed(JSON.parse(stored()))).toBe(true);
        expect(await unlock("habits", "Habits")).toBe(true);
        expect(names()).toEqual(["Read", "Run", "Swim"]);
        expect(stored()).not.toContain("Swim"); // folded into the sealed data on unlock
      }
      await both();
      on(B);
      await unlock("habits", "Habits");
      expect(names()).toEqual(["Read", "Run", "Swim"]);
    });
  }
});

describe("media of a removed app", () => {
  it("stays on this device while the app is in Recently removed", async () => {
    const { named } = await import("@utopia/device/mediaStore");
    const file = `f-habits-${"a".repeat(16)}.png`;
    library.save("habits", { habits: [{ id: "a", name: "Run", photo: `media:${file}` }] });
    library.remove("habits");
    expect([named(true).has(file), named(false).has(file)]).toEqual([true, false]);
    library.emptyTrash();
    expect(named(true).has(file)).toBe(false);
  });
});

describe("sync turned off, or its code changed", () => {
  for (const [how, code] of [["the same code again", undefined], ["a new code", "wxyz-wxyz-wxyz"]] as const) it(`what is edited and deleted in between holds: ${how}`, async () => {
    add("late", "Swim");
    await both();
    library.save("habits", { habits: [{ ...run, name: "Run far" }, read, { id: "late", name: "Swim" }] });
    await both();
    on(A);
    library.setSync(null);
    library.save("habits", { habits: [{ ...run, name: "Run home" }, read] });
    const relay = "https://relay.example.test";
    library.setSync({ relay, code: code ?? library.vaultCode() });
    if (code) { files.clear(); on(B); library.setSync({ relay, code }); }
    await both();
    for (const d of [A, B]) { on(d); expect(names()).toEqual(["Read", "Run home"]); }
  });
});
