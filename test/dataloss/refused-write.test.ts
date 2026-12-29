// A device whose storage refuses writes (throws, as localStorage does): a change from another device is taken again, and a restore that stored nothing says so.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-local-authentication", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { store: Map<string, string>; refuses?: (k: string) => boolean };
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
let cur: Dev = { store: new Map() };
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => (n === "sync" ? SYNC : ""), setSecret: () => undefined }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => { if (cur.refuses?.(k)) throw Object.assign(new Error("The quota has been exceeded"), { name: "QuotaExceededError" }); cur.store.set(k, String(v)); }, removeItem: (k: string) => void cur.store.delete(k), clear: () => cur.store.clear(), key: (i: number) => [...cur.store.keys()][i] ?? null, get length() { return cur.store.size; } } });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

async function load() {
  const { library } = await import("@utopia/device/device");
  const { parsePackage } = await import("@utopia/runtime/package");
  const backup = await import("@utopia/device/backup");
  library.syncSoon = (() => undefined) as never;
  return { library, parsePackage, backup };
}
let live = await load();
/** The app starting again: nothing left in memory. */
const restart = async () => { vi.resetModules(); live = await load(); };
const tick = () => new Promise((r) => setTimeout(r, 3));
const sync = async (d: Dev) => { cur = d; await live.library.syncFolder().catch(() => undefined); await tick(); };
const source = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
const names = () => (live.library.data("habits") as { habits: { name: string }[] }).habits.map((h) => h.name);
const habits = (...n: string[]) => ({ habits: n.map((name) => ({ id: name, name })) });
const install = () => live.library.install(live.parsePackage(source));

const refusals: [string, (k: string) => boolean][] = [["the app's data", (k) => k === "utopia:data:habits"], ["the data and the sync store", (k) => k === "utopia:data:habits" || k === "utopia:crdt"], ["everything", () => true]];

describe("a change from another device that could not be stored", () => {
  for (const [what, refuses] of refusals) for (const again of ["the next round", "a restart"]) it(`${what} refused: it is taken again after ${again}`, async () => {
    files.clear();
    const a: Dev = { store: new Map() }, b: Dev = { store: new Map() };
    cur = a; await restart();
    install();
    live.library.save("habits", habits("Run"));
    for (const d of [a, b, a]) await sync(d);
    cur = a; live.library.save("habits", habits("Run", "Read"));
    await tick(); await sync(a);
    b.refuses = refuses;
    await sync(b);
    expect(names()).toEqual(["Run"]);
    b.refuses = undefined;
    if (again === "a restart") await restart();
    await sync(b);
    expect(names()).toEqual(["Run", "Read"]);
    await sync(a);
    expect(names()).toEqual(["Run", "Read"]); // the device that missed it sent nothing back over it
  }, 30_000);
});

describe("the sync store itself is refused, and the small files after it are not", () => {
  /** Two devices at rest with "Run"; `b` in use. */
  async function pair() {
    files.clear();
    const a: Dev = { store: new Map() }, b: Dev = { store: new Map() };
    cur = a; await restart();
    install();
    live.library.save("habits", habits("Run"));
    for (const d of [a, b, a]) await sync(d);
    return { a, b };
  }
  it("what was typed while the round was away is kept, and sent by the next one", async () => {
    const { a, b } = await pair(), write = folder.write;
    b.refuses = (k) => k === "utopia:crdt";
    cur = b;
    live.library.save("habits", habits("Run", "Before"));
    folder.write = async (n, t) => { await write(n, t); if (cur === b && !names().includes("During")) live.library.save("habits", habits(...names(), "During")); };
    try { await sync(b); } finally { folder.write = write; }
    b.refuses = undefined;
    for (const d of [b, a, b]) await sync(d);
    expect(names().sort()).toEqual(["Before", "During", "Run"]);
    cur = a;
    expect(names().sort()).toEqual(["Before", "During", "Run"]);
  }, 30_000);
  it("a question that can't be noted leaves what was typed offline an edit", async () => {
    const { a, b } = await pair();
    cur = b;
    live.library.save("habits", habits("Run", "Offline"));
    b.refuses = (k) => k === "utopia:crdt";
    try { live.library.keepBoth([{ app: "habits", path: "habits/x", other: "y", at: Date.now() }]); } catch { /* said */ }
    b.refuses = undefined;
    for (const d of [b, a, b]) await sync(d);
    expect(names().sort()).toEqual(["Offline", "Run"]);
  }, 30_000);
});

describe("the times of edits can't be stored, the data can", () => {
  it("the save counts: nobody is told that nothing was saved, and types it twice", async () => {
    const d: Dev = { store: new Map() };
    cur = d; await restart();
    install();
    d.refuses = (k) => k === "utopia:wat";
    expect(live.library.save("habits", habits("Run"))).not.toBe(false);
    expect(names()).toEqual(["Run"]);
  }, 30_000);
});

