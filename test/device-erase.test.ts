// @vitest-environment jsdom
// Erasing a device (ADR 0172, packages/native/erase.ts): a workspace leaves without touching Personal; the whole of Utopia leaves nothing, also when it is stopped halfway.
import { beforeEach, expect, it, vi } from "vitest";
import { Platform } from "react-native";
import { keygen, sign } from "@utopia/spec/sign";
import { library } from "@utopia/device/device";
import { eraseAll, eraseWorkspace, sealedChanges, goOnErasing } from "@utopia/native/erase";
import { registerOSIndexer } from "@utopia/sync/osSearch"; // the copy eraseAll uses: a case below resets the registry
import { managers, takeRules } from "@utopia/net/manage";
import { heldBy } from "@utopia/net/rules";
import { bolted } from "@utopia/util/floor";
import { workspaces } from "@utopia/runtime/perms";
import * as crdt from "@utopia/runtime/session/crdt";
import { lockedApp } from "@utopia/runtime/soloLock";
import { secret, setSecret } from "@utopia/net/secrets";
import { newShare, space } from "@utopia/runtime/session/shared";
import { voiceIndex } from "@utopia/device/voice";
import { glance } from "@utopia/device/glance";
import { widgetsSnapshot } from "@utopia/device/widgetNodes";
import { driver } from "@utopia/native/deviceModule"; // before a case below resets the registry, as with the indexer
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

// the phone's secrets file (vitest would take the web one), over a Keychain that can refuse or be locked
const kc = vi.hoisted(() => ({ m: new Map<string, string>(), broken: false, locked: false, scheduled: [] as unknown[], file: "../packages/net/secrets.ts", refuses: "", left: {} as Record<string, number>, db: "", idb: new Map<string, Map<string, unknown>>(), stuck: false }));
vi.mock("@utopia/net/secrets", () => import(kc.file));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItem: (k: string) => { if (kc.locked) throw new Error("User interaction is not allowed."); return kc.m.get(k) ?? null; },
  setItem: (k: string, v: string) => { if (kc.broken || kc.locked) throw new Error("Could not write the value to SecureStore"); kc.m.set(k, v); },
  deleteItemAsync: async (k: string) => { if (kc.broken || kc.locked) throw new Error("Could not delete the value"); kc.m.delete(k); },
}));
vi.mock("expo-notifications", () => ({ cancelAllScheduledNotificationsAsync: async () => undefined, dismissAllNotificationsAsync: async () => undefined, getAllScheduledNotificationsAsync: async () => kc.scheduled, getPresentedNotificationsAsync: async () => [], unregisterForNotificationsAsync: async () => { if (kc.refuses === "push messages") throw new Error("offline"); } }));
vi.mock("expo-task-manager", () => ({ defineTask: () => undefined, unregisterAllTasksAsync: async () => undefined, getRegisteredTasksAsync: async () => (kc.refuses === "background work" ? [{}] : []) }));
// the app's own native modules: each erases what it keeps and says how much is left
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null,
  requireOptionalNativeModule: (n: string) => (n === "UtopiaAr" && kc.left.UtopiaAr === undefined ? { support: async () => "ready" } : /^Utopia(Voice|Modes|Watch|Ar)$/.test(n) ? { wipe: () => kc.left[n] ?? 0, addListener: () => ({ remove: () => undefined }) } : null) }));
