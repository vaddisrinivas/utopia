// @vitest-environment jsdom
// Two of one person's devices: a sync (relay, folder, nearby) or a restored backup never replaces the form open here, so Save writes what was typed onto its row.
import { act, cleanup, renderHook } from "@testing-library/react";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { View } from "react-native";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import type { Store } from "@utopia/sync/folder";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
type Dev = { disk: Map<string, string>; keys: Map<string, string>; screen?: () => { app?: string } };
const dev = (): Dev => ({ disk: new Map(), keys: new Map() });
let A = dev(), B = dev(), cur = A;
vi.doMock("@utopia/ai/here", async (orig) => ({ ...(await orig<object>()), setHere: (h: () => { app?: string }) => void (cur.screen = h), clearHere: () => void (cur.screen = undefined), appOnScreen: () => cur.screen?.().app })); // each device has its own screen
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
let folderOn = false;
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => (folderOn ? folder : null) }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.disk.get(k) ?? null, setItem: (k: string, v: string) => void cur.disk.set(k, String(v)), removeItem: (k: string) => void cur.disk.delete(k), clear: () => cur.disk.clear(), key: (i: number) => [...cur.disk.keys()][i] ?? null, get length() { return cur.disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { makeBackup, restoreBackup, restoreApp } = await import("@utopia/device/backup");
library.syncSoon = () => undefined as never; // rounds run when a test says so
const subscribe = library.onSynced;
library.onSynced = (f) => { const on = cur; return subscribe(() => cur === on && f()); }; // a screen belongs to its device
const { useApp } = await import("../src/shell/useApp");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { screenSave } = await import("@utopia/device/device");
const here = await vi.importActual<typeof import("@utopia/ai/here")>("@utopia/ai/here");

const ID = "group-expenses";
let relay = "", close = () => {};
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-own-"));
  process.env.RELAY_RATE = "100000"; // one address for every test device: the per-IP limit is not what is tested here
  const { relay: r } = await import("../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  close = () => void r.close();
});
afterAll(() => close());

