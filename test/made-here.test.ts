// @no-shell
// What a person changed on this device is theirs, whichever way it was changed: next to another device's change of the same place it stands or is asked about, on every device, also where that change came in several pieces.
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
type Dev = { disk: Map<string, string>; files?: Map<string, string>; lib: Lib; backup: typeof import("@utopia/device/backup") };
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage, never the next device's or the next test's.
const turn = new AsyncLocalStorage<Dev>(), files = () => turn.getStore()!.files!;
const folder: Store = { name: "t", list: async () => [...files().keys()], read: async (n) => files().get(n) ?? null, write: async (n, t) => writing(async () => void files().set(n, t)), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files().delete(n), url: async (n) => n };
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => (turn.getStore()?.files ? folder : null) }));
const nobody = new Map<string, string>(), here = () => turn.getStore()?.disk ?? nobody;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => here().get(k) ?? null, setItem: (k: string, v: string) => void here().set(k, String(v)), removeItem: (k: string) => void here().delete(k), clear: () => here().clear(), key: (i: number) => [...here().keys()][i] ?? null, get length() { return here().size; } } });

/** What happens to a device's next write: `act` runs just before it, it never gets out ("no way there"), or it does and the answer is lost. */
let next: { of: Dev; act?: () => Promise<unknown>; fails?: "no way there" | "the answer is lost" } | undefined;
const writing = async <T>(f: () => Promise<T>): Promise<T> => { const x = next; if (!x || turn.getStore() !== x.of) return f(); next = undefined; await x.act?.(); if (x.fails === "no way there") throw new TypeError("Failed to fetch"); const r = await f(); if (x.fails) throw new TypeError("Failed to fetch"); return r; };
const real = globalThis.fetch;
globalThis.fetch = (async (...a: Parameters<typeof fetch>) => ((a[1]?.method ?? "GET") === "GET" ? real(...a) : writing(() => real(...a)))) as typeof fetch;
type Row = { id: string; text: string; done: boolean };
const start = (d: Dev) => turn.run(d, async () => { vi.resetModules(); d.lib = (await import("@utopia/device/device")).library; d.backup = await import("@utopia/device/backup"); d.lib.syncSoon = (() => undefined) as never; return d; });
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