vi.mock("expo-sqlite", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  return { openDatabaseSync: () => { const d = new DatabaseSync(kc.db); return { execSync: (q: string) => d.exec(q), getFirstSync: (q: string) => d.prepare(q).get() ?? null, closeSync: () => d.close() }; } };
});
vi.mock("idb-keyval", () => {
  const at = (s = "default") => kc.idb.get(s) ?? (kc.idb.set(s, new Map()), kc.idb.get(s)!);
  return { createStore: (n: string) => n, keys: async (s?: string) => [...at(s).keys()], del: async (k: string, s?: string) => void (kc.stuck || at(s).delete(k)), clear: async (s?: string) => at(s).clear(), get: async (k: string, s?: string) => at(s).get(k), set: async (k: string, v: unknown, s?: string) => void at(s).set(k, v), entries: async (s?: string) => [...at(s)], setMany: async () => undefined };
});
vi.mock("expo-file-system", () => ({ Paths: { document: { list: () => [] }, cache: { list: () => [] } }, Directory: class { exists = true; constructor(_: unknown, readonly n?: string) {} list() { return this.n === "SQLite" && kc.db ? [{ name: "ExpoSQLiteStorage" }] : []; } }, File: class {} }));
vi.mock("expo-widgets", () => ({ widgetsDirectory: "w" }));
const emptied = vi.hoisted(() => ({ n: 0 }));
vi.mock("@utopia/native/widget", () => ({ emptyWidgets: async () => void emptied.n++ }));
const onPhone = () => void (Platform.OS = "ios");
const filled = () => [...kc.m].filter(([, v]) => v).map(([k]) => k).sort();
/** A locked app, a removed one with its parked key, and two secrets. */
const locked = () => {
  const k = "a".repeat(64);
  kc.m.set("utopia.lock.diary", k).set("utopia.lock.trash.5", k);
  localStorage.setItem("utopia:locks", JSON.stringify({ diary: {} }));
  localStorage.setItem("utopia:trash", JSON.stringify([{ at: 5, id: "old" }]));
  setSecret("key", "a-test-value"); setSecret("watch", "a-test-pairing");
};

const pkg = (id: string) => ({ name: id, description: "", utopia: { v: 1, id, lists: { rows: { title: "text" } } }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
const all = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).sort().map((k) => [k, localStorage.getItem(k)!]));
const ws = (id: string, apps: string[]) => workspaces.set({ id, owner: "o", groups: {}, people: {}, devices: {}, apps } as never);
const json = (k: string, f: (v: any) => unknown) => localStorage.setItem(k, JSON.stringify(f(JSON.parse(localStorage.getItem(k) ?? "null"))));
/** The keys that hold rows of several apps, with one row of `id` in each. */
const rows = (id: string) => {
  for (const k of ["uselog", "permaudit", "connlog", "egress", "inbox", "typed"]) json(`utopia:${k}`, (v) => [...(v ?? []), { app: id, at: 1, title: `of ${id}` }]);
  for (const k of ["usage", "openedAt", "icons", "wat"]) json(`utopia:${k}`, (v) => ({ ...v, [id]: { n: 1 } }));
  for (const k of ["pinned", "archived"]) json(`utopia:${k}`, (v) => [...(v ?? []), id]);
  json("utopia:runAsked", (v) => [...(v ?? []), `${id}/up`]);
  json("utopia:folders", (v) => (v ? [{ ...v[0], apps: [...v[0].apps, id] }] : [{ id: "f", name: "till", apps: [id] }])); // a folder of the person's own that happens to be named like the app
  json("utopia:connApps", (v) => ({ mail: [...(v?.mail ?? []), id] }));
};
const add = (id: string) => { library.install(pkg(id)); library.grant(id); library.save(id, { rows: [{ id: "a", title: `private to ${id}` }] }); library.save(id, { rows: [{ id: "a", title: `changed in ${id}` }] }); rows(id); };
beforeEach(() => { localStorage.clear(); kc.m.clear(); kc.broken = kc.locked = false; kc.scheduled = []; kc.refuses = kc.db = ""; kc.left = {}; kc.idb.clear(); kc.stuck = false; Platform.OS = "web"; });

