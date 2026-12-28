// Two people change the same thing in a shared app: both versions are kept, it is asked once, and the answer takes effect on every device (416, 418).
// Four devices that share no memory: a copy of the whole library each.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { byRecord } from "@utopia/sync/conflicts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { shareText } from "@utopia/runtime/session/shared";
import { devId, identify } from "@utopia/runtime/session/crdt";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));

type Ver = "new" | "all"; // "all": with every switch on (switches.json), for a hand-over
type Dev = { name: string; who: 0 | 1; disk: Map<string, string>; keys: Map<string, string>; lib: any; ver: Ver; me?: string; /** the person's own folder, when that is how their devices sync */ folder?: object; /** how far its clock is off */ skew?: number };
type Own = boolean | "folder";
/** Whose ids sort later: where two texts are equally old, that decides which one stands. Not set: ids by chance, as in life. */
let later: keyof typeof PLACES | undefined;
const PLACES = { "Asha's": [2, 3, 0, 1], "Ben's": [0, 1, 2, 3], "Asha's phone's, then her tablet's": [3, 2, 1, 0] }; // of NAMES, each one's place among the sorted ids
const LATER = ["Asha's", "Ben's"] as const, NAMES = ["Asha's phone", "Asha's tablet", "Ben's phone", "Ben's tablet"], SORTED = ["one", "two", "three", "four"].map((id) => (identify(id, ""), [devId(), id] as const)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, id]) => id);
Object.assign(globalThis, { idNow: () => later && SORTED[PLACES[later][NAMES.indexOf(turn.getStore()!.name)]!] });
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage and its own clock, never the next device's.
const turn = new AsyncLocalStorage<Dev>(), nobody = { disk: new Map<string, string>(), keys: new Map<string, string>(), folder: undefined }, cur = (): Pick<Dev, "disk" | "keys" | "folder"> => turn.getStore() ?? nobody;
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur().keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur().keys.set(n, v) : cur().keys.delete(n)) }));
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => cur().folder ?? null }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur().disk.get(k) ?? null, setItem: (k: string, v: string) => void cur().disk.set(k, String(v)), removeItem: (k: string) => void cur().disk.delete(k), key: (i: number) => [...cur().disk.keys()][i] ?? null, get length() { return cur().disk.size; } } });

// ---- a copy of the whole library per device: devices share no memory
const TOP = resolve(import.meta.dirname, "../..");
// The screens' files come through Metro's require.context: here, from their folder. Nothing else is asked for.
Object.assign(globalThis, { contextOf: (dir: string, _deep: boolean, name: RegExp) => { const at = dir.endsWith("apps/system") ? join(TOP, "apps/system") : "", keys = at ? readdirSync(at).filter((f) => name.test(f)).map((f) => `./${f}`) : []; return Object.assign((k: string) => JSON.parse(readFileSync(join(at, k), "utf8")) as unknown, { keys: () => keys }); } });
const OURS = ["@utopia/net/secrets", "@utopia/sync/store", "@utopia/sync/storage", "@utopia/ai/here"];
// The bundles never pass through vite: esbuild's CommonJS text is compiled here once and run again for each copy. Through vite the main process kept a
// transformed module with its source map for every copy of every file, and ran out of heap. Only what a bundle leaves out is imported, so mocks and aliases apply;
// one that Node cannot load (a phone's native module, reached only lazily) throws when the bundle asks for it, not before.
const made: Partial<Record<Ver, (require: (id: string) => unknown, module: { exports: any }) => void>> = {}, outside = new Map<string, object>();
async function bundle(src: string, name: Ver, also = "") {
  const built = await build({
    stdin: { contents: `export * from "./packages/device/device";\nexport * as applock from "./packages/sync/applock";\n${also}`, resolveDir: src, loader: "ts" }, write: false, metafile: true, bundle: true, format: "cjs", supported: { "dynamic-import": false }, platform: "neutral", mainFields: ["module", "main"], logLevel: "error", jsx: "automatic", define: { "require.context": "contextOf" },
    alias: { "@utopia": join(src, "packages"), "@": join(src, "src") }, loader: { ".png": "dataurl", ".ttf": "empty", ".html": "text" },
    plugins: [{ name: "ours", setup(b) {
      b.onResolve({ filter: /^[^./]/ }, (a) => ((a.path.startsWith("@utopia/") && !OURS.includes(a.path)) || a.path.startsWith("@/") || a.kind === "entry-point" ? undefined : { path: a.path, external: true }));
      if (name === "all") b.onLoad({ filter: /util\/switches\.json$/ }, () => ({ contents: '{ "erase": true, "managed": true, "workspaceShareAndHandOver": true }', loader: "json" }));
      b.onLoad({ filter: /packages\/device\/device\.ts$/ }, (a) => ({ contents: `${readFileSync(a.path, "utf8").replace("(id = newId(12))", "(id = (globalThis as any).idNow() || newId(12))")}\nexport const begins = () => void (isNamed = false);`, loader: "ts" }));
      b.onLoad({ filter: /strings\/words\/\w+\.json$/ }, () => ({ contents: "{}", loader: "json" }));
    } }],
  });
  for (const id of new Set(Object.values(built.metafile.outputs).flatMap((o) => o.imports).filter((i) => i.external).map((i) => i.path))) {
    if (outside.has(id)) continue;
    const real = await import(/* @vite-ignore */ id).catch((e: unknown) => ({ failed: e }));
    outside.set(id, "failed" in real ? real : Object.defineProperties({ __esModule: true }, Object.fromEntries(Object.getOwnPropertyNames(real).filter((k) => k !== "__esModule").map((k) => [k, { enumerable: true, get: () => real[k] }]))));
  }
  made[name] = new Function("require", "module", `"use strict";\n${built.outputFiles[0]!.text}`) as NonNullable<(typeof made)[Ver]>;
}
/** Copies in turn, three per device and version: each costs some 40 MB for good, so one is used again for a later device, and takes that one's name from its storage (`begins`), as an app does that starts. A device put back gets one whose memory knows nothing of this life. */
const shelf: Record<string, any[]> = {}, nth: Record<string, number> = {};
const fresh = async (v: Ver, slot: number) => { const key = `${v}${slot}`, n = (nth[key] = ((nth[key] ?? -1) + 1) % 3), had = (shelf[key] ??= []), lib = (had[n] ??= copy(v)); lib.begins(); return lib; };
const copy = (v: Ver) => { const m = { exports: {} as any }; made[v]!((id) => { const x = outside.get(id)!; if ("failed" in x) throw x.failed; return x; }, m); m.exports.library.syncSoon = () => undefined; return m.exports; };

let relay = "", server: { close(): void } | undefined, habits: any;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-answers-")); process.env.RELAY_RATE = "1000000";
  const { relay: r } = await import("../../scripts/relay.mts" as string);
  (r as unknown as import("node:http").Server).keepAliveTimeout = 0;
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok)); relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
  for (const v of ["new", "all"] as const) await bundle(TOP, v, 'export { conflict, conflicts } from "./src/shell/sys/conflicts";\nexport { common } from "./src/shell/sys/kit";\nexport { AppRuntime } from "./packages/runtime/runtime";\nexport { parsePackage } from "./packages/runtime/package";\nexport * as ws from "./packages/device/workspace";\nexport * as team from "./packages/device/workspaceShare";\n');
  habits = (await import("@utopia/runtime/package")).parsePackage(JSON.parse(readFileSync(join(TOP, "apps/habits.utopia.json"), "utf8")));
}, 240_000);
afterAll(() => { server?.close(); vi.useRealTimers(); });

