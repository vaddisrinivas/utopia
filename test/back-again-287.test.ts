// @no-shell
// A value changed and changed back on one device, each time with a sync, while another device of the same person was away: with 2.8.7 on all devices, and with the update to this version in between.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { library287 } from "./support/library287";
import { parseV1 } from "./support/v1";

vi.setConfig({ testTimeout: 90_000 });
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-local-authentication", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));
type Lib = typeof import("@utopia/device/device").library;
type Dev = { disk: Map<string, string>; files?: Map<string, string>; old?: boolean; lib: Lib };
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage, never the next device's or the next test's.
const turn = new AsyncLocalStorage<Dev>(), files = () => turn.getStore()!.files!;
const folder: Store = { name: "t", list: async () => [...files().keys()], read: async (n) => files().get(n) ?? null, write: async (n, t) => void files().set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files().delete(n), url: async (n) => n };
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => (turn.getStore()?.files ? folder : null) }));
const nobody = new Map<string, string>(), here = () => turn.getStore()?.disk ?? nobody;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => here().get(k) ?? null, setItem: (k: string, v: string) => void here().set(k, String(v)), removeItem: (k: string) => void here().delete(k), clear: () => here().clear(), key: (i: number) => [...here().keys()][i] ?? null, get length() { return here().size; } } });