it("both versions of a conflict in a workspace's app go with it, open or settled; the person's own conflict stays", async () => {
  add("diary"); add("till"); ws("shop", ["till"]); const owner = keygen();
  expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: 1, group: "g", name: "G", limits: { scope: "workspace" as const } }, owner.secret), owner.key, "me")).toBe("");
  const other = (id: string, title: string) => library.keepBoth(crdt.differ({ data: { [id]: library.data(id) } } as never, { data: { [id]: { rows: [{ id: "a", title }] } } } as never));
  other("till", "secret price one"); library.settle(library.conflicts().find((c) => c.app === "till")!.id!, "keep");
  other("till", "secret price two"); other("diary", "mine, other version");
  expect(JSON.stringify(all())).toMatch(/secret price one[^]*secret price two|secret price two[^]*secret price one/); // control
  expect(await eraseWorkspace("shop")).toEqual([]);
  expect(JSON.stringify(all())).not.toMatch(/secret price/); expect(library.conflicts().map((c) => c.app)).toEqual(["diary"]);
  expect(JSON.stringify(library.conflicts())).toContain("mine, other version");
  add("till"); other("till", "secret price two"); expect(library.conflicts().filter((c) => c.app === "till" && !c.done), "joined again, the same question is asked again").toHaveLength(1);
});
it("no room for the note that keeps its apps out of the person's own sync: the erase says it isn't finished, stays managed, and the next start finishes it", async () => {
  add("diary"); add("till"); ws("shop", ["till"]); const owner = keygen(), set = Storage.prototype.setItem;
  expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: 1, group: "g", name: "G", limits: { scope: "workspace" as const } }, owner.secret), owner.key, "me")).toBe("");
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) { if (k === "utopia:stayOut") throw new Error("quota"); set.call(this, k, v); });
  expect(await eraseWorkspace("shop")).toEqual(["utopia:stayOut"]); expect(library.get("till")).toBeFalsy(); expect(managers()).toHaveLength(1); expect(localStorage.getItem("utopia:erasing:shop")).toBeTruthy();
  full.mockRestore(); await goOnErasing(); expect(managers()).toEqual([]); expect(localStorage.getItem("utopia:erasing:shop")).toBeNull(); expect(localStorage.getItem("utopia:stayOut")).toContain('"shop"'); expect(library.get("diary")).toBeTruthy();
});
it("a managed workspace goes; Personal beside it is the same, byte for byte", async () => {
  add("diary"); add("shared"); library.install(pkg("old")); library.remove("old");
  ws("home", ["shared"]);
  const before = all(), owner = keygen();
  expect(Object.keys(before).length).toBeGreaterThan(18);
  add("till"); add("stock");
  ws("shop", ["till", "stock", "shared"]);
  localStorage.setItem("utopia:packs:till", "[]");
  localStorage.setItem("utopia:solo", "till");
  expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: 1, group: "g", name: "G", limits: { scope: "all" as const, deny: ["camera"] } }, owner.secret), owner.key, "me")).toBe("");
  expect(await eraseWorkspace("shop")).toEqual([]);
  const { "utopia:wsLeft": left, "utopia:stayOut": out, ...after } = all();
  expect(after).toEqual(before); expect(out, "what keeps its apps out of the person's own sync: hashes, no names").toMatch(/^{"shop":{"apps":\[("[0-9a-f]{64}",?){2}\]}}$/);
  expect([left, managers()]).toEqual(['["shop"]', []]);
  expect(JSON.stringify(after)).not.toMatch(/of till|private to till|stock/);
});

it("the whole of Utopia: nothing is left, keys go first", async () => {
  add("diary"); setSecret("key", "a-test-value");
  expect(await eraseAll({ by: "Asha's phone", at: 1 })).toEqual([]);
  expect(Object.keys(all()).filter((k) => k.startsWith("utopia")).sort()).toEqual(["utopia:erased", "utopia:wiped"]); // the mark the "Erased" screen stands on, and the one that stops an open tab from saving again (acf3709b7)
  expect([secret("key"), heldBy(), library.ids()]).toEqual(["", null, []]);
});

