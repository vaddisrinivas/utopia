// A share made on 2.8.7 is moved after the update: the forms people had open there are nothing two people changed, and what is typed in one stays.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { library287 } from "../support/library287";
import * as v287 from "../fixtures/v287/sync.mjs";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));

type Dev = { disk: Map<string, string>; keys: Map<string, string>; lib: any };
let cur: Dev; // the test's own look; a device's work has its own
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage, never the next device's.
const turn = new AsyncLocalStorage<Dev>(), here = () => turn.getStore() ?? cur;
/** One part of what a device runs, each call as that device. */
const its = (d: Dev, part: string): any => { const o = d.lib[part]; return new Proxy(o, { get: (_t, k) => { const v = Reflect.get(o, k); return typeof v === "function" ? (...a: unknown[]) => turn.run(d, () => v.apply(o, a)) : v; } }); };
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => here().keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? here().keys.set(n, v) : here().keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async () => "" };
let folderOn = false;
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => (folderOn ? folder : null) }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => here().disk.get(k) ?? null, setItem: (k: string, v: string) => void here().disk.set(k, String(v)), removeItem: (k: string) => void here().disk.delete(k), key: (i: number) => [...here().disk.keys()][i] ?? null, get length() { return here().disk.size; } } });

let old: Awaited<ReturnType<typeof library287>>, relay = "", server: { close(): void } | undefined, now: any[] = []; // this version, a copy for each device: they share no memory, and so carry ids of their own
const boot: Dev = { disk: new Map(), keys: new Map(), lib: null };
beforeAll(async () => {
  cur = boot;
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-287-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  old = await turn.run(boot, () => library287("a", "b", "t"));
  for (let i = 0; i < 3; i++) { vi.resetModules(); now.push(await turn.run(boot, async () => ({  ...(await import("@utopia/device/device")), ...(await import("@utopia/device/shareDoor")), rounds: await import("@utopia/device/shareRounds"), move: await import("@utopia/device/shareMove"), applock: await import("@utopia/sync/applock"), backup: await import("@utopia/device/backup") }))); }
  for (const l of [...old.libs, ...now]) l.library.syncSoon = () => undefined;
}, 120_000);
afterAll(() => { server?.close(); old?.done(); });

const on = (d: Dev) => { cur = d; its(d, "applock").relock(); return its(d, "library"); };
const go = async (d: Dev) => { on(d); if (now.includes(d.lib)) await its(d, "rounds").everyShare(); else await its(d, "library").syncShared("habits").catch(() => undefined); };