/** What a device's own library copy offers, each call made as that device. */
const ownedBy = (d: Dev, x: object): any => new Proxy(x, { get(o, k) {
  const v = Reflect.get(o, k) as unknown;
  if (typeof v === "function") return new Proxy(v, { apply: (f, _this, a) => turn.run(d, () => Reflect.apply(f, o, a)), construct: (f, a) => turn.run(d, () => Reflect.construct(f, a) as object) });
  return v && typeof v === "object" ? ownedBy(d, v) : v;
} });
const APP = "habits"; let ver: Ver = "new", /** the app is one of a shared workspace's, not shared by itself */ family = false, T = 1_800_000_000_000, life = 0;
vi.setConfig({ testTimeout: 300_000 });
type Row = { id: string; name: string };
/** A folder two devices of one person both see. */
const folderOf = () => { const files = new Map<string, string>(); return { name: "own", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void files.delete(n), url: async () => "" }; };
/** `third`: the fourth device is a third person's, not Ben's tablet. */
async function people(own: Own = true, third = false) {
  vi.useFakeTimers({ toFake: ["Date"], now: (T += 9e8) }); const tag = `${process.pid}-${++life}`;
  const D = await Promise.all((["Asha's phone", "Asha's tablet", "Ben's phone", "Ben's tablet"] as const).map(async (name, k): Promise<Dev> => ({ name, who: (k >> 1) as 0 | 1, disk: new Map(), keys: new Map(), lib: await fresh(ver, k), ver }))), [A, A2, B, B2] = D as [Dev, Dev, Dev, Dev];
  Date.now = () => T + (turn.getStore()?.skew ?? 0); const on = (d: Dev) => { vi.setSystemTime((T += 1000) + (d.skew ?? 0)); return ownedBy(d, d.lib.library); }, rows = (d: Dev) => ((on(d).data(APP)?.habits ?? []) as Row[]);
  const beat = async (...ds: Dev[]) => { for (const d of ds) { T += 20_000; const l = on(d); await l.sync().catch(() => undefined); } };
  const folders = [folderOf(), folderOf(), folderOf()], whose = (d: Dev) => (third && d === B2 ? 2 : d.who), begin = (how: Own, ...ds: Dev[]) => { for (const d of ds) if (how) { on(d).setSync({ relay: how === "folder" ? "" : relay, code: `${["asha", "ben", "cem"][whose(d)]}-${tag}-one-device-out` }); if (how === "folder") d.folder = folders[whose(d)]; } };
  begin(own, ...D);
  on(A).install(habits); on(A).save(APP, { habits: [{ id: "one", name: "one" }, { id: "two", name: "two" }] }); let shared = APP;
  if (family) await turn.run(A, async () => { const { ws, team } = A.lib, id = ws.create("Family"); shared = team.indexId(id); ws.assign(id, APP, true); await team.share(id, relay); }); else await on(A).share(APP, relay, "Asha");
  if (family) await beat(A); const text = shareText(on(A).shareOf(shared));
  for (const d of [A2, B, B2]) { await on(d).join(text, d.name); d.me = on(d).shareOf(shared).me; await beat(A); await on(A).admit(shared, d.me, "editor"); if (family) await beat(A, d, d); else await on(d).syncShared(APP); }
  await beat(...D, ...D);
  expect(D.flatMap((d) => on(d).conflicts()), "nothing is asked at the start").toEqual([]); expect(D.map((d) => rows(d).length), "everybody has the app").toEqual([2, 2, 2, 2]);
  return { A, A2, B, B2, D, on, rows, beat, begin, shared };
}
type Ask = { id: string; path: string; row?: string; other?: unknown; keep?: unknown; gone?: boolean; keepGone?: boolean; done?: { pick: string } };
/** One way the devices are set up, with every case for it: each has a file of its own (share-answers-*.test.ts), so that they run side by side. */
export const shareAnswers = (mode: string, own: Own, inFamily: boolean) => describe(mode, () => {
  beforeAll(() => { if (inFamily) [ver, family] = ["all", true]; }); afterAll(() => { [ver, family] = ["new", false]; });
  afterEach(() => { later = undefined; });
  const start = async (third = false) => {
    const p = await people(own, third), { D, on, rows, beat } = p;
    return { ...p,
      set: (d: Dev, id: string, name: string) => { T += 1000; on(d).save(APP, { habits: rows(d).map((r) => (r.id === id ? { id, name } : r)) }); },
      drop: (d: Dev, id: string) => { T += 1000; on(d).save(APP, { habits: rows(d).filter((r) => r.id !== id) }); },
      seen: () => D.map((d) => rows(d).map((r) => `${r.id}:${r.name}`).sort().join(" ")),
      all: (d: Dev) => on(d).conflicts() as Ask[], open: (d: Dev) => (on(d).conflicts() as Ask[]).filter((c) => !c.done),
      /** As a person does it: the question's own screen, and the action behind its button. */
      settle: (d: Dev, how: "keep" | "other") => turn.run(d, async () => {
        T += 1000; on(d); const q = (d.lib.library.conflicts() as Ask[]).find((c) => !c.done); if (!q) throw new Error("nothing is asked");
        const { conflicts, conflict, common, AppRuntime, parsePackage } = d.lib, list = conflicts.state({}), at = { id: q.id };
        expect(list.open.length).toBeGreaterThan(0);
        const state = () => conflict.state(at), errors: string[] = [];
        expect(state().missing).toEqual([]); // the question opens
        if (q.row) expect(state().vwide.concat(state().vnarrow)).toHaveLength(1);
        if (q.row && !q.keepGone && !q.gone) { const f = [...state().fwide, ...state().fnarrow]; expect(f.map((x: { keep: string }) => x.keep.replace(/\*/g, ""))).toEqual([(d.lib.library.data(APP).habits as Row[]).find((r) => r.id === q.path.split("/").at(-2))!.name]); } // "In use now" is what the app shows
        const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync(join(TOP, "apps/system/conflict.utopia.json"), "utf8")), true), undefined, { sys: () => ({ ...common(), conflict: state() }), native: async (k: string, a: object) => { const out = await conflict.ops[k.split(".")[2]!](a ?? {}, at); if (JSON.stringify(out ?? []) !== "[]") errors.push(JSON.stringify(out)); return out; } });
        await rt.onAction({ action: { name: how, context: {} } });
        if (errors.length) throw new Error(errors.join());
      }),
      told: (d: Dev) => on(d).inbox().filter((x: { title: string }) => /Two devices changed/.test(x.title)).length as number,
      rounds: async (n: number) => { for (let i = 0; i < n; i++) await beat(...D); },
    };
  };
  type P = Awaited<ReturnType<typeof start>>;
  const four = (s: string) => [s, s, s, s];
  /** Both change "one" before either hears of the other; Ben's is the later. */
  const clash = async (p: P) => { p.set(p.A, "one", "hers"); p.set(p.B, "one", "his"); await p.rounds(3); };

  // What a lock takes out of the person's own store is marked "in the sealed data", never "deleted" (424). The share must not take such a mark for a delete, nor lose a real one behind it (411).
  describe("the app was locked on one device meanwhile", () => {
    const door = async (p: P, d: Dev, on: boolean) => {
      T += 1000; const l = p.on(d); expect(await l.setLock(APP, on)).toBe(true); expect(ownedBy(d, d.lib).applock.isLocked(APP)).toBe(on);
      if (on && ownedBy(d, d.lib).applock.isShut(APP)) expect(await ownedBy(d, d.lib).applock.unlock(APP, "Habits")).toBe(true);
    };
    it("locked and unlocked again: every entry is still there, for both people", async () => {
      const p = await start(); await door(p, p.A, true); await p.rounds(2); await door(p, p.A, false); await p.rounds(4);
      expect(p.seen()).toEqual(four("one:one two:two"));
    });
    it.each([true, false])("an entry deleted under the lock is gone for everybody once the lock is off, and stays gone (rounds while it was locked: %s)", async (between) => {
      const p = await start(); await door(p, p.A, true); p.drop(p.A, "one");
      if (between) await p.rounds(2);
      await door(p, p.A, false); await p.rounds(4);
      expect(p.seen()).toEqual(four("two:two")); expect(p.D.map((d) => p.open(d).map((c) => c.path))).toEqual([[], [], [], []]);
      p.set(p.B, "two", "2b"); await p.rounds(3); expect(p.seen()).toEqual(four("two:2b"));
    });
    it.each([true, false])("nothing was changed under the lock, somebody else changed an entry meanwhile: their text stands or is asked about, and is never lost (rounds while it was locked: %s)", async (between) => {
      const p = await start(); await door(p, p.A, true); p.set(p.B, "one", "his");
      if (between) await p.rounds(2);
      await door(p, p.A, false); await p.rounds(4);
      expect(new Set(p.seen()).size).toBe(1);
      for (const d of p.D) expect(p.seen()[0] === "one:his two:two" || JSON.stringify(p.open(d)).includes("his")).toBe(true);
    });
    // The unlock stamps every row anew in the own store: that is no edit for the share.
    it.each([true, false])(`nothing was changed under the lock, somebody else changed an entry meanwhile: their text stands everywhere and nothing is asked (rounds while it was locked: %s)`, async (between) => {
      const p = await start(); await door(p, p.A, true); p.set(p.B, "one", "his");
      if (between) await p.rounds(2);
      await door(p, p.A, false); await p.rounds(4);
      expect(p.seen()).toEqual(four("one:his two:two")); expect(p.D.map((d) => p.open(d).map((c) => c.path))).toEqual([[], [], [], []]);
    });
    it("nothing was changed under the lock, somebody else deleted an entry meanwhile, no round while it was locked: it is gone everywhere and nothing is asked", async () => {
      const p = await start(), l = p.on(p.A); l.save(APP, { $version: 1, ...l.data(APP) }); await p.rounds(2); // (as a running app stores it)
      await door(p, p.A, true); p.drop(p.B, "one"); await door(p, p.A, false); await p.rounds(4);
      expect(p.seen()).toEqual(four("two:two")); expect(p.D.map((d) => p.open(d).map((c) => c.path))).toEqual([[], [], [], []]);
    });
    it.each([["inside an entry", (v: number) => ({ habits: [{ id: "one", name: "one", log: { mon: v } }, { id: "two", name: "two" }] })], ["in an object of the app", (v: number) => ({ habits: [{ id: "one", name: "one" }], prefs: { goal: v } })], ["in the app's own row", (v: number) => ({ habits: [{ id: "one", name: "one" }], goal: v })]] as const)("nothing was changed under the lock, somebody else changed a value %s meanwhile: theirs stands everywhere and nothing is asked", async (_, data) => {
      const p = await start(), put = (d: Dev, v: number) => { T += 1000; p.on(d).save(APP, data(v)); };
      put(p.A, 1); await p.rounds(3); await door(p, p.A, true); put(p.B, 2); await door(p, p.A, false); await p.rounds(4);
      expect(p.D.map((d) => [JSON.stringify(p.on(d).data(APP)).match(/(?:mon|goal)":(\d)/)?.[1], p.open(d).map((c) => c.path)])).toEqual(p.D.map(() => ["2", []]));
    });
    it.each([[true, "delete it"], [true, "keep his"], [false, "delete it"], [false, "keep his"]] as const)("somebody else changed that entry meanwhile: both are asked, and neither side is lost (rounds while it was locked: %s), answer: %s", async (between, say) => {
      const p = await start(); await door(p, p.A, true); p.drop(p.A, "one"); p.set(p.B, "one", "his");
      if (between) await p.rounds(2);
      await door(p, p.A, false); await p.rounds(4);
      expect(new Set(p.seen()).size).toBe(1);
      // One question for the whole entry, as the Conflicts screen shows it; its texts are kept one per field.
      for (const d of [p.A, p.B]) { const q = byRecord(p.open(d) as never); expect(q.map((g) => g.map((c) => [c.cell, [c.gone ? "deleted" : c.other, c.keepGone ? "deleted" : c.keep].sort()]))).toEqual([[["name", ["deleted", "his"]]]]); expect(JSON.stringify([p.rows(d), p.all(d)])).toContain("his"); }
      const one = byRecord(p.open(p.A) as never)[0]![0]!; T += 1000; p.on(p.A).settle(one.id!, !!one.keepGone === (say === "delete it") ? "keep" : "other"); await p.rounds(4); // one answer is for the whole entry, on every device
      expect(p.D.map((d) => p.open(d).length)).toEqual([0, 0, 0, 0]); expect(p.D.map((d) => p.rows(d).map((r) => `${r.id}:${r.name}`).sort())).toEqual(four("").map(() => (say === "delete it" ? ["two:two"] : ["one:his", "two:two"])));
    });
  });

  it("a change nobody else touched is no question", async () => {
    const p = await start(); p.set(p.A, "one", "1a"); await p.rounds(2); p.set(p.A, "one", "1b"); await p.rounds(2); p.set(p.B, "one", "1c"); await p.rounds(2);
    expect(p.seen()).toEqual(four("one:1c two:two")); expect(p.D.map((d) => p.open(d).map((c) => c.path))).toEqual([[], [], [], []]);
  });
  // Only one device at a time types, over what it shows: whatever way the changes travel, there is nothing to ask.
  it.each([["B B B2", "Ben alone, on his two devices"], ["B B2 B", "Ben alone, in turns"], ["A B B2 A2", "everybody in turns"]] as const)("one after another, each over what they see (%s: %s): nobody is asked, in whatever order the devices sync and whoever's ids sort later", async (who, _whose) => { for (const whose of LATER) {
    later = whose; const p = await start(), { A, A2, B, B2 } = p, orders = [[A, A2, B, B2], [A, A2, B2, B], [A, B, A2, B2]], turns = who.split(" ") as ("A" | "A2" | "B" | "B2")[], asked: string[] = [];
    for (let n = 0; n < 6; n++) {
      const d = p[turns[n % turns.length]!]; await p.beat(d); p.set(d, "one", `change ${n}`); for (let i = 0; i < 2; i++) await p.beat(...orders[n % 3]!);
      for (const x of p.D) for (const c of p.open(x)) asked.push(`after change ${n}, ${x.name}: ${JSON.stringify([c.other, c.keep])}`);
      if (n % 3 === 0) for (const [k, x] of p.D.entries()) x.lib = await fresh(ver, k);
    }
    await p.rounds(2); expect(asked, `${whose} ids sort later`).toEqual([]); expect(p.seen()).toEqual(four("one:change 5 two:two"));
  } });
  it("it is asked once with both versions, and said once, however many rounds follow", async () => {
    const p = await start(); await clash(p); const before = p.D.map((d) => p.open(d).map((c) => c.id)), said = p.D.map(p.told); await p.rounds(4);
    expect(new Set(p.seen()).size).toBe(1);
    expect(p.D.map((d) => p.open(d).map((c) => [!!c.row, ...[c.other, c.keep].sort()]))).toEqual(four("").map(() => [[true, "hers", "his"]]));
    expect(p.D.map((d) => p.open(d).map((c) => c.id))).toEqual(before); expect(p.D.map(p.told)).toEqual(said); expect(Math.max(...said)).toBe(1);
  });
  it.each(["A", "B"] as const)("the other version, chosen by %s, becomes the text on every device", async (who) => {
    const p = await start(); await clash(p); const stood = p.seen()[0], other = stood.includes("hers") ? "his" : "hers";
    await p.settle(p[who], "other"); await p.rounds(3);
    expect(p.seen()).toEqual(four(`one:${other} two:two`)); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]); // one answer settles it for both people
    const other2 = other === "his" ? "hers" : "his"; for (const d of p.D) expect(JSON.stringify(p.all(d))).toContain(other2); // and what it replaced is still held
    expect(p.D.map(p.told)).toEqual([0, 0, 0, 0]); // nothing is left to choose, so no note asks for it
    const said = p.D.map(p.told); await p.rounds(3); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]); expect(p.D.map(p.told)).toEqual(said);
  });
  it.each(["keep", "other"] as const)("a record deleted offline that somebody changed since comes back with the answer that has it (%s names what stood)", async (first) => {
    const p = await start(); p.set(p.A, "one", "hers"); await p.beat(p.A, p.A2); p.drop(p.B, "one"); await p.rounds(3);
    const q = p.open(p.A).find((c) => c.row)!; expect(q && [!!q.gone, !!q.keepGone].sort()).toEqual([false, true]);
    const has = q.gone ? "keep" : "other", pick = first === "keep" ? has : has === "keep" ? "other" : "keep"; // once the answer with the record, once the one without
    await p.settle(p.A, pick); await p.rounds(3); expect(p.seen()).toEqual(four(pick === has ? "one:hers two:two" : "two:two"));
  });
  it.each([["other", "keep"], ["keep", "other"]] as const)("two different answers at about the same time (%s, %s): one text everywhere, the other still held, nothing new to ask", async (a, b) => {
    const p = await start(); await clash(p); await p.settle(p.A, a); await p.settle(p.B, b); await p.rounds(4);
    expect(new Set(p.seen()).size).toBe(1); const text = p.rows(p.A)[0]!.name; expect(["hers", "his"]).toContain(text);
    expect([p.A, p.B].map((d) => p.open(d))).toEqual([[], []]);
    for (const d of [p.A, p.B]) expect(JSON.stringify(p.all(d))).toContain(text === "his" ? "hers" : "his"); // under "settled lately", with Undo
  });
  // Whoever was first, and whoever answers: the answer that has the entry brings it back for everybody, the other one leaves it deleted; and the text can be found either way.
  it.each(["before", "after"].flatMap((when) => ["the entry", "the deletion"].flatMap((say) => ["who deleted it", "who edited it"].map((who) => [when, say, who] as const))))("an entry is deleted %s somebody else edits it, neither having heard of the other; the answer is %s, by the one %s", async (when, say, who) => {
    const p = await start(); const cut = () => p.drop(p.B, "one"), edit = () => p.set(p.A, "one", "hers"); if (when === "before") { cut(); edit(); } else { edit(); cut(); } await p.rounds(3);
    const d = who === "who deleted it" ? p.B : p.A, one = byRecord(p.open(d) as never)[0]![0]!; T += 1000; p.on(d).settle(one.id!, !!one.keepGone === (say === "the deletion") ? "keep" : "other"); await p.rounds(3);
    expect(p.seen()).toEqual(four(say === "the entry" ? "one:hers two:two" : "two:two")); expect(p.D.map((x) => p.open(x))).toEqual([[], [], [], []]);
    for (const x of p.D) expect(JSON.stringify([p.rows(x), p.all(x)]), `${x.name} has the text, in the app or with the answered question`).toContain("hers");
  });
  // Somebody is away with a deletion, a changed line, a new entry and an answer; meanwhile the share itself changes hands, or its key. None of that is an edit, however late it is written.
  describe("away for long", () => {
    beforeAll(() => { ver = "all"; }); afterAll(() => { if (!inFamily) ver = "new"; });
    const DAY = 864e5, meanwhile = ["nothing else", "the share is handed over", "the share gets a new key", ...(own ? [] : ["somebody is removed"]), "a tablet is put back to an image from before", "a tablet lies in a drawer until 2 months after", "a tablet lies in a drawer until 4 months after", "a tablet lies in a drawer until 7 months after"] as const;
    const cases = [1, 40, 200].flatMap((days) => meanwhile.map((what) => [days, what] as const));
    const knownAsk = (what: string) => inFamily && !!own && what === "a tablet lies in a drawer until 7 months after";
    const away = async (days: number, what: (typeof meanwhile)[number], quiet: boolean) => {
      const p = await start(true), { A, A2, B, B2: C } = p, name = (id: string, d: Dev) => p.rows(d).find((x) => x.id === id)?.name;
      p.on(A).save(APP, { habits: [...p.rows(A), { id: "three", name: "three" }] }); await p.rounds(2); p.set(A, "one", "hers"); p.set(C, "one", "Cem wrote this"); await p.rounds(3);
      const stood = name("one", C)!, chosen = stood === "hers" ? "Cem wrote this" : "hers", before = p.open(A2).map((c) => c.id), image = [new Map(A2.disk), new Map(A2.keys)] as const, drawer = what.startsWith("a tablet lies"), gone = what === "somebody is removed" ? [A2] : [];
      T += 60_000; await p.settle(C, p.open(C)[0]!.other === chosen ? "other" : "keep"); p.on(C).save(APP, { habits: [...p.rows(C).filter((x) => x.id !== "two").map((x) => (x.id === "three" ? { ...x, name: "changed offline" } : x)), { id: "new", name: "added offline" }] });
      const others = [A, ...(drawer || gone.length ? [] : [A2]), B], all = p.D.filter((d) => !gone.includes(d));
      for (let i = 0; i < 5; i++) {
        T += (days / 5) * DAY; await p.beat(...others);
        if (i !== 1) continue;
        if (what === "the share is handed over") await p.on(A).handOver(p.shared, B.me!); else if (what === "the share gets a new key") await p.on(A).removeMember(p.shared, []); else if (gone.length) await p.on(A).removeMember(p.shared, [A2.me!]);
        await p.beat(B, ...others);
      }
      const right = (when: string) => { for (const d of all) { expect.soft(p.rows(d).map((x) => `${x.id}:${x.name}`).sort(), `${d.name}, ${when}`).toEqual([`new:added offline`, `one:${chosen}`, "three:changed offline"]); if (quiet) expect.soft(p.open(d).filter((c) => !(d === A2 && days === 200 && what.includes("7 months") && before.includes(c.id))).map((c) => [c.path, c.other, c.keep]), `${d.name} is asked, ${when}`).toEqual([]); /* (an answer is kept for a year: who comes back later still has the question) */ } };
      for (let i = 0; i < 4; i++) await p.beat(C, ...others);
      if (drawer) for (let m = 0; m < Number(/\d+/.exec(what)![0]); m++) { T += 30 * DAY; await p.beat(...others, C); }
      for (let i = 0; i < 4; i++) await p.beat(...all); right("back");
      if (what.includes("image")) { [A2.disk, A2.keys] = image; A2.lib = await fresh(ver, 1); }
      T += 60 * DAY; for (let i = 0; i < 4; i++) await p.beat(...all); right("two months later");
    };
    it.each(cases.filter(([, what]) => !knownAsk(what)))("%s days, and %s: all of it arrives everywhere and stays, and nobody is asked", (days, what) => away(days, what, true));
    it.each(cases.filter(([, what]) => knownAsk(what)))("%s days, and %s: all of it arrives everywhere and stays", (days, what) => away(days, what, false));
    // quarantine: srinivas until 2027-03-31: (2026-12-24) asks too much when a clock is wrong or a device was away; nothing lost. Only the question; the cases above hold the rest.
    if (cases.some(([, what]) => knownAsk(what))) it.fails.each(cases.filter(([, what]) => knownAsk(what)))("%s days, and %s: nobody is asked", (days, what) => away(days, what, true));
    it.each([[50, 40], [40, 50], [200, 100], [100, 20]])("typed %s days ago by somebody who was away, and answered %s days ago: what was typed is asked about or stands, and no text is lost", async (typed, answered) => {
      for (const words of ["the words that lost", "words of their own"]) {
        const p = await start(true), { A, A2, B, B2: C } = p, line = (d: Dev) => p.rows(d).find((x) => x.id === "one")!.name; p.set(A, "one", "hers"); p.set(B, "one", "his"); for (let i = 0; i < 3; i++) await p.beat(A, A2, B);
        const stood = line(B), lost = stood === "his" ? "hers" : "his", text = words === "the words that lost" ? lost : "Cem wrote this", steps: [number, () => Promise<unknown>][] = [[typed, async () => p.set(C, "one", text)], [answered, async () => { await p.settle(B, "keep"); for (let i = 0; i < 3; i++) await p.beat(B, A, A2); }], [0, async () => p.rounds(4)]];
        let at = Math.max(typed, answered) + 1; for (const [ago, step] of steps.sort((a, b) => b[0] - a[0])) { T += (at - ago) * DAY; at = ago; await step(); }
        expect(new Set(p.D.map(line)).size).toBe(1); for (const d of p.D) if (line(d) !== text && !(text === lost && line(d) === stood && typed > answered)) expect.soft(p.open(d).some((c) => [c.other, c.keep].includes(text)), `${words}: ${d.name} shows ${line(d)}, and is asked`).toBe(true);
        for (const x of [stood, lost, text]) expect.soft(JSON.stringify([p.rows(C), p.all(C), p.rows(B), p.all(B)]), `${words}: "${x}" can be found`).toContain(x);
      }
    });
    it.each([["deleted", "edited"], ["edited", "deleted"], ["edited", "edited"]].flatMap(([mine, theirs]) => [[200, 60], [200, 20], [50, 40], [400, 190]].map(([long, short]) => [mine!, long!, theirs!, short!] as const)))("%s %s days ago on a device that was away, and %s %s days ago by somebody else: everybody is asked, with what each of them wanted", async (mine, long, theirs, short) => {
      const p = await start(true), { A, A2, B, B2: C } = p, others = [A, A2, B], make = (d: Dev, what: string, text: string) => (what === "deleted" ? p.drop(d, "one") : p.set(d, "one", text));
      make(C, mine, "Cem wrote this"); T += (long - short) * DAY; await p.beat(...others); make(B, theirs, "his"); await p.beat(B, ...others); T += (short / 2) * DAY; await p.beat(...others); T += (short / 2) * DAY; await p.rounds(4);
      expect(new Set(p.seen()).size).toBe(1); const wants = [mine === "deleted" ? "gone" : "Cem wrote this", theirs === "deleted" ? "gone" : "his"].sort();
      for (const d of p.D) expect.soft(p.open(d).filter((c) => c.path.endsWith("name") || c.gone || c.keepGone).map((c) => [c.gone ? "gone" : c.other, c.keepGone ? "gone" : c.keep].sort()), `${d.name} is asked`).toContainEqual(wants);
    });
  });
  it("a clock is set back four minutes after an edit was sent: the next edit, and somebody else's neither had heard of, are asked about, and nothing is lost", async () => {
    const p = await start(true), { A, B2: C } = p; p.set(C, "one", "first"); await p.rounds(2); C.skew = -4 * 60_000; p.set(A, "one", "hers"); p.set(C, "one", "Cem wrote this"); await p.rounds(3);
    expect(new Set(p.seen()).size).toBe(1); for (const d of p.D) expect(p.open(d).map((c) => [c.other, c.keep].sort())).toEqual([["Cem wrote this", "hers"]]);
  });
  it("edited again while the question is open: the screen shows the text in use, and keeping it doesn't bring the older one back", async () => {
    const p = await start(); await clash(p); p.set(p.B, "one", "newer"); await p.rounds(2); // (the screen's "In use now" is looked at in `settle`)
    await p.settle(p.A, "keep"); await p.rounds(3); expect(p.seen()).toEqual(four("one:newer two:two")); expect(p.open(p.A)).toEqual([]);
  });
  it("an answer that arrives late never takes the place of a line changed after it", async () => {
    const p = await start(); await clash(p); const stood = p.seen()[0]!.includes("hers") ? "hers" : "his", [first, later] = [p.A, p.B];
    await p.settle(first, "other"); T += 60_000; p.set(later, "one", "changed after"); await p.beat(later); await p.beat(later); // the answer is still on the device that gave it
    await p.rounds(4); expect(p.seen()).toEqual(four("one:changed after two:two")); expect(JSON.stringify(p.all(first))).toContain(stood);
  });
  it.each(["viewer", "out"] as const)("answered while offline and meanwhile made a reader, or taken out (%s): the answer reaches nobody, neither the text nor the closing of the question", async (how) => {
    const p = await start(); await clash(p); const stood = p.seen()[0];
    await p.settle(p.B, "other"); // not sent yet
    for (const d of [p.B, p.B2]) if (how === "viewer") await p.on(p.A).admit(p.shared, d.me, "viewer"); else await p.on(p.A).removeMember(p.shared, [d.me]);
    await p.beat(p.A); await p.rounds(4);
    expect(p.seen().slice(0, 2)).toEqual([stood, stood]); expect([p.A, p.A2].map((d) => p.open(d).length)).toEqual([1, 1]);
  });
  it("typed while a round is out that brings somebody else's text for the same line: both are asked about", async () => {
    const p = await start(); p.set(p.A, "one", "hers"); await p.beat(p.A, p.A2);
    const l = p.on(p.B), round = l.syncShared(APP) as Promise<unknown>; await Promise.resolve(); p.set(p.B, "one", "typed meanwhile"); await round.catch(() => undefined);
    await p.rounds(3); expect(new Set(p.seen()).size).toBe(1);
    expect(p.D.map((d) => p.open(d).map((c) => [c.other, c.keep].sort()))).toEqual(four("").map(() => [["hers", "typed meanwhile"]]));
  });
  it("the same word again after an answer is asked about again, not sent and not dropped unasked", async () => {
    const p = await start(), turn = async (role: "viewer" | "editor") => { for (const d of [p.B, p.B2]) await p.on(p.A).admit(p.shared, d.me, role); await p.beat(p.A); };
    for (let i = 0; i < 2; i++) {
      p.set(p.B, "two", "Done"); await turn("viewer"); await p.rounds(2); expect(p.rows(p.B).find((r) => r.id === "two")!.name).toBe("Done"); // not sent: it stays with Ben
      await turn("editor"); await p.rounds(3); expect(p.seen()).toEqual(four("one:one two:two")); expect(p.open(p.B).map((c) => [c.other, c.keep])).toEqual([["Done", "two"]]);
      await p.settle(p.B, "keep"); await p.rounds(2); expect(p.seen()).toEqual(four("one:one two:two")); expect(p.open(p.B)).toEqual([]);
    }
  });
  it.each(["keep", "other"] as const)("the text an answer chose (%s), typed again after somebody changed the line, is a new edit and stands everywhere", async (how) => {
    const p = await start(); await clash(p); await p.settle(p.B, how); await p.rounds(3); const chosen = p.seen()[0]!.slice(4, -8);
    p.set(p.A, "one", "changed since"); await p.rounds(2); expect(p.seen()).toEqual(four("one:changed since two:two"));
    p.set(p.B, "one", chosen); await p.rounds(3); expect(p.seen()).toEqual(four(`one:${chosen} two:two`));
  });
  it("a third text comes, then one person's two devices answer differently: one text everywhere, nothing new to ask, and the other is found with the answered question on every device, with Undo, also after a restart", async () => {
    const p = await start(), pick = (d: Dev, text: string) => p.settle(d, p.open(d)[0]!.other === text ? "other" : "keep"); await clash(p);
    p.set(p.A, "one", "third"); await p.beat(p.A); // Ben hasn't heard of it
    await pick(p.B, "his"); await pick(p.B2, "hers"); await p.beat(p.B2, p.B); await p.rounds(4);
    const shown = p.rows(p.A).find((r) => r.id === "one")!.name; expect(p.seen()).toEqual(four(`one:${shown} two:two`));
    const asked = p.D.map((d) => p.open(d).length); expect(Math.max(...asked)).toBeLessThanOrEqual(1);
    if (asked.some(Boolean)) { await p.settle(p.B, "keep"); await p.rounds(3); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]); } // "third" was never on Ben's screen: that one may be asked, once
    for (const [k, d] of p.D.entries()) d.lib = await fresh(ver, k); // each starts anew from what it stored
    const now = p.rows(p.A).find((r) => r.id === "one")!.name; expect(p.seen()).toEqual(four(`one:${now} two:two`));
    for (const d of p.D) for (const text of ["his", "hers", "third"].filter((x) => x !== now)) expect(p.all(d).filter((c) => c.done && [c.other, c.keep].includes(text)), `${d.name}: ${text}`).not.toEqual([]);
    const loser = now === "his" ? "hers" : "his", q = p.all(p.B2).find((c) => c.done && [c.other, c.keep].includes(loser))!;
    p.on(p.B2).settle(q.id, "undo"); await pick(p.B2, loser); await p.rounds(3); expect(p.seen()).toEqual(four(`one:${loser} two:two`));
  });
  it("a question kept by the version before, with one text and no place, opens, and answering it changes nothing", async () => {
    const p = await start(); p.on(p.A).keepBoth([{ app: APP, path: "habits/one/name", other: "an old text", at: T }]); const before = p.seen();
    expect(p.open(p.A).map((c) => [c.other, c.row])).toEqual([["an old text", undefined]]);
    await p.settle(p.A, "other"); await p.rounds(2); expect(p.seen()).toEqual(before); expect(p.open(p.A)).toEqual([]);
  });
  it("made a reader, or taken out: an answer never reaches the others", async () => {
    for (const how of ["viewer", "out"] as const) {
      const p = await start(); await clash(p); const stood = p.seen()[0];
      for (const d of [p.B, p.B2]) if (how === "viewer") await p.on(p.A).admit(p.shared, d.me, "viewer"); else await p.on(p.A).removeMember(p.shared, [d.me]);
      await p.rounds(3);
      if (how === "viewer") { await expect(p.settle(p.B, "other")).rejects.toThrow(/You can read/); expect(p.open(p.B)).toHaveLength(1); } else await p.settle(p.B, "other"); // what a person taken out keeps is a copy of their own
      await p.rounds(3); expect(p.seen().slice(0, 2)).toEqual([stood, stood]);
    }
  });

  // A published limit (docs/guide/known-limits.md): what is stamped more than 5 minutes ahead of a device's clock waits there until its clock has come that far. Nobody may be left in the dark meanwhile.
  describe("a clock is wrong", () => {
    const HOUR = 36e5;
    /** Whoever doesn't see a text in the app has an open question that shows it. */
    const nobodyInTheDark = (p: P, when: string, ...texts: string[]) => { for (const d of p.D) for (const x of texts) expect.soft(p.rows(d).some((r) => r.name === x) || p.open(d).some((c) => [c.other, c.keep].includes(x)), `${d.name} is shown "${x}", ${when}`).toBe(true); };
    const same = (p: P, when: string) => { const s = p.seen(); expect.soft(s, `one text everywhere, ${when}`).toEqual(four(s[0]!)); };
    it.each([["the time comes", 5], ["her clock is put right and the time comes", 0]] as const)("Asha's is five hours ahead and Ben changes the same line: every device shows both texts, and once %s all have the same, by themselves", async (_what, after) => {
      const p = await start(); p.A.skew = 5 * HOUR; p.set(p.A, "one", "ahead by Asha"); await p.rounds(2); p.set(p.B, "one", "after by Ben"); await p.rounds(4);
      nobodyInTheDark(p, "before the time has come", "ahead by Asha", "after by Ben");
      p.A.skew = after * HOUR; T += 6 * HOUR; await p.rounds(4); same(p, "once it has come"); nobodyInTheDark(p, "once it has come", "ahead by Asha", "after by Ben");
    });
    it.each([["the very words that lost", "hers"], ["words of their own", "Cem's"]] as const)("a third person's is three hours slow and they type %s after a choice they never saw: they are asked, everybody is shown both, and once it is put right all have the same, by themselves", async (_what, words) => {
      const p = await start(true), { A, A2, B, B2: C } = p; p.set(A, "one", "hers"); p.set(B, "one", "his"); for (let i = 0; i < 3; i++) await p.beat(A, A2, B);
      await p.settle(B, p.rows(B).find((r) => r.id === "one")!.name === "his" ? "keep" : "other"); for (let i = 0; i < 3; i++) await p.beat(B, A, A2);
      C.skew = -3 * HOUR; p.set(C, "one", words); await p.rounds(4);
      expect.soft(p.open(C).map((c) => [c.other, c.keep].sort()), "Cem is asked").toContainEqual([words, "his"].sort()); nobodyInTheDark(p, "while it is slow", words, "his");
      C.skew = 0; await p.rounds(4); same(p, "once it is put right"); nobodyInTheDark(p, "once it is put right", words, "his");
    });
  });

  // Somebody's choice holds against what was typed before it, whenever that is sent; what is typed after it, by somebody who sees it, stands. Nothing else may undo it without a question.
  describe.each([["a third person", true], ["the other device of whoever answers", false]] as const)("typed offline, by %s", (_who, third) => {
    const HOUR = 36e5;
    /** Asked and, two hours later, answered by Ben with "keep". `during`: what the device that is offline does an hour after the question. */
    const chosen = async (skew: number, during?: (p: P, words: Record<"lost" | "stood", string>) => void) => {
      const p = await start(third), { A, A2, B, B2: C } = p; p.set(A, "one", "hers"); p.set(B, "one", "his"); for (let i = 0; i < 3; i++) await p.beat(A, A2, B);
      const stood = p.rows(B).find((r) => r.id === "one")!.name, lost = stood === "his" ? "hers" : "his"; C.skew = skew * HOUR;
      T += HOUR; during?.(p, { lost, stood }); T += HOUR; await p.settle(B, "keep"); for (let i = 0; i < 3; i++) await p.beat(B, A, A2);
      return { p, C, stood, lost };
    };
    const asked = (p: P, d: Dev, ...texts: string[]) => p.open(d).some((c) => texts.every((x) => [c.other, c.keep].includes(x)));
    /** Everybody shows `text`; or, for as long as it isn't sure, whoever is shown another has the question with both. */
    const holds = (p: P, text: string, other: string) => { const s = p.seen(); for (const [k, d] of p.D.entries()) if (!s[k]!.includes(`one:${text} `)) expect.soft(asked(p, d, text, other), `${d.name} shows ${s[k]}, and is asked`).toBe(true); };
    it.each([["right", 0], ["three hours slow", -3], ["three hours fast", 3]] as const)("the words that lost, before the answer, clock %s: the choice holds or it is asked, never undone in silence; in the end one text", async (_clock, skew) => {
      const { p, C, stood, lost } = await chosen(skew, (q, w) => q.set(q.B2, "one", w.lost)); await p.rounds(4); holds(p, stood, lost); if (!skew) expect(p.seen()).toEqual(four(`one:${stood} two:two`));
      C.skew = 0; T += 5 * HOUR; await p.rounds(4); expect(new Set(p.seen()).size).toBe(1); holds(p, stood, lost);
      expect(p.D.some((d) => JSON.stringify([p.all(d), p.on(d).history(APP)]).includes(lost))).toBe(true);
    });
    it.each([["right", 0], ["three hours slow", -3], ["three hours fast", 3]] as const)("words of their own, before the answer, clock %s: everybody is asked, and in the end there is one text", async (_clock, skew) => {
      const { p, C, stood } = await chosen(skew, (q) => q.set(q.B2, "one", "Cem's")); await p.rounds(4); if (!skew) expect(p.seen()).toEqual(four(`one:${stood} two:two`)); expect(asked(p, C, "Cem's", stood)).toBe(true); expect(asked(p, p.B, "Cem's", stood)).toBe(true);
      C.skew = 0; T += 5 * HOUR; await p.rounds(4); expect(new Set(p.seen()).size).toBe(1);
    });
    it.each([["right", 0], ["four minutes slow", -4 / 60], ["three hours slow", -3], ["three hours fast", 3]] as const)("the words that lost, typed after the answer had arrived, clock %s: they stand, or whoever typed them is asked", async (_clock, skew) => {
      const { p, C, stood, lost } = await chosen(skew); await p.beat(C, C); const here = p.rows(C).find((r) => r.id === "one")!.name === stood;
      if (skew > -1) expect(here).toBe(true); // (a text from far ahead of a device's clock waits there: whoever types meanwhile hasn't seen it, and the choice may hold)
      T += skew === -4 / 60 ? 1000 : HOUR / 2; p.set(C, "one", lost); await p.rounds(4); if (here && skew < 1) holds(p, lost, stood); /* (from a clock that is ahead it waits for the others' clocks, as any edit) */ if (here && Math.abs(skew) < 1) { expect(p.seen()).toEqual(four(`one:${lost} two:two`)); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]); }
      C.skew = 0; T += 5 * HOUR; await p.rounds(4); expect(new Set(p.seen()).size).toBe(1); if (here) holds(p, lost, stood); else expect(p.D.some((d) => JSON.stringify([p.all(d), p.on(d).history(APP)]).includes(lost))).toBe(true);
    });
    it("a line nobody was asked about, typed over somebody else's text a minute after it came, on a clock four minutes slow: it stands, unasked", async () => {
      const p = await start(third), { B, B2: C } = p; C.skew = (-4 / 60) * HOUR; p.set(B, "one", "his"); await p.beat(B, C); expect(p.rows(C).find((r) => r.id === "one")!.name).toBe("his");
      p.set(C, "one", "Cem's"); await p.rounds(3); expect(p.seen()).toEqual(four("one:Cem's two:two")); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
    });
  });

  /*
   * Whose time counts (411).
   * 1. An edit carries the time it was typed at, by the clock of the device it was typed on, and is always later than the text that device showed there. An answer carries the time it was given at, and is later than both texts it was asked about and than any answer its device knew; of two answers the newer one counts.
   * 2. A text takes the chosen one's place unasked only if whoever typed it had that choice before them, or gave an answer too. The choice stands unasked only against the very words it was made against, typed before it and not before the question; they stay with the answered question, and Undo offers them again.
   * 3. All else is asked, with both texts: times that are equal, or that a wrong clock may have made. A clock that is ahead can't be told from a later edit, so that is asked as well.
   * The limit (docs/THREAT-MODEL.md): a clock that is behind can put a later edit between the question and the answer. If it is the very words that lost, it looks as if whoever answered had seen it, and the choice stands.
   */
  describe("whose time counts", () => {
    type Moment = "before the answer" | "after the answer, not having heard of it" | "after the answer, seeing it" | "after somebody changed the line since, seeing it"; type Words = "the words that lost" | "words of their own" | "the chosen words again"; type End = "the answer holds" | "the later edit holds" | "asked";
    const HOUR = 36e5, clocks = [["right", 0], ["3 h slow", -3], ["3 h fast", 3]] as const, last3 = "seeing it" as const;
    // On a clock three hours slow nobody sees what was typed "in three hours": there "seeing it" is "not having heard of it".
    const table: [Moment, Words, right: End, slow: End, fast: End][] = [
      ["before the answer", "the words that lost", "the answer holds", "asked", "asked"],
      ["before the answer", "words of their own", "asked", "asked", "asked"],
      ["after the answer, not having heard of it", "the words that lost", "asked", "asked", "asked"],
      ["after the answer, not having heard of it", "words of their own", "asked", "asked", "asked"],
      ["after the answer, seeing it", "the words that lost", "the later edit holds", "asked", "the later edit holds"],
      ["after the answer, seeing it", "words of their own", "the later edit holds", "asked", "the later edit holds"],
      ["after somebody changed the line since, seeing it", "the chosen words again", "the later edit holds", "asked", "the later edit holds"],
    ];
    const cells = [
      ...table.flatMap(([moment, words, ...ends]) => clocks.map(([clock, skew], i) => [skew === -3 ? (moment.replace(last3, "which waits for that clock") as Moment) : moment, words, clock, ends[i]!, skew] as const)),
      ...table.filter(([m]) => m.endsWith(last3)).map(([moment, words]) => [moment, words, "4 min slow", "the later edit holds", -4 / 60] as const), // slow, and it is shown
      ["after the answer, not having heard of it", "the words that lost", "1.5 h slow", "the answer holds", -1.5] as const, // the limit
    ];
    it.each(cells)("typed %s, %s, clock %s: %s", async (moment, words, _clock, end, skew) => {
      const p = await start(true), { A, A2, B, B2: C } = p, line = (d: Dev) => p.rows(d).find((r) => r.id === "one")!.name;
      p.set(A, "one", "hers"); p.set(B, "one", "his"); for (let i = 0; i < 3; i++) await p.beat(A, A2, B);
      let stands = line(B); const lost = stands === "his" ? "hers" : "his", typed: string = words === "the words that lost" ? lost : words === "words of their own" ? "Cem wrote this" : stands;
      C.skew = skew * HOUR; T += HOUR; if (moment === "before the answer") p.set(C, "one", typed);
      T += HOUR; await p.settle(B, "keep"); for (let i = 0; i < 3; i++) await p.beat(B, A, A2);
      if (moment.startsWith("after somebody changed the line since")) { T += HOUR; p.set(A, "one", (stands = "changed since")); for (let i = 0; i < 3; i++) await p.beat(A, A2, B); }
      if (/seeing it|waits/.test(moment)) { await p.beat(C, C); expect(line(C) === stands).toBe(skew > -1); }
      T += skew === -4 / 60 ? 1000 : HOUR / 2; if (moment !== "before the answer") p.set(C, "one", typed);
      const both = (d: Dev) => p.open(d).some((c) => [stands, typed].every((x) => [c.other, c.keep].includes(x))), shown = () => p.D.map(line);
      await p.rounds(4); // while the clock is wrong: whoever is not shown what will stand is asked
      // (Not asked: what one person typed over the text they saw waits for the others' clocks, as any edit from a clock that is ahead; nor does a slow device show an answer from later than its own time.)
      const waits = (d: Dev) => (end === "the later edit holds" && skew > 0 && d !== C) || (skew === -1.5 && d === C);
      const last = end === "the later edit holds" ? typed : stands; for (const d of p.D) if (end === "asked" || (line(d) !== last && !waits(d))) expect.soft(both(d), `${d.name} shows ${line(d)}, and is asked`).toBe(true);
      C.skew = 0; T += 5 * HOUR; await p.rounds(4); expect(new Set(shown()).size).toBe(1);
      if (end !== "asked") expect(shown()).toEqual(four(last));
      if (end === "the answer holds" || (end === "the later edit holds" && !skew)) expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
      if (end === "asked") for (const d of p.D) expect.soft(both(d), `${d.name} is asked`).toBe(true);
      if (p.open(B).length) await p.settle(B, "keep"); await p.rounds(4); // whatever was asked: one more answer, and it is settled for everybody
      expect(new Set(shown()).size).toBe(1); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
      const gone = line(B) === typed ? stands : typed; if (gone !== line(B)) expect(p.D.some((d) => JSON.stringify([p.all(d), p.on(d).history(APP)]).includes(gone))).toBe(true); // and what doesn't stand can be found
      const now = shown(); for (const [k, d] of p.D.entries()) d.lib = await fresh(ver, k); await p.rounds(1); expect(shown()).toEqual(now); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]); // also after a restart
      if (end !== "the answer holds" || typed !== lost) return;
      const q = p.all(C).find((c) => c.done && [c.other, c.keep].includes(lost)); expect(q, "Cem finds the words that lost with the answered question").toBeTruthy();
      p.on(C).settle(q!.id, "undo"); await p.settle(C, p.open(C)[0]!.other === lost ? "other" : "keep"); await p.rounds(3); expect(shown()).toEqual(four(lost)); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
    });
  });

  // The rule above for what isn't a text typed over a text (411).
  describe("whose time counts, for deletions, merges and more than one answer", () => {
    const HOUR = 36e5, none = [[], [], [], []], line = (p: P, d: Dev) => p.rows(d).find((r) => r.id === "one")?.name;
    /** Asked: "hers" or "his", or with `gone` Asha's deletion or "his". */
    const asks = async (gone = false) => { const p = await start(true); if (gone) p.drop(p.A, "one"); else p.set(p.A, "one", "hers"); p.set(p.B, "one", "his"); for (let i = 0; i < 3; i++) await p.beat(p.A, p.A2, p.B); expect(p.open(p.B)).not.toEqual([]); return p; };
    const pick = (p: P, d: Dev, gone: boolean) => { const c = byRecord(p.open(d) as never)[0]![0]!; T += 1000; p.on(d).settle(c.id!, !!c.keepGone === gone ? "keep" : "other"); };
    const told = async (p: P, ...ds: Dev[]) => { for (let i = 0; i < 3; i++) await p.beat(...ds); };
    /** The end of every case: one text everywhere, and nobody without an answer to something that isn't shown. One more answer closes what is open. */
    const ends = async (p: P, asked: boolean, text?: string) => {
      await p.rounds(4); expect(new Set(p.seen()).size).toBe(1); const n = p.D.map((d) => byRecord(p.open(d) as never).length); expect(n).toEqual(asked ? [1, 1, 1, 1] : [0, 0, 0, 0]); if (!asked) expect(line(p, p.A)).toBe(text);
      if (asked) { const c = byRecord(p.open(p.B) as never)[0]![0]!; T += 1000; p.on(p.B).settle(c.id!, "keep"); await p.rounds(4); expect(new Set(p.seen()).size).toBe(1); expect(p.D.map((d) => p.open(d))).toEqual(none); }
    };
    it("the answer is to delete it, and somebody had typed words of their own before it: asked", async () => { const p = await asks(true); T += HOUR; p.set(p.B2, "one", "Cem wrote this"); T += HOUR; pick(p, p.B, true); await told(p, p.B, p.A, p.A2); expect(line(p, p.B)).toBeUndefined(); await ends(p, true); });
    it("the answer is a text, and somebody had deleted the entry before it, or does so after it without having heard: asked", async () => {
      for (const before of [true, false]) { const p = await asks(); T += HOUR; if (before) p.drop(p.B2, "one"); T += HOUR; await p.settle(p.B, "keep"); await told(p, p.B, p.A, p.A2); T += HOUR; if (!before) p.drop(p.B2, "one"); await ends(p, true); }
    });
    it("somebody sees the answer and deletes the entry: it is gone everywhere, unasked", async () => { const p = await asks(); T += HOUR; await p.settle(p.B, "keep"); await p.rounds(3); T += HOUR; p.drop(p.B2, "one"); await ends(p, false); });
    it.each([["the words that lost", false], ["words of their own", true]] as const)("the answer is both texts in one, and somebody had typed %s before it", async (words, asked) => {
      const p = await asks(), stood = line(p, p.B)!, lost = stood === "his" ? "hers" : "his"; T += HOUR; p.set(p.B2, "one", asked ? "Cem wrote this" : lost); T += HOUR; p.on(p.B).settle(p.open(p.B)[0]!.id, "merge", "hers and his"); await told(p, p.B, p.A, p.A2); await ends(p, asked, "hers and his");
    });
    it("somebody takes another's answer back, and rounds go by before they choose again: it stays open with them alone, and then their choice stands everywhere", async () => {
      const p = await asks(), { A, B } = p, stood = line(p, B)!, lost = stood === "his" ? "hers" : "his"; await p.settle(A, p.open(A)[0]!.other === lost ? "other" : "keep"); await p.rounds(2); expect(line(p, B)).toBe(lost);
      p.on(B).settle(p.all(B).find((c) => c.done)!.id, "undo"); p.set(A, "two", "meanwhile"); await p.rounds(2); expect(p.open(B).length).toBe(1); expect(p.rows(B).find((r) => r.id === "two")!.name).toBe("meanwhile"); // the rounds still go through
      await p.settle(B, p.open(B)[0]!.other === stood ? "other" : "keep"); await p.rounds(3); expect(p.seen()).toEqual(four(`one:${stood} two:meanwhile`)); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
    });
    it.each([false, true])("answered on a clock three hours ahead, taken back by somebody who chooses the other (and types again: %s): theirs holds once that time comes, or it is asked", async (types) => {
      const p = await asks(), { A, A2, B } = p, stood = line(p, B)!, lost = stood === "his" ? "hers" : "his"; A.skew = 3 * HOUR; await told(p, A, A2, B); T += HOUR; await p.settle(A, p.open(A)[0]!.other === lost ? "other" : "keep"); await told(p, A, A2, B);
      T += HOUR; for (const c of p.all(B).filter((c) => c.done)) p.on(B).settle(c.id, "undo"); await p.settle(B, p.open(B)[0]!.other === stood ? "other" : "keep"); await told(p, B, A, A2);
      if (types) { T += HOUR / 2; p.set(B, "one", "typed later"); await told(p, B, A, A2); }
      A.skew = 0; T += 5 * HOUR; await p.rounds(4); expect(new Set(p.seen()).size).toBe(1);
      if (!types) { if (line(p, B) !== stood) for (const d of p.D) expect.soft(p.open(d).some((c) => [c.other, c.keep].includes(stood)), `${d.name} shows ${line(p, d)}, and is asked`).toBe(true); }
      else if (line(p, B) !== "typed later") { // what Ben typed gave way: he is asked, and with his word it stands everywhere
        const q = p.open(B).find((c) => [c.other, c.keep].includes("typed later")); expect(q, "Ben is asked about what he typed").toBeTruthy();
        for (let c; (c = p.open(B)[0]); ) p.on(B).settle(c.id, c.other === "typed later" ? "other" : "keep"); await p.rounds(3); expect(p.seen()).toEqual(four("one:typed later two:two"));
      }
      for (const d of [A, A2, B]) for (const words of ["his", "hers"]) expect.soft(JSON.stringify([p.rows(d), p.all(d)]), `${d.name} has "${words}"`).toContain(words);
    });
    it("the limit: answered on a clock two days ahead, and taken back by somebody who chooses the other: the first answer comes back; both texts stay with the answered question on every device, also after a restart, and Undo brings the other one back", async () => {
      const p = await start(), { A, B } = p; p.set(A, "one", "hers"); p.set(B, "one", "his"); await p.rounds(3); const stood = line(p, B)!, lost = stood === "his" ? "hers" : "his"; for (const d of p.D) expect(p.open(d).length).toBe(1);
      A.skew = 48 * HOUR; T += HOUR; await p.settle(A, p.open(A)[0]!.other === lost ? "other" : "keep"); await p.rounds(2); expect(p.open(B)).toEqual([]);
      T += HOUR; p.on(B).settle(p.all(B).find((c) => c.done)!.id, "undo"); await p.settle(B, p.open(B)[0]!.other === stood ? "other" : "keep"); await p.rounds(2); expect(line(p, B)).toBe(stood);
      const back = () => {
        expect(p.seen()).toEqual(four(`one:${lost} two:two`)); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
        for (const d of p.D) expect.soft(p.all(d).some((c) => c.done && ["his", "hers"].every((x) => [c.other, c.keep].includes(x))), `${d.name} has both texts with the answered question`).toBe(true);
      };
      A.skew = 0; T += 50 * HOUR; await p.rounds(4); back();
      for (const [k, d] of p.D.entries()) d.lib = await fresh(ver, k); back(); await p.rounds(1); back();
      p.on(B).settle(p.all(B).find((c) => c.done && [c.other, c.keep].includes(stood))!.id, "undo"); await p.settle(B, p.open(B)[0]!.other === stood ? "other" : "keep"); await p.rounds(3); expect(p.seen()).toEqual(four(`one:${stood} two:two`)); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
    });
    it.each([["right", 0], ["3 h slow", -3]] as const)("somebody changes the line and puts it back before their round, clock %s, while somebody else changes it: the other's text stands, or both are asked about", async (_clock, skew) => {
      const p = await start(true), { A, B2: C } = p, was = line(p, C)!; C.skew = skew * HOUR; T += HOUR; p.set(A, "one", "changed since"); T += HOUR; p.set(C, "one", "something else"); p.set(C, "one", was);
      const right = async () => { await p.rounds(4); expect(new Set(p.seen()).size).toBe(1); for (const d of p.D) if (line(p, d) !== "changed since" || p.open(d).length) expect(p.open(d).map((c) => [c.other, c.keep].sort())).toEqual([[was, "changed since"].sort()]); };
      await p.rounds(3); C.skew = 0; T += 5 * HOUR; await right();
    });
    it("asked twice about one line, and the words chosen first lose the second time: the second answer holds", async () => {
      const p = await asks(), first = line(p, p.B)!; await p.settle(p.B, "keep"); await p.rounds(3); p.set(p.B, "one", "between"); await p.rounds(2); p.set(p.B, "one", first); p.set(p.A, "one", "new"); await p.rounds(3);
      T += HOUR; await p.settle(p.A, p.open(p.A)[0]!.other === "new" ? "other" : "keep"); await ends(p, false, "new");
    });
  });

  // What the own store holds from before must neither pass for an edit made here nor bring anything back (411).
  const stop = (p: P, ...ds: Dev[]) => { for (const d of ds) { p.on(d).setSync(null); if (d.folder) { d.folder = undefined; d.disk.delete("utopia:folderAt"); } } };
  describe.runIf(!own).each([["relay", true], ["folder", "folder"]] as const)("begins later, by a %s", (_name, how) => {
    describe.each([false, true])("(it was on once before: %s)", (before) => {
      /** A question answered, an entry added, one deleted, all without own sync. */
      const lived = async () => {
        const p = await start(); if (before) { p.begin(how, ...p.D); await p.rounds(3); p.set(p.B, "one", "while it was on"); await p.rounds(3); stop(p, ...p.D); }
        await clash(p); const other = p.seen()[0]!.includes("hers") ? "his" : "hers"; await p.settle(p.A, "other"); await p.rounds(3);
        T += 1000; p.on(p.B).save(APP, { habits: [...p.rows(p.B), { id: "three", name: "three" }] }); await p.rounds(2); p.drop(p.A, "two"); await p.rounds(2);
        expect(p.seen()).toEqual(four(`one:${other} three:three`)); return { p, other };
      };
      const held = (p: P) => p.D.map((d) => p.all(d).filter((c) => c.done).map((c) => c.id).sort());
      const knownAsk = inFamily && how === true && before; // by a relay
      const nineAsk = knownAsk || (!own && !inFamily && how === true && before); // nine months, without own sync: asks with some orders of the ids
      const nineMonths = async (away: boolean, quiet: boolean) => {
        const { p } = await lived(), here = away ? p.D.filter((d) => d !== p.A2) : p.D;
        for (let m = 0; m < 9; m++) { T += 30 * 864e5; p.set(p.B, "one", `month ${m}`); await p.beat(...here); await p.beat(...here); }
        p.begin(how, ...p.D); await p.rounds(5); expect(p.seen()).toEqual(four("one:month 8 three:three")); if (quiet) expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
      };
      it.each(nineAsk ? [false] : [false, true])("nine months go by in which only Ben changes the line everybody had answered about (Asha's tablet lies in a drawer: %s): his newest text stands, and nobody is asked", (away) => nineMonths(away, true));
      if (nineAsk) it.each([true])("nine months go by in which only Ben changes the line everybody had answered about (Asha's tablet lies in a drawer: %s): his newest text stands", (away) => nineMonths(away, false));
      // quarantine: srinivas until 2027-03-31: (2026-12-24) asks too much when a clock is wrong or a device was away; nothing lost. Only the question; the case above holds the rest.
      if (nineAsk) it.fails.each([true])("nine months go by in which only Ben changes the line everybody had answered about (Asha's tablet lies in a drawer: %s): his newest text stands: nobody is asked", async (away) => { later = "Asha's phone's, then her tablet's"; await nineMonths(away, true); }, 180_000); // with these ids it always asks, with some others never
      // Known limit (docs/guide/known-limits.md, "turn a sync folder off and on again"): by a folder that was on before, the person is asked once, "while it was on" against the newer "typed just before". The own store keeps no word of what it saw of the other person's devices, and curing that changes what is stored.
      const nothingLost = async (quiet: boolean) => {
        const { p } = await lived(), was = held(p), said = p.D.map(p.told); expect(was.every((x) => x.length)).toBe(true);
        p.set(p.A, "one", "typed just before"); p.begin(how, ...p.D); await p.rounds(4);
        expect(p.seen()).toEqual(four("one:typed just before three:three")); if (quiet) { expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]); expect(p.D.map(p.told)).toEqual(said); }
        for (const [k, x] of held(p).entries()) expect(x).toEqual(expect.arrayContaining(was[k]!));
        for (const [k, d] of p.D.entries()) d.lib = await fresh(ver, k); // and after a restart
        await p.rounds(2); expect(p.seen()).toEqual(four("one:typed just before three:three")); if (quiet) expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
      };
      // quarantine: share until 2027-03-01: known limit, turning a sync folder on again asks once; nothing is lost (the case after this one)
      (before && how === "folder" && !family ? it.fails : it)(knownAsk ? "nothing is lost or comes back, and what was typed just before arrives" : "nothing is lost, comes back or is asked again, and what was typed just before arrives", async () => { for (later of LATER) await nothingLost(!knownAsk); });
      // quarantine: srinivas until 2027-03-31: (2026-12-24) asks too much when a clock is wrong or a device was away; nothing lost. Only the question; the case above holds the rest.
      if (knownAsk) it.fails("nothing is lost, comes back or is asked again, and what was typed just before arrives: nobody is asked", () => nothingLost(true));
      // The question is Asha's own (her folder): her two devices are asked. The other text stays there with the answered question ("settled lately", with Undo), or in the app's History.
      it.runIf(before && how === "folder" && !family).each(["keep", "other"] as const)("that one question, answered \"%s\": the text not chosen is still found on each device that was asked", async (answer) => {
        const { p } = await lived(); p.set(p.A, "one", "typed just before"); p.begin(how, ...p.D); await p.rounds(4);
        const q = p.open(p.A); expect(q.map((c) => [c.other, c.keep].sort())).toEqual([["typed just before", "while it was on"]]);
        expect(p.D.map((d) => p.open(d).length), "who is asked").toEqual([1, 1, 0, 0]);
        const [chosen, other] = (answer === "keep" ? [q[0]!.keep, q[0]!.other] : [q[0]!.other, q[0]!.keep]) as string[];
        const found = () => { for (const d of [p.A, p.A2]) expect(JSON.stringify([p.all(d), p.on(d).history(APP)]), `${d.name} still has "${other}"`).toContain(other); };
        await p.settle(p.A, answer); await p.rounds(4); expect(p.seen()).toEqual(four(`one:${chosen} three:three`)); found();
        for (const [k, d] of p.D.entries()) d.lib = await fresh(ver, k); // and after a restart
        await p.rounds(2); found();
      });
      it("what somebody else typed before that and sends after it stands, unasked: the text that lay there is no edit", async () => {
        const { p } = await lived(); p.set(p.B, "one", "typed by Ben"); p.begin(how, p.A, p.A2); await p.beat(p.A, p.A2, p.A, p.A2); await p.rounds(3);
        expect(p.seen()).toEqual(four("one:typed by Ben three:three")); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
      });
      it("a question still open then stays one question with both texts, and one answer settles it", async () => {
        const { p } = await lived(); p.set(p.A, "one", "hers again"); p.set(p.B, "one", "his again"); await p.rounds(3); const ids = p.D.map((d) => p.open(d).map((c) => c.id)), stood = p.rows(p.A)[0]!.name; expect(ids.map((x) => x.length)).toEqual([1, 1, 1, 1]);
        p.begin(how, ...p.D); await p.rounds(4); expect(p.D.map((d) => p.open(d).map((c) => c.id))).toEqual(ids); expect(p.D.map((d) => p.open(d).map((c) => [c.other, c.keep].sort()))).toEqual(four("").map(() => [["hers again", "his again"]]));
        await p.settle(p.A2, "other"); await p.rounds(4); expect(p.seen()).toEqual(four(`one:${stood === "his again" ? "hers again" : "his again"} three:three`)); expect(p.D.map((d) => p.open(d))).toEqual([[], [], [], []]);
      });
    });
  });
});