it("over data newer than the code the whole of Utopia still erases, through the store's bolt", async () => {
  add("diary"); setSecret("key", "a-test-value");
  const store = globalThis.localStorage, set = store.setItem.bind(store);
  set("utopia:floor", "99");
  vi.stubGlobal("localStorage", { get length() { return store.length; }, key: (i: number) => store.key(i), getItem: (k: string) => store.getItem(k), removeItem: (k: string) => store.removeItem(k), clear: () => store.clear(), setItem: (k: string, v: string) => { if (!bolted(k)) set(k, v); } });
  expect(await eraseAll({ by: "Asha's phone", at: 1 })).toEqual([]);
  expect(Object.keys(all()).filter((k) => k.startsWith("utopia")).sort()).toEqual(["utopia:erased", "utopia:wiped"]);
  expect([secret("key"), heldBy(), library.ids()]).toEqual(["", null, []]);
  vi.unstubAllGlobals();
});

it("the keys of shares stay in memory only while they are in use here: not after a move, the end or an erase", async () => {
  const c = newShare("https://relay.example.test", "diary"), next = { ...c, code: `${c.code}x` }, key = space(c.code);
  library.setShare("diary", c);
  expect(space(c.code)).toBe(key); // in use: derived once
  library.setShare("diary", next); expect(space(c.code)).not.toBe(key);
  const moved = space(next.code);
  library.setShare("diary", null); expect(space(next.code)).not.toBe(moved);
  const last = space(c.code);
  expect(await eraseAll({ by: "Asha's phone", at: 1 })).toEqual([]);
  expect(space(c.code)).not.toBe(last);
});

it("stopped halfway it stays locked, shows nothing and goes on", async () => {
  add("diary");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined), did: string[] = [];
  const place = (name: string, fails = false) => ({ name, erase: () => { did.push(name); if (fails) throw new Error("busy"); }, left: () => 0 });
  expect(await eraseAll({ by: "Asha's phone", at: 1 }, [place("keys"), place("files", true), place("data")])).toEqual(["files"]);
  expect([did, lockedApp(), heldBy()]).toEqual([["keys", "files", "data"], "sys-held", { by: "Asha's phone", at: 1, erase: true }]);
  expect(await eraseAll()).toEqual([]);
  expect(lockedApp()).toBeNull();
  warn.mockRestore();
});

it("a phone's Keychain holds nothing after it: the app locks too, and the copy forgetting a lock makes", async () => {
  onPhone(); add("diary"); locked();
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect([filled(), heldBy()]).toEqual([[], null]);
});

it.each(["broken", "locked"] as const)("a Keychain that is %s is not \"erased\": it stays held and finishes at a later start, lock keys and all", async (how) => {
  onPhone(); add("diary"); locked();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  kc[how] = true;
  expect(await eraseAll({ by: "Asha", at: 1 })).toContain("keys");
  expect(heldBy()?.erase).toBe(true);
  kc[how] = false;
  expect(await eraseAll()).toEqual([]);
  expect([filled(), heldBy()]).toEqual([[], null]);
  warn.mockRestore();
});

it("a workspace takes its apps' lock keys with it, and nobody else's", async () => {
  onPhone(); add("diary"); add("till");
  ws("shop", ["till"]);
  kc.m.set("utopia.lock.till", "b".repeat(64)).set("utopia.lock.diary", "c".repeat(64));
  localStorage.setItem("utopia:locks", JSON.stringify({ till: {}, diary: {} }));
  expect(await eraseWorkspace("shop")).toEqual([]);
  expect(filled()).toEqual(["utopia.lock.diary"]);
  expect(Object.keys(JSON.parse(localStorage.getItem("utopia:locks")!))).toEqual(["diary"]);
});

it("a reminder that is still set is not \"erased\"", async () => {
  onPhone(); kc.scheduled = [{}];
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual(["reminders"]);
});

it("the sealed packet of unsent changes stays, is counted apart, and is not a thing left over", async () => {
  add("diary");
  localStorage.setItem("utopia:packet", JSON.stringify({ relay: "r", place: "p", packet: "x", changes: 12 }));
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect(Object.keys(all()).filter((k) => k.startsWith("utopia")).sort()).toEqual(["utopia:erased", "utopia:packet", "utopia:wiped"]);
  expect(sealedChanges()).toBe(12);
});

