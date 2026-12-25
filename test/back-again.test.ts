// @no-shell
// A value changed and changed back on one device, each time with a sync, while another device of the same person was away: that one gets what stands now, says nothing and sends nothing back.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { parseV1 } from "./support/v1";

vi.setConfig({ testTimeout: 90_000 });
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
type Lib = typeof import("@utopia/device/device").library;
type Dev = { disk: Map<string, string>; files?: Map<string, string>; lib: Lib };
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage, never the next device's or the next test's.
const turn = new AsyncLocalStorage<Dev>(), files = () => turn.getStore()!.files!;
const folder: Store = { name: "t", list: async () => [...files().keys()], read: async (n) => files().get(n) ?? null, write: async (n, t) => void files().set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files().delete(n), url: async (n) => n };
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => (turn.getStore()?.files ? folder : null) }));
const nobody = new Map<string, string>(), here = () => turn.getStore()?.disk ?? nobody;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => here().get(k) ?? null, setItem: (k: string, v: string) => void here().set(k, String(v)), removeItem: (k: string) => void here().delete(k), clear: () => here().clear(), key: (i: number) => [...here().keys()][i] ?? null, get length() { return here().size; } } });

/** What happens just before a device's next round sends: the relay then refuses it, as its history has moved on, and the round takes what is new and sends again. */
let before: { of: Dev; act: () => Promise<unknown> } | undefined;
const real = globalThis.fetch;
globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { const b = before; if (b && turn.getStore() === b.of && (a[1]?.method ?? "GET") !== "GET") { before = undefined; await b.act(); } return real(...a); }) as typeof fetch;
type Row = { id: string; text: string; done: boolean };
const start = (d: Dev) => turn.run(d, async () => { vi.resetModules(); d.lib = (await import("@utopia/device/device")).library; d.lib.syncSoon = (() => undefined) as never; return d; });
/** The device's library, each call as that device. */
const on = (d: Dev): Lib => new Proxy(d.lib, { get: (l, k) => { const v = Reflect.get(l, k) as unknown; return typeof v === "function" ? (...a: unknown[]) => turn.run(d, () => v.apply(l, a)) : v; } });
const app = parseV1({ name: "List", description: "d", utopia: { v: 1, id: "list" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const pause = () => new Promise((r) => setTimeout(r, 4));
const FIRST: Row = { id: "a", text: "Milk", done: false };
let relay = "", server: { close(): void }, n = 0;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-back-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => { globalThis.fetch = real; server.close(); });

const CHANGES: [string, (r: Row) => Row | undefined][] = [["a tick", (r) => ({ ...r, done: true })], ["a text", (r) => ({ ...r, text: "Oat milk" })], ["an entry deleted", () => undefined]];
for (const road of ["relay", "folder"] as const) for (const many of [2, 3]) describe(`by ${road}, ${many} devices`, () => {
  const world = async () => {
    const shared = road === "folder" ? new Map<string, string>() : undefined, code = `back-${++n}-abcd-efgh-ijkl-mnop`, devs: Dev[] = [];
    for (let i = 0; i < many; i++) { const d = await start({ disk: new Map(), files: shared, lib: null as never }); on(d).setSync({ relay: road === "relay" ? relay : "", code }); devs.push(d); }
    const sync = async (...ds: Dev[]) => { for (const d of ds) { const l = on(d); if (road === "relay") await l.sync(); else await l.syncFolder(); await pause(); } };
    const rows = (d: Dev) => (on(d).data("list") as { items: Row[] }).items, save = (d: Dev, items: Row[]) => void on(d).save("list", { items });
    const [one] = devs; on(one).install(app); save(one, [FIRST, { id: "b", text: "Bread", done: false }]); await sync(...devs, ...devs); expect(devs.map((d) => rows(d).length), "control: it is everywhere").toEqual(devs.map(() => 2));
    expect(devs.flatMap((d) => on(d).conflicts()), "control: nothing is asked at the start").toEqual([]); return { devs, sync, rows, save };
  };
  for (const [what, change] of CHANGES) for (const times of [1, 2] as const) for (const again of [false, true]) it(`${what} changed and changed back${times === 2 ? ", twice" : ""}${again ? ", every device started anew in between" : ""}`, async () => {
    const { devs, sync, rows, save } = await world(), [one, ...others] = devs, was = rows(one), other = was.filter((r) => r.id !== "a");
    for (let i = 0; i < times; i++) {
      const to = change(FIRST); save(one, to ? was.map((r) => (r.id === "a" ? to : r)) : other); await pause(); await sync(one); if (again) await start(one);
      save(one, was); await pause(); await sync(one); if (again) await start(one);
    }
    if (again) for (const d of others) await start(d);
    for (let i = 0; i < 3; i++) await sync(...others, one);
    for (const [i, d] of devs.entries()) { expect.soft(rows(d), `device ${i + 1}`).toEqual(was); expect.soft(on(d).conflicts().filter((c) => !c.done).map((c) => `${c.path}: ${JSON.stringify(c.other)} / ${JSON.stringify(c.keep)}`), `device ${i + 1} asks`).toEqual([]); }
  });
  it("on, off, on: the last one stands", async () => {
    const { devs, sync, rows, save } = await world(), [one, ...others] = devs, was = rows(one);
    for (const done of [true, false, true]) { save(one, was.map((r) => (r.id === "a" ? { ...r, done } : r))); await pause(); await sync(one); }
    for (let i = 0; i < 3; i++) await sync(...others, one);
    for (const [i, d] of devs.entries()) expect.soft(rows(d)[0].done, `device ${i + 1}`).toBe(true);
  });
  if (road === "relay") for (const [what, change] of CHANGES) it(`${what} changed before and changed back in the middle of another device's round, which is refused and sends again`, async () => {
    const { devs, sync, rows, save } = await world(), [one, two] = devs, was = rows(one), other = was.filter((r) => r.id !== "a"), to = change(FIRST), c: Row = { id: "c", text: "Tea", done: false };
    save(one, to ? was.map((r) => (r.id === "a" ? to : r)) : other); await pause(); await sync(one); save(two, [...rows(two), c]); await pause();
    let met = false; before = { of: two, act: async () => { met = true; save(one, was); await pause(); await sync(one); } }; await sync(two); before = undefined; expect(met, "control: it was refused once").toBe(true);
    for (let i = 0; i < 3; i++) await sync(...devs.slice(1), one);
    for (const [i, d] of devs.entries()) { expect.soft(rows(d), `device ${i + 1}`).toEqual([...was, c]); expect.soft(on(d).conflicts().filter((x) => !x.done).map((x) => `${x.path}: ${JSON.stringify(x.other)} / ${JSON.stringify(x.keep)}`), `device ${i + 1} asks`).toEqual([]); }
  });
});