type Row = { id: string; what: string; amount: number; payer: string };
const row = (id: string, what: string): Row => ({ id, what, amount: 10, payer: "me" });
const wait = () => new Promise((r) => setTimeout(r, 200));
const data = () => library.data(ID) as any;
const whats = () => Object.fromEntries((data().expenses as Row[]).map((r) => [r.id, r.what]));
const on = (d: Dev) => void (cur = d);
type Via = "relay" | "folder" | "nearby";
let code = "";
const round: Record<Via, () => Promise<unknown>> = {
  relay: () => library.sync(), // the whole round, screens told, as the app runs it
  folder: () => library.sync(),
  nearby: async () => { const to = cur, other = to === A ? B : A; on(other); const theirs = library.nearWire(); on(to); library.nearTake(theirs); },
};
/** Both devices with the same two rows, in step by `via`. */
async function pair(via: Via) {
  A = dev(); B = dev(); files.clear(); code = `own-${Math.random().toString(36).slice(2)}`;
  for (const d of [A, B]) {
    on(d);
    folderOn = via === "folder";
    library.setSync({ relay: via === "folder" ? "" : relay, code });
    library.install(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8"))));
    library.grant(ID);
    if (d === A) library.save(ID, { members: [{ label: "Me", value: "me" }], expenses: [row("x1", "Cabin"), row("x2", "Gas")] } as never);
    await round[via]();
  }
  on(A); await round[via]();
}
/** A's open form on row x1 with typed, unsaved text. */
async function typing() {
  on(A);
  const h = renderHook(() => useApp(ID));
  await act(async () => void (await wait()));
  await act(async () => { await h.result.current.runtime!.onAction({ action: { name: "edit", context: { id: "x1" } } } as never); });
  await act(async () => { h.result.current.runtime!.write("/draft/what", "Cabin by me"); });
  expect(data().draft.what, "typed text is already stored").toBe("Cabin by me");
  return h;
}
type Screen = Awaited<ReturnType<typeof typing>>;
const save = async (h: Screen) => act(async () => { await h.result.current.runtime!.onAction({ action: { name: "save", context: {} } } as never); await wait(); });
/** B changes its copy (its own form open on x2) and sends it; A's round brings it. */
async function theirs(via: Via, change: (d: any) => void) {
  on(B);
  const d = structuredClone(data());
  d.draft = { ...d.draft, what: "Their typing" }; d.ui = { ...d.ui, editing: "x2" };
  change(d);
  await new Promise((r) => setTimeout(r, 5)); // newer than what A typed
  library.save(ID, d);
  if (via !== "nearby") await round[via]();
  on(A);
  await act(async () => { await round[via](); await wait(); });
}

describe.each(["relay", "folder", "nearby"] as Via[])("an open form and a %s round", (via) => {
  it.each([
    ["another row changes", (d: any) => { d.expenses[1].what = "Fuel"; }, { x1: "Cabin by me", x2: "Fuel" }, 10],
    ["only their draft is newer", () => undefined, { x1: "Cabin by me", x2: "Gas" }, 10],
    ["the same row changes", (d: any) => { d.expenses[0].what = "Cabin by them"; d.expenses[0].amount = 99; d.expenses[0].tag = "theirs"; }, { x1: "Cabin by me", x2: "Gas" }, 99],
  ] as const)("%s: typed text lands on row 1, theirs stays", async (_n, change, want, amount) => {
    await pair(via);
    const h = await typing();
    await theirs(via, change);
    expect([h.result.current.runtime!.current, data().draft.what, data().ui.editing, (h.result.current.runtime!.data as any).draft.what]).toEqual(["add", "Cabin by me", "x1", "Cabin by me"]);
    await save(h);
    expect(whats()).toEqual(want);
    // a field nobody typed in follows B's row into the form, so Save keeps it
    expect(data().expenses[0].amount).toBe(amount);
    if (amount === 99) expect(data().expenses[0].tag).toBe("theirs");
    cleanup();
    on(A); await round[via]();
    on(B); await round[via]();
    expect(whats()).toEqual(want);
    expect(data().draft?.what, "B keeps its own form").not.toBe("Cabin by me");
  });
});

it("a new device takes the other's screen state", async () => {
  await pair("relay");
  on(A); library.save(ID, { ...data(), draft: { what: "half typed" }, ui: { editing: "x1" } }); await round.relay();
  const fresh = dev(); on(fresh); library.setSync({ relay, code }); await round.relay();
  expect(data().draft.what).toBe("half typed");
});

it("a streak or best score kept under stats still follows you", async () => {
  await pair("relay");
  on(B); library.save(ID, { ...data(), stats: { best: 7 } }); await round.relay();
  on(A); library.save(ID, { ...data(), note: "x" }); await round.relay();
  expect(data().stats.best).toBe(7);
});

const form = { draft: { what: "mine" }, ui: { editing: "x1" } };
const theirForm = { draft: { what: "theirs" }, ui: { editing: "x2" } };
it("an app that is not on screen takes the newest; one just closed takes it at the next round, and the kept value is never sent back", async () => {
  await pair("relay");
  on(B); library.save(ID, { ...data(), ...form }); await round.relay();
  on(A); await round.relay();
  expect(data().draft.what, "not on screen").toBe("mine");
  on(B); library.save(ID, { ...data(), ...theirForm }); await round.relay();
  on(A); A.screen = () => ({ app: ID }); await round.relay();
  expect(data().draft.what, "on screen: kept").toBe("mine");
  library.save(ID, { ...data(), note: "a change of A's own" }); await round.relay();
  on(B); await round.relay();
  expect(data().draft.what, "the kept value is not a new change").toBe("theirs");
  on(A); A.screen = undefined; await round.relay();
  expect(data().draft.what, "closed: the newest").toBe("theirs");
});
it("a screen that goes away late does not clear the one that replaced it", () => {
  const a = () => ({ path: "/app/a", app: "a" }), b = () => ({ path: "/app/b", app: "b" });
  here.setHere(a); here.setHere(b); here.clearHere(a);
  expect(here.appOnScreen()).toBe("b");
  here.clearHere(b);
  expect(here.appOnScreen()).toBeUndefined();
});

const pkg = (file: string) => parsePackage(JSON.parse(readFileSync(file, "utf8")));
const habitsNew = "apps/habits.utopia.json", habitsOld = "test/fixtures/habits-2.8.7.utopia.json";
/** Runs one action as an open screen of `file` would, on this device's stored data. */
async function act1(app: string, file: string, name: string, context: Record<string, unknown> = {}) {
  let took = true; const keep = screenSave(app, (d) => (took = library.save(app, d) !== false)); // as useApp.ts: false from `screenSave` itself only says there is nothing to show again
  const rt = new AppRuntime(pkg(file), library.data(app) as never, { save: (d) => { took = true; keep(d); return took; }, toast: () => undefined, native: async () => undefined });
  const r = await rt.onAction({ action: { name, context } } as never);
  expect(r.status, `${app} ${name} ${JSON.stringify(r.errors)}`).not.toBe("rejected");
}
const habit = (id: string) => (library.data("habits") as any).habits.find((h: any) => h.id === id);
const tick = (file: string, id: string) => act1("habits", file, "check", habit(id));
const newDay = (file: string) => act1("habits", file, "check", { do: "newday" });
const today = () => new Date().toLocaleDateString("sv");
/** Both devices hold the same habits, last started long ago. */
async function habitsPair() {
  await pair("relay");
  for (const d of [A, B]) {
    on(d); library.install(pkg(habitsNew)); library.grant("habits");
    if (d === A) library.save("habits", { $version: 1, habits: [{ id: "h1", name: "Water", done: true, streak: 4 }, { id: "h2", name: "Read", done: false, streak: 2 }], log: [], ui: { day: "", lastDay: "2026-01-01" }, stats: { lastDay: "2026-01-01" } } as never);
    await round.relay();
  }
  on(A); await round.relay();
}

it("Start new day on A, a tick on B that had Habits open the whole time: A's day stays, nothing is cleared, B's tick is there", async () => {
  await habitsPair();
  on(B);
  const open = renderHook(() => useApp("habits"));
  await act(async () => void (await wait()));
  on(A); await newDay(habitsNew); await round.relay();
  on(B); await act(async () => { await round.relay(); await wait(); });
  await act(async () => { await open.result.current.runtime!.onAction({ action: { name: "check", context: habit("h2") } } as never); await wait(); });
  await round.relay();
  on(A); await round.relay();
  for (const d of [A, B]) {
    on(d);
    const x = library.data("habits") as any;
    expect([x.stats.lastDay, habit("h1").done, habit("h2").done]).toEqual([today(), false, true]);
  }
  on(B); await newDay(habitsNew);
  expect(habit("h2").done, "pressing Start new day again clears nothing").toBe(true);
});

it.each([["2.8.7 first", habitsOld, habitsNew], ["new first", habitsNew, habitsOld]])("with a 2.8.7 copy of Habits on one device (%s) no tick is lost", async (_n, first, second) => {
  await habitsPair();
  on(A); await newDay(first); await tick(first, "h2"); await round.relay();
  on(B); await round.relay(); await newDay(second);
  expect(habit("h2").done).toBe(true);
  await round.relay(); on(A); await round.relay();
  expect(habit("h2").done).toBe(true);
});

it.each([["habits", "lastDay", "2026-03-04"], ["pair-up", "best", 11], ["quiz-streak", "best", 7]] as const)("%s: a saved ui.%s arrives under stats on opening the new version", (app, key, value) => {
  const rt = new AppRuntime(pkg(`apps/${app}.utopia.json`), { ui: { [key]: value } } as never, {});
  expect((rt.data as any).stats[key]).toBe(value);
});

it("Pair Up: the better score from A stays on both after a worse game on B, which had it open", async () => {
  const up = "apps/pair-up.utopia.json";
  await pair("relay");
  /** The last pair of a game that took `moves` + 1 moves. */
  const finish = (moves: number) => {
    const d = structuredClone(library.data("pair-up") ?? {}) as any;
    const board = [{ id: "c0", s: "a", row: 0, up: true, done: false }, { id: "c1", s: "a", row: 0, up: false, done: false }];
    library.save("pair-up", { ...d, $version: 1, board, games: d.games ?? [], ui: { ...d.ui, first: "c0", firstS: "a", second: "", wait: false, moves, pairs: 7 } });
    return act1("pair-up", up, "flip", board[1]);
  };
  for (const d of [A, B]) { on(d); library.install(pkg(up)); library.grant("pair-up"); await round.relay(); }
  const best = () => (library.data("pair-up") as any).stats.best;
  on(B); B.screen = () => ({ app: "pair-up" });
  on(A); await finish(9); await round.relay();
  expect(best()).toBe(10);
  on(B); await round.relay(); await finish(30); await round.relay();
  expect(best()).toBe(10);
  on(A); await round.relay();
  expect(best()).toBe(10);
});

it("a timer started on another device is seen by the open app, and a press stops it rather than starting over it", async () => {
  const app = "timetrack-weekly-hours", file = `apps/${app}.utopia.json`;
  await pair("relay");
  for (const d of [A, B]) { on(d); library.install(pkg(file)); library.grant(app); await round.relay(); }
  const all = () => library.data(app) as any;
  on(B); library.save(app, { days: [], ui: { editing: "x" } }); B.screen = () => ({ app }); await round.relay();
  on(A); await round.relay(); await act1(app, file, "timer_toggle");
  const t0 = all().ui.t0;
  expect(t0).toBeTruthy();
  await round.relay();
  on(B); await round.relay();
  expect([all().ui.t0, all().ui.editing], "the timer arrives, the form stays").toEqual([t0, "x"]);
  const before = all().days.length;
  await act1(app, file, "timer_toggle");
  expect([all().days.length, all().ui.t0]).toEqual([before + 1, ""]);
});

const BESTS = [["fitness", "stats"], ["fitness", "run_stats"], ["learning-lab", "stats"], ["lexi-hunt", "stats"], ["quiz-streak", "stats"], ["run-pace-log", "stats"]] as const;
const top = (app: string) => AppRuntime.values(pkg(`apps/${app}.utopia.json`), library.data(app) as never) as any;
it.each(BESTS)("%s %s: two devices play before a sync, the higher best stays", async (app, key) => {
  await pair("relay");
  for (const d of [A, B]) { on(d); library.install(pkg(`apps/${app}.utopia.json`)); library.grant(app); await round.relay(); }
  const set = (v: number) => library.save(app, { ...(library.data(app) ?? {}), $version: pkg(`apps/${app}.utopia.json`).utopia.dataVersion, [key]: { best: v }, records: [{ id: `r${v}`, of: key, v }] } as never);
  on(A); set(9);
  await new Promise((r) => setTimeout(r, 5));
  on(B); set(4); // newer and lower
  await round.relay(); on(A); await round.relay(); on(B); await round.relay();
  for (const d of [A, B]) { on(d); expect(top(app).view[`top_${key}`]).toBe(9); }
});
it.each(BESTS)("%s %s: every new best is also put on record, and an old one on opening the new version", (app, key) => {
  const u = JSON.parse(readFileSync(`apps/${app}.utopia.json`, "utf8")).utopia;
  const lists: any[][] = [];
  const walk = (o: unknown): void => { if (Array.isArray(o)) lists.push(o); if (o && typeof o === "object") Object.values(o).forEach(walk); };
  walk(u.actions);
  for (const l of lists) l.forEach((op, i) => { if (op?.path === `/${key}/best` && op.op === "add") expect(l[i + 1]?.path, `${app} ${key}`).toBe("/records"); });
  const rt = new AppRuntime(pkg(`apps/${app}.utopia.json`), { [key]: { best: 8 } } as never, {});
  expect((rt.data as any).records).toContainEqual(expect.objectContaining({ of: key, v: 8 }));
});
it("Pair Up: two games before a sync, the fewer moves stays the best", async () => {
  await pair("relay");
  for (const d of [A, B]) { on(d); library.install(pkg("apps/pair-up.utopia.json")); library.grant("pair-up"); await round.relay(); }
  const played = (id: string, moves: number) => library.save("pair-up", { ...(library.data("pair-up") ?? {}), $version: 1, stats: { best: moves }, games: [{ id, moves, date: "2026-12-01" }] } as never);
  on(A); played("ga", 10);
  await new Promise((r) => setTimeout(r, 5));
  on(B); played("gb", 30);
  await round.relay(); on(A); await round.relay(); on(B); await round.relay();
  for (const d of [A, B]) { on(d); expect(top("pair-up").view.top_stats).toBe(10); }
});

// An open edit of a row that lacks a field the app has a default for: a reload must not fill the default in, or Save writes it onto the row.
describe.each(["merge", "replace", "one app", "sync"] as const)("%s reloading an open edit", (how) => {
  it("adds nothing to the form", async () => {
    await pair("relay");
    const b = makeBackup();
    const h = await typing();
    const before = structuredClone(data().draft);
    expect(Object.keys(before)).not.toContain("date");
    if (how === "sync") await theirs("relay", (d) => { d.expenses[1].what = "Fuel"; });
    else await act(async () => { how === "one app" ? restoreApp(b, ID) : restoreBackup(b, how); await wait(); });
    await act(async () => { await wait(); });
    expect(JSON.parse(JSON.stringify((h.result.current.runtime!.data as any).draft)), "as stored: an unset choice reads [null] after a reload").toEqual(JSON.parse(JSON.stringify(before)));
    await save(h);
    expect((data().expenses as any[]).find((r) => r.id === "x1").date ?? undefined, "no date is made up").toBeUndefined();
  });
});

describe("a backup restored while a form is open", () => {
  it.each(["merge", "replace", "one app"] as const)("%s keeps this device's form", async (how) => {
    await pair("relay");
    on(A); library.save(ID, { ...data(), draft: { what: "old typing", note: "old note" }, ui: { editing: "x2" } });
    const b = makeBackup();
    const h = await typing();
    const before = structuredClone(data());
    await act(async () => { how === "one app" ? restoreApp(b, ID) : restoreBackup(b, how); await wait(); });
    expect([data().draft, data().ui]).toEqual([before.draft, before.ui]);
    await save(h);
    expect(whats()).toEqual({ x1: "Cabin by me", x2: "Gas" });
  });
});

// Random: a few hundred short histories of saves, typing and nearby rounds on two devices.
it("random: a round never changes what is typed here, and saved rows end the same on both", async () => {
  let seed = 1;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const saved = () => JSON.stringify([...(data().expenses as Row[])].sort((a, b) => a.id.localeCompare(b.id)).map((r) => Object.entries(r).sort()));
  const form = (gone = false) => JSON.stringify([data().draft, gone ? { ...data().ui, editing: "" } : data().ui]), has = (id: unknown) => (data().expenses as Row[]).some((r) => r.id === id);
  // the one change: the row being edited was deleted elsewhere, so what is typed is a new entry from then on
  const sync = () => { const id = data().ui?.editing, there = has(id), here = form(), fresh = form(true); return round.nearby().then(() => expect(form(), `seed ${seed}`).toBe(there && !has(id) ? fresh : here)); };
  const start = Date.now();
  let cases = 0;
  for (; cases < 250; cases++) {
    await pair("nearby");
    A.screen = B.screen = () => ({ app: ID });
    for (let step = 0; step < 6; step++) {
      on(rnd(2) ? A : B);
      const d = structuredClone(data()), list = d.expenses as Row[], at = list.length ? list[rnd(list.length)] : undefined, op = rnd(6), v = `v${cases}.${step}`;
      if (op === 0) await sync();
      else {
        if (op === 1) list.push(row(`n${cases}-${step}`, v));
        else if (op === 2 && at) at.what = v;
        else if (op === 3 && at) list.splice(list.indexOf(at), 1);
        else if (op === 4) { d.ui = { ...d.ui, editing: at?.id ?? "" }; d.draft = { ...d.draft, what: v }; }
        else d.draft = { ...d.draft, note: v };
        library.save(ID, d);
      }
    }
    for (const dev of [A, B, A]) { on(dev); await sync(); }
    const mine = saved();
    on(B);
    expect(saved(), `case ${cases}`).toBe(mine);
  }
  expect(cases, `${Date.now() - start} ms`).toBe(250);
}, 120_000);