it("files another app shared to Utopia go too", async () => {
  const names = new Set(["shared-files", "utopia-abc123", "utopia.media"]);
  vi.stubGlobal("caches", { keys: async () => [...names], delete: async (n: string) => names.delete(n) });
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect([...names]).toEqual(["utopia-abc123"]); // the page's own files, kept so the erased device still opens
  vi.unstubAllGlobals();
});

it("a phone's Keychain has no entry left, not even a blank one: a name would say which apps were locked", async () => {
  onPhone(); add("diary"); locked();
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect([...kc.m.keys()]).toEqual([]);
});

it("an Android build that can't register for push has nothing to sign off: erased, though the sign-off call refuses", async () => {
  Platform.OS = "android"; add("diary");
  kc.refuses = "push messages"; // as on a build without Firebase
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([]);
});

it.each(["push messages", "background work", "voice and car", "modes", "room maps", "watch", "reminders"])("when only %s refuses, that is the one thing named", async (what) => {
  Platform.OS = "ios"; add("diary");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const module = ({ "voice and car": "UtopiaVoice", modes: "UtopiaModes", "room maps": "UtopiaAr", watch: "UtopiaWatch" } as Record<string, string>)[what];
  kc.left = { UtopiaVoice: 0, UtopiaModes: 0, UtopiaWatch: 0 };
  kc.refuses = what;
  if (module) kc.left[module] = 1;
  if (what === "reminders") kc.scheduled = [{}];
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([what]);
  expect(heldBy()?.erase).toBe(true);
  kc.refuses = ""; kc.scheduled = []; kc.left = { UtopiaVoice: 0, UtopiaModes: 0, UtopiaWatch: 0 };
  expect(await eraseAll()).toEqual([]); // the watch answered, the rest went: now it is done
  warn.mockRestore();
});

it("what was removed can't be read out of the database file afterwards", async () => {
  const [{ DatabaseSync }, fs, os] = await Promise.all([import("node:sqlite"), import("node:fs"), import("node:os")]);
  const dir = fs.mkdtempSync(`${os.tmpdir()}/erase-`);
  kc.db = `${dir}/db`;
  const d = new DatabaseSync(kc.db);
  d.exec("PRAGMA journal_mode=WAL; CREATE TABLE s(k TEXT, v TEXT)");
  d.prepare("INSERT INTO s VALUES ('utopia:data:diary', ?)").run("zanzibar ".repeat(2000));
  d.exec("DELETE FROM s"); // as removing the key does
  const bytes = () => ["", "-wal", "-journal"].map((x) => (fs.existsSync(kc.db + x) ? fs.readFileSync(kc.db + x, "latin1") : "")).join("");
  expect(bytes()).toContain("zanzibar");
  onPhone();
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect(bytes()).not.toContain("zanzibar");
  d.close();
  fs.rmSync(dir, { recursive: true });
});