/** How a device's rounds reached the relay: a whole snapshot, or a piece added to it. */
const sent: { by: Dev | undefined; piece: boolean }[] = [], real = globalThis.fetch;
globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { const r = await real(...a); if (a[1]?.method === "PUT" && r.ok) sent.push({ by: turn.getStore(), piece: (JSON.parse(String(a[1].body)) as { delta?: boolean }).delta === true }); return r; }) as typeof fetch;
type Row = { id: string; text: string; done: boolean };
const start = (d: Dev) => turn.run(d, async () => { vi.resetModules(); d.lib = d.old ? ((await old.load("x")).library as unknown as Lib) : (await import("@utopia/device/device")).library; d.lib.syncSoon = (() => undefined) as never; return d; });
/** The device's library, each call as that device. */
const on = (d: Dev): Lib => new Proxy(d.lib, { get: (l, k) => { const v = Reflect.get(l, k) as unknown; return typeof v === "function" ? (...a: unknown[]) => turn.run(d, () => v.apply(l, a)) : v; } });
const app = parseV1({ name: "List", description: "d", utopia: { v: 1, id: "list" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const pause = () => new Promise((r) => setTimeout(r, 4));
const FIRST: Row = { id: "a", text: "Milk", done: false };
let old: Awaited<ReturnType<typeof library287>>, relay = "", server: { close(): void }, n = 0;
beforeAll(async () => {
  old = await turn.run({ disk: new Map(), lib: null as never }, () => library287("x"));
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-back-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
}, 180_000);
afterAll(() => { globalThis.fetch = real; server?.close(); old?.done(); });

const CHANGES: [string, (r: Row) => Row | undefined][] = [["a tick", (r) => ({ ...r, done: true })], ["a text", (r) => ({ ...r, text: "Oat milk" })], ["an entry deleted", () => undefined]];
/** 2.8.7 and this version don't take each other's rounds ("Another of your devices uses a newer Utopia"), so a pair meets once both are updated. */
for (const road of ["relay", "folder"] as const) for (const [who, many, update] of [["two devices on 2.8.7", 2, "never"], ["three devices on 2.8.7", 3, "never"], ["changed on 2.8.7, then both updated", 2, "after"], ["changed on 2.8.7, then all three updated", 3, "after"], ["the first one updated and then changed, the other updated later", 2, "before"], ["the first one updated and then changed, the other two updated later", 3, "before"]] as const) describe(`by ${road}: ${who}`, () => {
  const world = async () => {
    const shared = road === "folder" ? new Map<string, string>() : undefined, code = `back-${++n}-abcd-efgh-ijkl-mnop`, devs: Dev[] = [];
    for (let i = 0; i < many; i++) { const d = await start({ disk: new Map(), files: shared, old: true, lib: null as never }); on(d).setSync({ relay: road === "relay" ? relay : "", code }); devs.push(d); }
    const sync = async (...ds: Dev[]) => { for (const d of ds) { const l = on(d); if (road === "relay") await l.sync(); else await l.syncFolder(); await pause(); } };
    const rows = (d: Dev) => (on(d).data("list") as { items: Row[] }).items, save = (d: Dev, items: Row[]) => void on(d).save("list", { items });
    const [one] = devs; on(one).install(app); save(one, [FIRST, { id: "b", text: "Bread", done: false }]); await sync(...devs, ...devs); expect(devs.map((d) => rows(d).length), "control: it is everywhere").toEqual(devs.map(() => 2));
    expect(devs.flatMap((d) => on(d).conflicts()), "control: nothing is asked at the start").toEqual([]); return { devs, sync, rows, save };
  };
  // quarantine: srinivas until 2027-03-31: 2.8.7 dropped by the owner (2026-12-24); by relay with every device still on 2.8.7, a value changed and changed back does not hold (deleting twice without a restart does)
  for (const [what, change] of CHANGES) for (const times of [1, 2] as const) for (const again of [false, true]) (update === "never" && road === "relay" && !(what === "an entry deleted" && times === 2 && !again) ? it.fails : it)(`${what} changed and changed back${times === 2 ? ", twice" : ""}${again ? ", every device started anew in between" : ""}`, async () => {
    const { devs, sync, rows, save } = await world(), [one, ...others] = devs, was = rows(one), other = was.filter((r) => r.id !== "a");
    if (update === "before") { one.old = false; await start(one); }
    for (let i = 0; i < times; i++) {
      const to = change(FIRST); save(one, to ? was.map((r) => (r.id === "a" ? to : r)) : other); await pause(); await sync(one); if (again) await start(one);
      save(one, was); await pause(); await sync(one); if (again) await start(one);
    }
    const open = (d: Dev) => on(d).conflicts().filter((c) => !c.done).map((c) => `${c.path}: ${JSON.stringify(c.other)} / ${JSON.stringify(c.keep)}`), had = update === "after" ? open(one) : []; // what 2.8.7 asked by itself before the update goes on being asked
    if (update !== "never") for (const d of devs) { d.old = false; await start(d); } else if (again) for (const d of others) await start(d);
    for (let i = 0; i < 3; i++) await sync(...others, one);
    for (const [i, d] of devs.entries()) { expect.soft(rows(d), `device ${i + 1}`).toEqual(was); expect.soft(open(d), `device ${i + 1} asks`).toEqual(had); }
    if (update === "after" && road === "relay") expect(had.length > 0, "control: only a value changed twice, with restarts, is asked about by 2.8.7 itself, on the device it was changed on").toBe(times === 2 && again);
  });
  it("on, off, on: the last one stands", async () => {
    const { devs, sync, rows, save } = await world(), [one, ...others] = devs, was = rows(one);
    if (update === "before") { one.old = false; await start(one); }
    for (const done of [true, false, true]) { save(one, was.map((r) => (r.id === "a" ? { ...r, done } : r))); await pause(); await sync(one); }
    if (update !== "never") for (const d of devs) { d.old = false; await start(d); }
    for (let i = 0; i < 3; i++) await sync(...others, one);
    for (const [i, d] of devs.entries()) expect.soft(rows(d)[0].done, `device ${i + 1}`).toBe(true);
  });
  const LONG = "x".repeat(30_000), long = (id: string): Row => ({ id, text: LONG, done: false });
  if (update !== "never") for (const [what, change] of CHANGES) {
    if (update === "after") it(`${what} changed and changed back, everybody in step each time before the update: nothing changes and nothing is asked`, async () => {
      const { devs, sync, rows, save } = await world(), [one] = devs, was = rows(one), to = change(FIRST);
      for (const items of [to ? was.map((r) => (r.id === "a" ? to : r)) : was.filter((r) => r.id !== "a"), was]) { save(one, items); await pause(); await sync(...devs, ...devs); }
      expect(devs.flatMap((d) => on(d).conflicts()), "control: 2.8.7 asked nothing").toEqual([]); for (const d of devs) { d.old = false; await start(d); } for (let i = 0; i < 3; i++) await sync(...devs.slice(1), one);
      for (const [i, d] of devs.entries()) { expect.soft(rows(d), `device ${i + 1}`).toEqual(was); expect.soft(on(d).conflicts().filter((c) => !c.done), `device ${i + 1} asks`).toEqual([]); }
    });
    if (road === "relay") it.each([["the change in the snapshot, the change back in a piece", [false, true]], ["the change in a piece, the change back in the snapshot", [true, false]], ["both in pieces after a snapshot", [true, true]]] as const)(`${what} changed and changed back with a long history: %s`, async (_, pieces) => {
      const { devs, sync, rows, save } = await world(), [one, ...others] = devs; if (pieces[0]) { save(one, [...rows(one), long("z")]); await sync(...devs, ...devs); }
      const was = rows(one), to = change(FIRST); if (update === "before") { one.old = false; await start(one); await sync(one); } let more: Row[] = [];
      for (const [i, items] of [to ? was.map((r) => (r.id === "a" ? to : r)) : was.filter((r) => r.id !== "a"), was].entries()) {
        if (!pieces[i]) more = [...more, { ...long(`y${i}`), text: LONG + LONG }]; save(one, [...items, ...more]); await pause(); sent.length = 0; await sync(one); expect(sent.map((x) => x.piece), "control: how it was sent").toEqual([pieces[i]]);
      }
      const want = rows(one); for (const d of devs) if (d.old) { d.old = false; await start(d); } for (let i = 0; i < 3; i++) await sync(...others, one);
      for (const [i, d] of devs.entries()) { expect.soft(rows(d).map((r) => [r.id, r.done, r.text.slice(0, 20)]), `device ${i + 1}`).toEqual(want.map((r) => [r.id, r.done, r.text.slice(0, 20)])); expect.soft(on(d).conflicts().filter((c) => !c.done).map((c) => c.path), `device ${i + 1} asks`).toEqual([]); }
    });
  }
  if (road === "relay" && update === "after") it("the first device updated writes the whole history anew, and no older piece is left for the others", async () => {
    const { devs, sync, rows, save } = await world(), [one, ...others] = devs; save(one, [...rows(one), long("z")]); await sync(...devs, ...devs); save(one, rows(one).map((r) => ({ ...r, done: true }))); await sync(one);
    for (const d of devs) { d.old = false; await start(d); } sent.length = 0; await sync(others[0]); expect(sent.map((x) => x.piece)).toEqual([false]);
  });
});