describe("an app that takes over an older one, with no room for the older one's copy", () => {
  const next = { ...source, name: "Next", utopia: { ...source.utopia, id: "next", replaces: ["habits"] } };
  delete next.signature;
  it("changes nothing, and takes what was typed since when there is room again", async () => {
    const d: Dev = { store: new Map() };
    cur = d; await restart();
    install();
    live.library.save("habits", habits("Run"));
    d.refuses = (k) => k === "utopia:trash";
    expect(() => live.library.install(live.parsePackage(next), undefined, true)).toThrow(/No room/);
    expect(live.library.ids()).toEqual(["habits"]);
    d.refuses = undefined;
    live.library.save("habits", habits("Run", "Since"));
    live.library.install(live.parsePackage(next), undefined, true);
    expect(live.library.ids()).toEqual(["next"]);
    expect((live.library.data("next") as { habits: { name: string }[] }).habits.map((h) => h.name)).toEqual(["Run", "Since"]);
  }, 30_000);
  it("isn't let go while the new one can't be listed", async () => {
    const d: Dev = { store: new Map() };
    cur = d; await restart();
    install();
    live.library.save("habits", habits("Run"));
    d.refuses = (k) => k === "utopia:apps";
    expect(() => live.library.install(live.parsePackage(next), undefined, true)).toThrow();
    d.refuses = undefined;
    expect(live.library.ids()).toEqual(["habits"]);
    expect(names()).toEqual(["Run"]);
  }, 30_000);
});

describe("restoring one app onto a store that refuses the write", () => {
  it("throws, so no screen says it is restored, and keeps what was there", async () => {
    const d: Dev = { store: new Map() };
    cur = d; await restart();
    install();
    live.library.save("habits", habits("Then"));
    const file = live.backup.parseBackup(live.backup.backupText());
    live.library.save("habits", habits("Now"));
    d.refuses = (k) => k === "utopia:data:habits";
    expect(() => live.backup.restoreApp(file, "habits")).toThrow(/Nothing was saved/);
    expect(names()).toEqual(["Now"]);
  }, 30_000);
});

describe("several apps at once, one of them refused", () => {
  const twin = { ...source, name: "Twin", utopia: { ...source.utopia, id: "twin" } };
  delete twin.signature;
  const twins = () => (live.library.data("twin") as { habits: { name: string }[] } | undefined)?.habits?.map((h) => h.name);
  async function two() {
    const d: Dev = { store: new Map() };
    cur = d; await restart();
    install();
    live.library.install(live.parsePackage(twin));
    live.library.save("habits", habits("Then"));
    live.library.save("twin", habits("Then"));
    return d;
  }
  it("going back to a time still takes the other one back, and says which didn't go", async () => {
    const d = await two(), { restoreAll } = await import("@utopia/device/restore");
    const file = live.backup.parseBackup(live.backup.backupText());
    live.library.save("habits", habits("Now"));
    live.library.save("twin", habits("Now"));
    const first = Object.keys(file.apps)[0]!;
    d.refuses = (k) => k === `utopia:data:${first}`;
    expect(() => restoreAll(file)).toThrow(/Nothing was saved/);
    expect([names(), twins()].flat().sort()).toEqual(["Now", "Then"]);
  }, 30_000);
  it("a reset of both that stops at the second puts the first back, as there is no Undo to offer", async () => {
    const d = await two(), { resetMany } = await import("@utopia/device/undo");
    d.refuses = (k) => k === "utopia:history:twin";
    expect(() => resetMany(["habits", "twin"])).toThrow();
    expect([names(), twins()]).toEqual([["Then"], ["Then"]]);
  }, 30_000);
});

describe("restoring a whole backup onto a store that refuses writes", () => {
  const other = { ...source, name: "Other", utopia: { ...source.utopia, id: "other" } }, added = { ...source, name: "Added", utopia: { ...source.utopia, id: "added" } };
  delete other.signature; delete added.signature;
  /** Whether what was typed is still somewhere the person can get it back from. */
  const has = (id: string, row: string) => JSON.stringify([live.library.data(id), live.library.history(id), live.library.trash().filter((t) => t.id === id)]).includes(row);
  /** The backup holds habits ("Then") and an app since removed; here habits says "Now" and there is one app the backup lacks. */
  async function setUp() {
    const d: Dev = { store: new Map() };
    cur = d; await restart();
    install();
    live.library.install(live.parsePackage(added));
    live.library.save("habits", habits("Then"));
    live.library.save("added", habits("Added"));
    const file = live.backup.parseBackup(live.backup.backupText());
    live.library.remove("added");
    live.library.install(live.parsePackage(other));
    live.library.save("habits", habits("Now"));
    live.library.save("other", habits("Mine"));
    return { d, file, before: new Map(d.store) };
  }
  for (const how of ["merge", "replace"] as const) {
    const run = async (refuses: (k: string, n: number) => boolean) => {
      const { d, file, before } = await setUp();
      d.store = new Map(before);
      let n = 0, refused = 0, said = "";
      d.refuses = (k) => { const no = refuses(k, ++n); if (no) refused++; return no; };
      try { live.backup.restoreBackup(file, how); } catch (e) { said = (e as Error).message; }
      d.refuses = undefined;
      expect([has("habits", "Now"), has("other", "Mine")], "old data").toEqual([true, true]);
      if (refused) expect(said, "the person is told").not.toBe("");
      return { n, said };
    };
    it(`${how}: every write refused`, async () => { await run(() => true); expect(names()).toEqual(["Now"]); expect(live.library.data("other")).toBeDefined(); }, 30_000);
    it(`${how}: only the apps' data refused`, async () => { await run((k) => k.startsWith("utopia:data:")); expect(live.library.data("other") ?? live.library.trash()).toBeTruthy(); }, 30_000);
    it(`${how}: storage fills up part-way, after any number of writes`, async () => {
      const { n, said } = await run(() => false);
      expect(said).toBe("");
      for (let i = 0; i < n; i++) await run((_, at) => at > i);
      for (let i = 1; i <= n; i++) await run((_, at) => at === i);
    }, 120_000);
  }
});