it("a Mac forgets the picked folder's permission and leaves every file in it", async () => {
  const folder = { chosen: true, files: ["Holiday.txt", "utopia-diary.json"] }, did: string[] = [];
  vi.stubGlobal("utopiaMac", { call: async (op: string) => {
    did.push(op);
    if (op === "ping") return { version: "1", ops: ["folderForget", "folderList"] };
    if (op === "folderForget") return (folder.chosen = false), true;
    if (op === "folderList") { if (!folder.chosen) throw new Error("folder:none"); return folder.files; }
  } });
  vi.resetModules(); // the bridge is asked for once a launch
  expect(await (await import("@utopia/native/erase")).eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect([folder, did.filter((o) => o.startsWith("folder"))]).toEqual([{ chosen: false, files: ["Holiday.txt", "utopia-diary.json"] }, ["folderForget", "folderList"]]);
  vi.unstubAllGlobals();
});

it("a browser's databases are read back: empty but for the sealed packet", async () => {
  vi.stubGlobal("indexedDB", {});
  kc.idb.set("utopia", new Map<string, unknown>([["utopia:data:diary", "private"], ["utopia:packet", "sealed"]])).set("default", new Map([["utopia:folder", {}]]));
  kc.stuck = true;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual(["browser database"]);
  kc.stuck = false;
  expect(await eraseAll()).toEqual([]);
  expect([...kc.idb.get("utopia")!.keys(), ...kc.idb.get("default")!.keys()]).toEqual(["utopia:packet"]);
  warn.mockRestore();
  vi.unstubAllGlobals();
});

it("stopped halfway, widgets, voice and the glance show nothing of the old; nor after it is done", async () => {
  add("diary");
  const shown = () => JSON.stringify([voiceIndex(), glance(), widgetsSnapshot()]);
  expect(shown()).toContain("diary");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  await eraseAll({ by: "Asha", at: 1 }, [{ name: "files", erase: () => { throw new Error("killed"); }, left: () => 0 }]); // the data is all still there
  expect(shown()).not.toMatch(/diary/);
  expect(await eraseAll()).toEqual([]);
  expect(shown()).not.toMatch(/diary/);
  warn.mockRestore();
});

it("a place that never answers is named, and the places after it are still erased", async () => {
  vi.useFakeTimers();
  try {
    localStorage.setItem("utopia:data:diary", "{}");
    const done = eraseAll({ by: "Asha", at: 1 }, [{ name: "search", erase: () => new Promise(() => undefined), left: () => 0 }, { name: "saved data", erase: () => localStorage.removeItem("utopia:data:diary"), left: () => 0 }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await Promise.race([done, Promise.resolve("still waiting")])).toEqual(["search"]);
    expect([localStorage.getItem("utopia:data:diary"), heldBy()?.erase]).toEqual([null, true]);
    expect(localStorage.getItem("utopia:erased")).toBeNull();
    expect(await eraseAll(undefined, [{ name: "search", erase: async () => undefined, left: () => 0 }])).toEqual([]); // the next try: the delete answers
    expect([localStorage.getItem("utopia:erased"), heldBy()]).toEqual(["1", null]);
  } finally { vi.useRealTimers(); }
});

it.each([
  ["was on and the system doesn't answer: erased, and only \"still to do\" is kept", '{"on":["diary"],"held":"abc"}', false, '{"on":[],"held":"?"}'],
  ["was on and the system answers: nothing is kept", '{"on":["diary"],"held":"abc"}', true, null],
  ["was never on: nothing is kept, answer or not", null, false, null],
])("phone search %s", async (_, record, answers, after) => {
  registerOSIndexer({ set: async () => { if (!answers) throw new Error("no answer"); } });
  Platform.OS = "ios"; add("diary");
  if (record) localStorage.setItem("utopia:phonefind", record);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect(localStorage.getItem("utopia:phonefind")).toBe(after);
  warn.mockRestore(); registerOSIndexer(null);
});

it("the home-screen widgets are handed empty content", async () => {
  const before = emptied.n;
  expect(await (await import("@utopia/native/erase")).eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect(emptied.n).toBeGreaterThan(before);
});

// Each locked app's own random name (applock.ts writer) lies beside its key: also a removed app's, which only its ring entry still names.
it("the locked apps' random names go with their keys: a full erase, and a workspace's", async () => {
  onPhone(); add("diary"); add("till");
  ws("shop", ["till"]);
  const names = (...ids: string[]) => ids.forEach((id) => kc.m.set(`utopia.lock.${id}.writer`, "d".repeat(64)));
  names("diary", "till", "old");
  localStorage.setItem("utopia:locks", JSON.stringify({ till: {}, diary: {}, "old#0a": {} }));
  expect(await eraseWorkspace("shop")).toEqual([]);
  expect(filled()).toEqual(["utopia.lock.diary.writer", "utopia.lock.old.writer"]);
  expect(await eraseAll({ by: "Asha", at: 1 })).toEqual([]);
  expect(filled()).toEqual([]);
});

it("files that only a removed workplace app or an open question names go with the workspace; one a personal app uses too stays", async () => {
  const f = (app: string, c: string) => `f-${app}-${c.repeat(16)}.jpg`, trashed = f("till", "a"), asked = f("stock", "b"), shared = f("till", "c"), own = f("diary", "d");
  const files = new Set([trashed, asked, shared, own]), name = (r: unknown) => decodeURIComponent(String(r).split("/__media/").pop()!);
  vi.stubGlobal("caches", { keys: async () => [], open: async () => ({ match: async (r: unknown) => (files.has(name(r)) ? new Response("x") : undefined), delete: async (r: unknown) => files.delete(name(r)) }) });
  const has = (...n: string[]) => ({ rows: n.map((x, i) => ({ id: `r${i}`, title: `media:${x}` })) });
  add("diary"); add("till"); add("stock"); ws("shop", ["till", "stock"]);
  library.save("till", has(trashed, shared)); library.save("diary", has(shared, own));
  library.remove("till");
  // only a managed device is erased this way, and there a question lies in the app's own file. One from before the managing lies in the person's own sync with their own copy of the app, and stays with it
  { const { takeRules } = await import("@utopia/net/manage"), { keygen, sign } = await import("@utopia/spec/sign"), o = keygen(); expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till", "stock"], by: "Asha", to: "me", n: 1, group: "g", name: "Staff", limits: { scope: "workspace" as const } }, o.secret), o.key, "me")).toBe(""); }
  library.keepBoth(crdt.differ({ data: { stock: library.data("stock") } } as never, { data: { stock: { rows: [{ id: "a", title: `media:${asked}` }] } } } as never));
  localStorage.setItem("utopia:lockHeld", JSON.stringify({ till: "v1", diary: "v2" }));
  expect(JSON.stringify(library.trash())).toContain(trashed); expect(JSON.stringify(library.conflicts())).toContain(asked); // control: named there
  expect(JSON.stringify([library.data("stock"), library.history("stock")])).not.toContain(asked); // and nowhere else
  expect(await eraseWorkspace("shop")).toEqual([]);
  expect([...files].sort()).toEqual([own, shared].sort());
  expect(library.trash()).toEqual([]);
  expect(JSON.parse(localStorage.getItem("utopia:lockHeld")!)).toEqual({ diary: "v2" });
});

it("a full erase drops what says which groups this phone has asked, and isn't done while one is left", async () => {
  onPhone(); const was = driver.device, marks = new Set(["shop"]); let stuck = true; kc.m.set("utopia.asked", "a".repeat(32));
  driver.device = () => ({ alarmIds: async () => [], wipe: () => { if (!stuck) marks.clear(); return marks.size; } }) as never;
  try {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await eraseAll()).toEqual(["files"]); expect(heldBy()?.erase).toBe(true);
    stuck = false; expect(await eraseAll()).toEqual([]); expect([marks.size, kc.m.has("utopia.asked")]).toEqual([0, false]); // its number too
    warn.mockRestore();
  } finally { driver.device = was; }
});

it("what the person already had before the managing began is theirs: their copy's open question and its picture stay after an erase", async () => {
  const pic = `f-stock-${"b".repeat(16)}.jpg`, files = new Set([pic]), name = (r: unknown) => decodeURIComponent(String(r).split("/__media/").pop()!);
  vi.stubGlobal("caches", { keys: async () => [], open: async () => ({ match: async (r: unknown) => (files.has(name(r)) ? new Response("x") : undefined), delete: async (r: unknown) => files.delete(name(r)) }) });
  add("stock"); ws("shop", ["stock"]);
  library.keepBoth(crdt.differ({ data: { stock: library.data("stock") } } as never, { data: { stock: { rows: [{ id: "a", title: `media:${pic}` }] } } } as never));
  const { takeRules } = await import("@utopia/net/manage"), { keygen, sign } = await import("@utopia/spec/sign"), o = keygen();
  expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["stock"], by: "Asha", to: "me", n: 1, group: "g", name: "Staff", limits: { scope: "workspace" as const } }, o.secret), o.key, "me")).toBe("");
  expect(await eraseWorkspace("shop")).toEqual([]);
  expect([library.get("stock"), [...files]]).toEqual([null, [pic]]);
  expect(JSON.stringify(library.allConflicts())).toContain(pic);
});