const ownSync = (d: Dev) => on(d).sync().catch(() => undefined);
type Habits = { habits: { id: string; name: string }[]; new: object; draft: object };
const BLANK = { days: [], goal: 0, unit: "" }, H = (d: Dev) => on(d).data("habits") as Habits, set = (d: Dev, x: Partial<Habits>) => void on(d).save("habits", { ...H(d), ...x });
/** An entry added through the form, which empties it. */
const add = (d: Dev, id: string) => set(d, { habits: [...(H(d).habits ?? []), { id, name: id }], new: BLANK, draft: { name: "" } });
const ids = (d: Dev) => H(d).habits.map((x) => x.id).sort();
const asks = (d: Dev) => [...on(d).conflicts().filter((c: { done?: unknown }) => !c.done).map((c: { path: string }) => c.path), ...on(d).inbox().filter((x: { key?: string }) => x.key?.startsWith("conflicts:")).map((x: { title: string }) => x.title)];
/** Asha shares on 2.8.7, with a tablet of her own or not; Ben may edit; everybody has used the form there. */
async function start(own: boolean, code: string) {
  const [A, B, T] = old.libs.map((lib: unknown) => ({ disk: new Map(), keys: new Map(), lib })) as [Dev, Dev, Dev], hers = own ? [A, T] : [A], all = [B, ...hers];
  if (own) for (const d of [A, T]) on(d).setSync({ relay, code });
  on(A).install((await import("@utopia/runtime/package")).parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")))); set(A, { habits: [] }); add(A, "one");
  await on(A).share("habits", relay, "Asha"); const text = v287.shared.shareText(on(A).shareOf("habits")); await on(B).join(text, "Ben"); const m = on(B).shareOf("habits").me;
  await go(A); await on(A).admit("habits", m, "editor"); await go(B); await go(B); add(B, "ben"); await go(B); await go(A);
  const rounds = async () => { for (let i = 0; i < 2; i++) { for (const d of [B, A]) await go(d); if (own) for (const d of [A, T, A]) await ownSync(d); } };
  await rounds(); // questions already stored by then may come along: they go with the update
  return { A, B, T, all, hers, rounds, update: () => { all.forEach((d, i) => { d.lib = now[i]; }); } };
}
vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
describe("a share made on 2.8.7, moved after the update", () => {
  for (const own of [true, false]) {
    it(`nobody typed in the form: nothing asks about it, ${own ? "with" : "without"} a second device of one's own`, async () => {
      const f = await start(own, `move-${own}-abcd-efgh-ijkl-mnop`); f.update(); for (const d of f.all) on(d).data("habits");
      on(f.A); expect(await its(f.A, "move").moveNow()).toBe(0); await f.rounds(); for (const d of f.all) expect(asks(d)).toEqual([]);
      add(f.A, "asha 2"); add(f.B, "ben 2"); await f.rounds(); for (const d of f.all) { expect(asks(d)).toEqual([]); expect(ids(d)).toEqual(["asha 2", "ben", "ben 2", "one"]); }
      for (const d of f.hers) expect(H(d).new).toEqual(BLANK);
    });
    it(`the form open with something typed in it: that stays, nothing asks, ${own ? "with" : "without"} a second device of one's own`, async () => {
      const f = await start(own, `open-${own}-abcd-efgh-ijkl-mnop`), typed = { days: ["mon"], goal: 3, unit: "zqtyped" }; f.update(); set(f.A, { new: typed, draft: { name: "half" } });
      on(f.A); expect(await its(f.A, "move").moveNow()).toBe(0); await f.rounds(); add(f.B, "ben 2"); await f.rounds();
      expect(H(f.A).new).toEqual(typed); expect(H(f.A).draft).toEqual({ name: "half" }); expect(ids(f.A)).toEqual(["ben", "ben 2", "one"]); for (const d of f.all) expect(asks(d)).toEqual([]);
      expect(JSON.stringify([...f.B.disk])).not.toContain("zqtyped");
    });
    it(`questions and the note already there go, ${own ? "with" : "without"} a second device of one's own; one about an entry stays`, async () => {
      const f = await start(own, `kept-${own}-abcd-efgh-ijkl-mnop`); f.update(); on(f.A); await its(f.A, "move").moveNow(); await f.rounds();
      const at = Date.now(), q = (path: string, row: string, cell: string, other: unknown, keep: unknown) => ({ id: `q-${path}`, app: "habits", path, row, cell, at, by: "x", keepAt: at, keepBy: "y", other, keep, ids: path });
      const stored = [q("habits/new/days", '["data","habits","new"]', "days", undefined, []), q("habits/new/goal", '["data","habits","new"]', "goal", 0, 0), q("habits/new/unit", '["data","habits","new"]', "unit", "", "")].map((c) => (c.other === undefined ? { ...c, gone: true } : c));
      const note = () => on(f.A).note({ app: "habits", key: "conflicts:habits", title: "Two devices changed Habits", body: "Both versions are kept. Open Conflicts to choose. Changed: habits/new/unit" });
      on(f.A).keepBoth(stored); note(); expect(on(f.A).allConflicts().filter((c: { path: string }) => c.path.startsWith("habits/new"))).toHaveLength(3); await f.rounds(); expect(asks(f.A)).toEqual([]);
      const row = JSON.stringify(["data", "habits", "habits", "one"]); on(f.A).keepBoth([...stored.map((c) => ({ ...c, id: `${c.id}2`, ids: `${c.ids}2` })), q("habits/habits/one/name", row, "name", "Walk", "one")]); await f.rounds();
      expect(asks(f.A)).toEqual(["habits/habits/one/name", "Two devices changed Habits"]);
    });
  }
});
