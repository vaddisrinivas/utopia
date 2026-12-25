// Two devices of one person, each with something half typed in an app that is not on screen: each keeps its own through any number of syncs and a restart; what is saved arrives everywhere.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { quickPrimitives } from "./helpers/quickPrimitives";

type Dev = Map<string, string>;
let cur: Dev = new Map(), screen: string | undefined;
const files = new Map<string, string>(), keys = new Map([["sync", JSON.stringify({ relay: "", code: "abcd-efgh-ijkl" })]]);
const folder: Store = { name: "t", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
quickPrimitives();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? keys.set(n, v) : keys.delete(n)) }));
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
vi.doMock("@utopia/ai/here", async (orig) => ({ ...(await orig<object>()), appOnScreen: () => screen }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.get(k) ?? null, setItem: (k: string, v: string) => void cur.set(k, String(v)), removeItem: (k: string) => void cur.delete(k), clear: () => cur.clear(), key: (i: number) => [...cur.keys()][i] ?? null, get length() { return cur.size; } } });

const load = async () => ({ ...(await import("@utopia/device/device")), ...(await import("@utopia/device/backup")), ...(await import("@utopia/runtime/runtime")), ...(await import("@utopia/runtime/package")) });
let m = await load();
m.library.syncSoon = (() => undefined) as never;
/** Utopia starts again: nothing left in memory. */
const restart = async () => { vi.resetModules(); m = await load(); m.library.syncSoon = (() => undefined) as never; };
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const pkg = (id: string, change: (p: Any) => void = () => undefined) => { const p = JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")) as Any; change(p); return m.parsePackage(p); };
const data = (id: string) => (m.library.data(id) ?? {}) as Any;
let phone: Dev, tablet: Dev;
const on = (d: Dev) => void (cur = d);
const put = async (d: Dev, id: string, change: Any) => { on(d); m.library.save(id, { ...data(id), ...change }); await new Promise((r) => setTimeout(r, 3)); };
const sync = async (...ds: Dev[]) => { for (const d of ds) { on(d); await m.library.syncFolder(); await new Promise((r) => setTimeout(r, 3)); } };
const both = () => sync(phone, tablet, phone, tablet);
const act = async (d: Dev, id: string, name: string, context: Any = {}, into?: string) => {
  on(d); const rt = new m.AppRuntime(m.library.get(id)!, m.library.data(id), { save: ((keep) => (d: never) => void keep(d))(m.screenSave(id)) as never, /* as useApp: screenSave says whether there is more to show, not whether it was stored */ toast: () => undefined, native: async () => undefined });
  if (into) rt.resume([into]);
  const r = await rt.onAction({ action: { name, context } } as never); expect(r.status).not.toBe("rejected");
};
/** Both devices with `id` and its starting data, in step. */
async function pair(id: string, start: Any) {
  files.clear(); screen = undefined; phone = new Map(); tablet = new Map();
  on(phone); m.library.install(pkg(id)); m.library.save(id, start as never);
  await both();
}
beforeEach(() => { screen = undefined; });

const APPS = [
  ["habits", { habits: [{ id: "h", name: "Run" }] }, "habits", (t: string) => ({ draft: { name: t }, new: { days: ["mon"], goal: t.length, unit: t } })],
  ["notes", { pages: [], books: [{ id: "b", title: "Emma" }] }, "books", (t: string) => ({ bd: { title: t, author: t }, ui: { newtag: t } })],
  ["money", { bills: [{ id: "x", name: "Rent", amount: 9 }], budgets: [] }, "bills", (t: string) => ({ bdraft: { name: t, amount: t.length }, mdraft: { amount: t.length }, draft: { name: t }, ui: { eb: "" } })],
] as const;
describe.each(APPS)("%s", (id, start, list, form) => {
  const half = (d: Dev) => { on(d); return Object.fromEntries(Object.keys(form("")).map((k) => [k, data(id)[k]])); };
  it("each device keeps what is half typed there: after a sync, a restart and ten more syncs with entries saved in between", async () => {
    await pair(id, start);
    await put(phone, id, form("on the phone")); await put(tablet, id, form("tablet"));
    const want = [half(phone), half(tablet)];
    await both(); expect([half(phone), half(tablet)]).toEqual(want);
    await restart(); await both(); expect([half(phone), half(tablet)]).toEqual(want);
    for (let i = 0; i < 10; i++) { const d = i % 2 ? phone : tablet; on(d); await put(d, id, { [list]: [...data(id)[list], { id: `n${i}`, name: `new ${i}`, title: `new ${i}` }] }); await both(); }
    expect([half(phone), half(tablet)]).toEqual(want);
    for (const d of [phone, tablet]) { on(d); expect(data(id)[list].map((r: Any) => r.id).sort()).toEqual([...start[list as never] as Any[], ...Array.from({ length: 10 }, (_, i) => ({ id: `n${i}` }))].map((r) => r.id).sort()); }
  });
  it("the other device saves or cancels its form: this one stays; once this one is emptied, the newest arrives again", async () => {
    await pair(id, start);
    await put(phone, id, form("on the phone")); await put(tablet, id, form("tablet")); const want = half(phone); await both();
    const blank = (d: Dev) => { on(d); const s = m.initialData(m.library.get(id)!) as Any; return Object.fromEntries(Object.keys(want).map((k) => [k, s[k]])); };
    await put(tablet, id, blank(tablet)); await both(); expect(half(phone)).toEqual(want);
    await put(phone, id, blank(phone)); await put(tablet, id, form("again")); await both();
    expect(half(phone)).toEqual(half(tablet)); expect(JSON.stringify(half(phone))).toContain("again");
  });
  it("without anything half typed here, and on a new device, the newest form arrives", async () => {
    await pair(id, start);
    await put(tablet, id, form("tablet")); await both(); expect(half(phone)).toEqual(half(tablet));
    const fresh: Dev = new Map(); await sync(fresh); expect(half(fresh)).toEqual(half(tablet));
    await put(tablet, id, form("tablet goes on")); await both(); await sync(fresh); expect([half(phone), half(fresh)]).toEqual([half(tablet), half(tablet)]);
  });
});

it("a goal in an entry and a setting typed straight into the data go on syncing while something is half typed", async () => {
  await pair("money", { bills: [], settings: { currency: "USD" }, goals: [{ id: "g", name: "Trip", target: 100 }] });
  await put(phone, "money", { goals: [{ id: "g", name: "Trip", target: 150 }], settings: { currency: "GBP" }, draft: { name: "half" }, bdraft: { name: "half" } });
  await both();
  await put(tablet, "money", { goals: [{ id: "g", name: "Trip", target: 900 }], settings: { currency: "EUR" } }); await both();
  on(phone); expect([data("money").goals[0].target, data("money").settings.currency, data("money").draft.name, data("money").bdraft.name]).toEqual([900, "EUR", "half", "half"]);
});

describe("an open edit", () => {
  const edit = async () => {
    await pair("money", { bills: [{ id: "x", name: "Rent", amount: 9, day: 1, cat: "Bills" }] });
    await act(phone, "money", "edit_bill", { id: "x", cat: "Bills" });
    await put(phone, "money", { bdraft: { ...data("money").bdraft, name: "Rent and heating" } });
    await both(); // opening the app filled a new field of the entry in: in step before the other device changes it
  };
  const bills = (d: Dev) => { on(d); return data("money").bills.map((b: Any) => [b.name, b.amount]); };
  it("the entry changed elsewhere: untouched fields follow, Save writes only what was typed", async () => {
    await edit(); on(tablet); await put(tablet, "money", { bills: [{ ...data("money").bills[0], amount: 12 }] }); await both();
    await act(phone, "money", "save_bill", {}, "bill"); await both();
    for (const d of [phone, tablet]) expect(bills(d)).toEqual([["Rent and heating", 12]]);
  });
  it("the entry deleted elsewhere: it stays deleted, the text stays, and Save makes a new entry", async () => {
    await edit(); await put(tablet, "money", { bills: [] }); await both(); await both();
    for (const d of [phone, tablet]) expect(bills(d)).toEqual([]);
    on(phone); expect([data("money").bdraft.name, data("money").ui.eb]).toEqual(["Rent and heating", ""]);
    await act(phone, "money", "save_bill", {}, "bill"); await both();
    for (const d of [phone, tablet]) expect(bills(d)).toEqual([["Rent and heating", 9]]);
  });
});

it("a timer started elsewhere arrives beside what is half typed", async () => {
  await pair("timetrack-weekly-hours", { days: [] });
  await put(phone, "timetrack-weekly-hours", { draft: { note: "half" } }); await both();
  on(tablet); await put(tablet, "timetrack-weekly-hours", { ui: { ...data("timetrack-weekly-hours").ui, t0: "2026-12-23T10:00:00Z" } }); await both();
  on(phone); expect([data("timetrack-weekly-hours").draft.note, data("timetrack-weekly-hours").ui.t0]).toEqual(["half", "2026-12-23T10:00:00Z"]);
});
it("half typed before the update that notes it, or in an app that got a new version since: kept", async () => {
  await pair("habits", { habits: [] });
  await put(phone, "habits", { draft: { name: "before" } }); phone.delete("utopia:typed"); await restart();
  await put(tablet, "habits", { draft: { name: "tablet" } }); await sync(tablet, phone, tablet, phone);
  on(phone); expect(data("habits").draft.name).toBe("before");
  m.library.install(pkg("habits", (p) => { p.description = "A newer one"; })); await both();
  on(phone); expect(data("habits").draft.name).toBe("before");
});
it("a restored backup, whole or one app: what is half typed here stays", async () => {
  await pair("habits", { habits: [{ id: "h", name: "Run" }] });
  on(tablet); await put(tablet, "habits", { draft: { name: "tablet" } }); const b = m.parseBackup(m.backupText());
  await put(phone, "habits", { draft: { name: "phone" } });
  for (const how of ["merge", "replace"] as const) { m.restoreBackup(b, how); expect(data("habits").draft.name, how).toBe("phone"); }
  m.restoreApp(b, "habits"); expect(data("habits").draft.name).toBe("phone");
});