const MINE = "Soy milk", THEIRS = "Oat milk";
for (const road of ["relay", "folder"] as const) for (const many of [2, 3]) describe(`by ${road}, ${many} devices`, () => {
  const world = async () => {
    const shared = road === "folder" ? new Map<string, string>() : undefined, code = `back-${++n}-abcd-efgh-ijkl-mnop`, devs: Dev[] = [];
    for (let i = 0; i < many; i++) { const d = await start({ disk: new Map(), files: shared, lib: null as never, backup: null as never }); on(d).setSync({ relay: road === "relay" ? relay : "", code }); devs.push(d); }
    const sync = async (...ds: Dev[]) => { for (const d of ds) { const l = on(d); if (road === "relay") await l.sync(); else await l.syncFolder(); await pause(); } };
    const rows = (d: Dev) => (on(d).data("list") as { items: Row[] }).items, save = (d: Dev, items: Row[]) => void on(d).save("list", { items });
    const [one] = devs; on(one).install(app); save(one, [FIRST, { id: "b", text: "Bread", done: false }]); await sync(...devs, ...devs); expect(devs.map((d) => rows(d).length), "control: it is everywhere").toEqual(devs.map(() => 2));
    expect(devs.flatMap((d) => on(d).conflicts()), "control: nothing is asked at the start").toEqual([]); return { devs, sync, rows, save };
  };
  type World = Awaited<ReturnType<typeof world>>;
  const say = (w: World, d: Dev, text: string) => w.save(d, w.rows(d).map((r) => (r.id === "a" ? { ...r, text } : r)));
  /** After some rounds: the same on every device, and each of these texts stands or is asked about. */
  const kept = async (w: World, texts: string[], devs = w.devs) => {
    for (let i = 0; i < 4; i++) await w.sync(...devs.slice(1), devs[0]!);
    const seen = devs.map((d) => [w.rows(d).find((r) => r.id === "a")?.text, on(d).conflicts().filter((c) => !c.done).map((c) => [c.path, c.other, c.keep])] as const);
    for (const [i, x] of seen.entries()) { expect.soft(x[0], `device ${i + 1} shows what the first does`).toBe(seen[0]![0]); for (const t of texts) expect.soft(JSON.stringify(x), `device ${i + 1} has "${t}"`).toContain(t); }
  };
  for (const first of ["mine", "theirs"] as const) for (const sent of ["not sent yet", "no way there", "the answer is lost"] as const) for (const again of [false, true]) it(`both changed one text, ${first} first; mine: ${sent}${again ? ", and the app closed since" : ""}`, async () => {
    const w = await world(), [one, two] = w.devs as [Dev, Dev], theirs = async () => { say(w, one, THEIRS); await pause(); };
    if (first === "theirs") await theirs(); say(w, two, MINE); await pause(); if (sent !== "not sent yet") { next = { of: two, fails: sent }; await w.sync(two).catch(() => undefined); expect(next, "control: it failed").toBeUndefined(); }
    if (first === "mine") await theirs(); await w.sync(one); if (again) await start(two); await kept(w, [MINE, THEIRS]);
  });
  for (const when of ["before", "between", "after"] as const) for (const again of [false, true]) it(`changed here ${when} another device changed the same text and changed it back, each sent by itself${again ? ", the app closed since" : ""}: mine isn't lost unasked`, async () => {
    const w = await world(), [one, two] = w.devs as [Dev, Dev], mine = async () => { say(w, two, MINE); await pause(); };
    if (when === "before") await mine(); say(w, one, THEIRS); await pause(); await w.sync(one); if (when === "between") await mine(); say(w, one, FIRST.text); await pause(); await w.sync(one); if (when === "after") await mine(); if (again) await start(two); await kept(w, [MINE]);
  });
  it("changed here, and the change back comes with the second try of a refused round: mine isn't lost unasked", async () => {
    const w = await world(), [one, two] = w.devs as [Dev, Dev]; say(w, one, THEIRS); await pause(); await w.sync(one); say(w, two, MINE); await pause();
    let met = false; next = { of: two, act: async () => { met = true; say(w, one, FIRST.text); await pause(); await w.sync(one); } }; await w.sync(two); expect(met, "control: something was written meanwhile").toBe(true); await kept(w, [MINE]);
  });
  const WAYS: [string, (w: World, d: Dev) => unknown][] = [
    ["a kept version put back", (_, d) => on(d).restore("list", on(d).history("list").find((h) => JSON.stringify(h.data).includes(MINE))!.at)],
    ["a backup brought in", (_, d) => { const b = JSON.parse(d.disk.get("test:backup")!); turn.run(d, () => d.backup.restoreApp(b, "list")); }],
    ["a step of an app", (_, d) => on(d).change("list", (x: unknown) => ({ items: (x as { items: Row[] }).items.map((r) => (r.id === "a" ? { ...r, text: MINE } : r)) }) as never)],
  ];
  for (const [how, act] of WAYS) for (const back of [false, true]) it(`changed here by ${how}, while another device changed the same text${back ? " and changed it back" : ""}: mine isn't lost unasked`, async () => {
    const w = await world(), [one, two] = w.devs as [Dev, Dev]; say(w, two, MINE); on(two).keep("list", "test"); two.disk.set("test:backup", JSON.stringify(turn.run(two, () => two.backup.makeBackup()))); say(w, two, FIRST.text); await pause(); await w.sync(...w.devs, ...w.devs);
    expect(w.devs.flatMap((d) => on(d).conflicts()), "control: nothing is asked before").toEqual([]); say(w, one, THEIRS); await pause(); await w.sync(one); if (back) { say(w, one, FIRST.text); await pause(); await w.sync(one); }
    await act(w, two); expect(w.rows(two).find((r) => r.id === "a")!.text, "control: it is changed here").toBe(MINE); await pause(); await kept(w, back ? [MINE] : [MINE, THEIRS]);
  });
  if (many === 2) for (const back of [false, true]) it(`a phone copied from another one, name and all: each one's change stands or is asked about${back ? ", next to a change made and taken back" : ""}`, async () => {
    const w = await world(), [one, two] = w.devs as [Dev, Dev], twin = await start({ disk: new Map(two.disk), files: two.files, lib: null as never, backup: null as never });
    if (back) { say(w, one, THEIRS); await pause(); await w.sync(one); say(w, one, FIRST.text); await pause(); await w.sync(one); }
    say(w, two, MINE); say(w, twin, "Rice milk"); await kept(w, [MINE, "Rice milk"], [one, two, twin]);
  });
});
