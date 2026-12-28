// Half-filled forms are one device's own: a share that moves (somebody is removed, or it is handed over) leaves them as they are on every device of this person, and nobody is asked about a form nobody filled in.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { localDay } from "@utopia/util/date";
import { keepScreens } from "@utopia/runtime/session/crdt";
import { shareText } from "@utopia/runtime/session/shared";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
const mine = { list: {} as Record<string, string[]>, key: {} as Record<string, string>, me: "" }; // which devices each device has on its list
vi.mock("@utopia/sync/devicesync", async (orig) => ({ ...(await orig<object>()), passRoots: () => mine.list[turn.getStore()?.d ?? mine.me] ?? [], passSigner: () => mine.key[turn.getStore()?.d ?? mine.me] ?? null }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>(), now = ""; // the test's own look; a device's work has its own
const on = (d: string) => { mine.me = d; store = disks.get(d) ?? disks.set(d, new Map()).get(d)!; now = d; if (copies.has(d)) cur = copies.get(d)!; };
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage, never the next device's.
const turn = new AsyncLocalStorage<{ d: string; disk: Map<string, string> }>(), here = () => turn.getStore()?.disk ?? store, as = <T,>(d: string, f: () => T) => turn.run({ d, disk: disks.get(d)! }, f);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => here().get(k) ?? null, setItem: (k: string, v: string) => void here().set(k, String(v)), removeItem: (k: string) => void here().delete(k), clear: () => here().clear(), key: (i: number) => [...here().keys()][i] ?? null, get length() { return here().size; } } });
vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
// A device each with a copy of the whole library of its own: they share no memory, and so carry ids of their own, as real ones do. One module for all would make every edit one hand's, and nothing would ever be asked.
type Copy = { library: typeof import("@utopia/device/device").library; door: typeof import("@utopia/device/shareDoor").door };
const copies = new Map<string, Copy>(); let cur: Copy;
const born = async (d: string) => { on(d); vi.resetModules(); const c = await as(d, async () => ({ library: (await import("@utopia/device/device")).library, door: (await import("@utopia/device/shareDoor")).door })); c.library.syncSoon = (() => undefined) as never; copies.set(d, c); on(d); };
/** What the device that is on has. */
const its = <K extends keyof Copy>(k: K): Copy[K] => new Proxy({} as object, { get: (_t, x) => { const o = cur[k] as object, d = now, v = Reflect.get(o, x) as unknown; return typeof v === "function" ? (...a: unknown[]) => as(d, () => v.apply(o, a)) : v; } }) as Copy[K];
const library = its("library"), door = its("door");

let relay = "", n = 0, server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-form-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

const app = (goal = 0) => parseV1(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8").replace(/"goal": ?0/, `"goal": ${goal}`))), BLANK = { days: [], goal: 0, unit: "" };
type Habits = { habits: { id: string; name: string }[]; new: typeof BLANK; draft: { name: string } };
const H = () => library.data("habits") as unknown as Habits, put = (d: Partial<Habits>) => library.save("habits", { ...H(), ...d } as never);
/** An entry added through the form, which empties it. */
const add = (t: string) => put({ habits: [...(H().habits ?? []), { id: t, name: t }], new: BLANK, draft: { name: "" } });
const round = async (...ds: string[]) => { for (const d of ds) { on(d); await library.sync().catch(() => undefined); } };
const asks = (d: string) => (on(d), [library.conflicts().filter((c) => !c.done).map((c) => c.path), library.inbox().map((x) => x.title).filter((t) => t.startsWith("Two devices"))].flat());
/** Asha's phone and tablet with their own sync (without it there is no tablet: the phone stands in for it), and Ben and Cara who may edit her habits. */
async function people(own: boolean, id = "habits", start = () => { library.install(app()); put({ habits: [] }); add("one"); }) {
  const a = `phone${++n}`, t = own ? `tablet${n}` : a, b = `ben${n}`, c = `cara${n}`, ids: string[] = [];
  for (const d of new Set([a, t, b, c])) await born(d);
  if (own) for (const d of [a, t]) { on(d); library.setSync({ relay, code: `form-${n}-abcd-efgh-ijkl-mnop` }); }
  on(a); start(); await library.share(id, relay, "Asha"); await round(a);
  const text = shareText(library.shareOf(id)!); for (const d of [b, c]) { on(d); await library.join(text, d); ids.push(library.shareOf(id)!.me); }
  await round(a); for (const m of ids) await library.admit(id, m, "editor");
  await round(a, b, c, b, c, t, a, t);
  return { a, t, b, c, ben: ids[0], cara: ids[1] };
}
type Four = Awaited<ReturnType<typeof people>>;
const WAYS: [string, (f: Four, id?: string) => Promise<unknown>][] = [
  ["somebody is removed", async (f, id = "habits") => { on(f.a); await library.removeMember(id, [f.cara]); }],
  ["it is handed over", async (f, id = "habits") => { on(f.a); await door.offer(id, f.ben); await round(f.a, f.b); on(f.b); await door.answer(id, true); }],
];
const MOVES = [true, false].flatMap((own) => WAYS.map(([when, move]) => [when, own ? "with" : "without", move, own] as const));
describe("a form in a shared app", () => {
  it.each(MOVES)("nobody typed in it: it stays, and no question comes from it when %s, %s own sync", async (_, _own, move, own) => {
    const f = await people(own); on(f.b); add("ben"); await round(f.b, f.a, f.t, f.a); await move(f); await round(f.b, f.a, f.b, f.a, f.b, f.a, f.t, f.a);
    for (const d of [f.a, f.t]) { on(d); expect(H().new).toEqual(BLANK); }
    on(f.a); add("asha"); await round(f.a, f.b); on(f.b); add("ben 2"); await round(f.b, f.a, f.a, f.t, f.b); // the phone hands on to her tablet in its next round what a round of the share brought
    for (const d of [f.a, f.t, f.b]) { expect(asks(d)).toEqual([]); on(d); expect(H().habits.map((x) => x.id).sort()).toEqual(["asha", "ben", "ben 2", "one"]); }
  });
  it.each(MOVES)("what is half typed stays where it is typed and goes to nobody else when %s, %s own sync", async (_, _own, move, own) => {
    const f = await people(own), typed = { days: ["mon"], goal: 3, unit: "zqtyped" } as never; on(f.a); put({ new: typed, draft: { name: "half" } });
    await round(f.a, f.t, f.a); await move(f); await round(f.b, f.a, f.b, f.a, f.b, f.a, f.t, f.a);
    on(f.a); expect(H().new).toEqual(typed); expect(H().draft).toEqual({ name: "half" }); on(f.t); expect(H().new).toEqual(typed); // gone on with on one's other device
    on(f.b); expect(JSON.stringify([...store])).not.toContain("zqtyped"); for (const d of [f.a, f.t, f.b]) expect(asks(d)).toEqual([]);
  });
});
describe("without own sync, once a question has made a store", () => {
  it("a round of the share leaves the half-filled form in the store, and own sync switched on later takes it along and asks nothing about it", async () => {
    const f = await people(false), unit = "zqstore", typed = { days: ["mon"], goal: 3, unit } as never; on(f.a); put({ new: typed, draft: { name: "half" } });
    for (const [d, name] of [[f.a, "Walk"], [f.b, "Run"]]) { on(d); put({ habits: H().habits.map((x) => (x.id === "one" ? { ...x, name } : x)) }); } await round(f.b, f.a, f.b, f.a);
    on(f.a); expect(library.conflicts().filter((c) => !c.done).length).toBeGreaterThan(0); expect(store.get("utopia:crdt")).toContain(unit); // or this case shows nothing
    on(f.b); add("ben"); await round(f.b, f.a); on(f.a); expect(H().habits.map((x) => x.id)).toContain("ben"); expect(H().new).toEqual(typed); expect(store.get("utopia:crdt")).toContain(unit); expect(store.get("utopia:syncBase")).toContain(unit);
    const t = `late${n}`; await born(t); for (const d of [f.a, t]) { on(d); library.setSync({ relay, code: `form-late-${n}-abcd-efgh-ijkl-mnop` }); } await round(f.a, t, f.a);
    for (const d of [f.a, t]) { on(d); expect(H().new).toEqual(typed); expect(library.conflicts().filter((c) => !c.done && c.path.startsWith("habits/new"))).toEqual([]); }
    on(f.b); expect(JSON.stringify([...store])).not.toContain(unit);
  });
});
describe("a form shown on a second screen", () => {
  it.each(MOVES)("Envelopes: an entry being split stays as it is while others' entries arrive and when %s, %s own sync", async (_, _own, move, own) => {
    const E = "envelope-budget", D = () => library.data(E) as Record<string, any>, set = (d: object) => library.save(E, { ...D(), ...d } as never), row = (id: string, amount: number) => ({ id, what: id, amount, envelope: ["Groceries"], date: "2026-12-24", photo: "", cleared: false, account: [], note: "" });
    const f = await people(own, E, () => { library.install(parseV1(JSON.parse(readFileSync(`apps/${E}.utopia.json`, "utf8")))); set({ transactions: [row("shop", 50)] }); });
    on(f.a); const { id: _id, ...tx } = row("shop", 50), sdraft = { ...D().sdraft, amount: 20, cat: ["Rent"] }; set({ ui: { ...D().ui, etx: "shop" }, tx, sdraft });
    on(f.b); set({ transactions: [...D().transactions, row("ben", 7)] }); await round(f.b, f.a, f.t, f.a); await move(f, E); await round(f.b, f.a, f.b, f.a, f.b, f.a, f.t, f.a);
    on(f.a); expect(D().ui.etx).toBe("shop"); expect(D().tx).toEqual(tx); expect(D().sdraft).toEqual(sdraft); expect(D().transactions.map((x: { id: string }) => x.id).sort()).toEqual(["ben", "shop"]);
    for (const d of [f.a, f.t, f.b]) expect(asks(d)).toEqual([]);
    on(f.a); set({ transactions: [{ ...row("shop", 30) }, ...D().transactions.filter((x: { id: string }) => x.id !== "shop"), row("rest", 20)] }); await round(f.a, f.b); on(f.b); expect(D().transactions.map((x: any) => [x.id, x.amount]).sort()).toEqual([["ben", 7], ["rest", 20], ["shop", 30]]);
  });
});
describe("one's own devices", () => {
  const later = () => new Promise((ok) => setTimeout(ok, 5));
  const two = async (goal = 0) => { const a = `own${++n}`, t = `own2${n}`; for (const d of [a, t]) await born(d); for (const d of [a, t]) { on(d); library.setSync({ relay, code: `ownf-${n}-abcd-efgh-ijkl-mnop` }); } on(a); library.install(app(goal)); put({ habits: [], new: { ...BLANK, goal } }); if (!goal) add("one"); await round(a, t, a); return { a, t }; };
  it("filled in on one, emptied on the other: what was typed stays, and a form emptied on both asks nothing", async () => {
    const { a, t } = await two(); on(t); put({ new: { ...BLANK, unit: "x" } }); put({ new: BLANK }); on(a); put({ new: { ...BLANK, unit: "cups" } }); await round(t, a, t, a);
    on(a); expect(H().new.unit).toBe("cups"); for (const d of [a, t]) expect(asks(d)).toEqual([]);
  });
  it("one still typing, the other saved and emptied it later: the typed text is in the app where it was typed, and in the question elsewhere", async () => {
    const { a, t } = await two(); on(a); put({ new: { ...BLANK, unit: "cups" } }); on(t); put({ new: { ...BLANK, unit: "miles" } }); await later(); add("run"); await round(a, t, a, t);
    on(a); expect(H().new.unit).toBe("cups"); on(t); const inApp = H().new.unit === "cups", asked = library.conflicts().filter((c) => !c.done && c.path === "habits/new/unit").flatMap((c) => [c.other, c.keep]);
    expect(inApp || asked.includes("cups")).toBe(true); on(t); expect(H().habits.map((x) => x.id)).toContain("run");
  });
  it("a default somebody changed or cleared is their edit; the default itself, an empty field and a deleted form are nobody's", async () => {
    const { a } = await two(5); on(a); const q = (other: unknown, keep: unknown, x: object = {}) => ({ id: `q${JSON.stringify(other)}`, app: "habits", path: "habits/new/goal", row: '["data","habits","new"]', cell: "goal", at: Date.now(), by: "x", keepAt: Date.now(), keepBy: "y", other, keep, ids: `${JSON.stringify(other)}`, ...x });
    library.keepBoth([q(5, 3), q(undefined, 3, { gone: true })] as never); expect(asks(a)).toEqual([]);
    library.keepBoth([q(0, 5), q(7, 5)] as never); expect(library.conflicts().map((c) => c.other).sort()).toEqual([0, 7]); expect(asks(a).join()).toContain("Two devices");
  });
  it("an entry of the app itself still asks, also when one side is empty", async () => {
    const { a, t } = await two(); on(a); put({ habits: [{ id: "one", name: "" }] }); on(t); put({ habits: [{ id: "one", name: "Walk" }] }); await round(a, t, a); expect([...asks(a), ...asks(t)].join()).toMatch(/habits/);
  });
  it("filled in differently on both, both are kept: that may ask", async () => {
    const { a, t } = await two(); for (const [d, unit] of [[a, "cups"], [t, "miles"]]) { on(d); put({ new: { ...BLANK, unit } }); }
    await round(a, t, a); on(a); expect(H().new.unit).toBe("cups"); on(t); expect(H().new.unit).toBe("miles"); expect([...asks(a), ...asks(t)].join()).toMatch(/new\/unit/);
  });
  it("filled in differently on both: the form where it is answered shows the answer, and the first word again after Undo; what was typed since stays", async () => {
    const { a, t } = await two(); for (const [d, unit] of [[a, "cups"], [t, "miles"]] as const) { on(d); put({ new: { ...BLANK, goal: 4, unit } }); }
    await round(a, t, a); on(a); const { id } = library.conflicts().find((c) => c.path === "habits/new/unit" && !c.done)!, q = () => library.conflicts().find((c) => c.id === id)!;
    library.settle(id!, q().other === "miles" ? "other" : "keep"); expect(H().new).toEqual({ ...BLANK, goal: 4, unit: "miles" }); await round(a, t, a); on(a); expect(H().new.unit).toBe("miles");
    library.settle(id!, "undo"); const first = H().new.unit; library.settle(id!, "merge", "cups or miles"); expect(H().new.unit).toBe("cups or miles"); library.settle(id!, "undo"); expect(H().new.unit).toBe(first);
    put({ new: { ...BLANK, unit: "steps" } }); library.settle(id!, "keep"); expect(H().new.unit).toBe("steps");
  });
  it("a date the app put into the form itself that day is nobody's; another day, or a date in an entry, is asked about", async () => {
    const { a } = await two(), id = "billable-hours", at = Date.now() - 864e5, day = (ms: number) => localDay(ms); on(a); library.install(parseV1(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))));
    const q = (cell: string, other: string, row = ["data", id, "inv"]) => ({ id: cell + other, app: id, path: [...row.slice(1), cell].join("/"), row: JSON.stringify(row), cell, at, by: "x", keepAt: at + 1, keepBy: "y", other, keep: "2020-01-01", ids: other });
    library.keepBoth([q("issued", day(at)), q("due", day(at + 14 * 864e5))] as never); expect(library.conflicts()).toEqual([]); expect(asks(a)).toEqual([]);
    library.keepBoth([q("issued", day(at - 864e5)), q("due", day(at)), q("date", day(at), ["data", id, "logs"])] as never); expect(library.conflicts().map((c) => c.path.split("/").pop()).sort()).toEqual(["date", "due", "issued"]);
  });
});
describe("a form, and what others do meanwhile", () => {
  it("what a share brought is on its way to one's own second device at once", async () => {
    const f = await people(true); on(f.b); add("ben"); await round(f.b); on(f.a); let soon = 0; const { library: a } = copies.get(f.a)!, was = a.syncSoon; a.syncSoon = (() => void soon++) as never;
    await round(f.a); a.syncSoon = was; on(f.a); expect(H().habits.map((x) => x.id)).toContain("ben"); expect(soon).toBeGreaterThan(0);
  });
  it("an entry somebody moved to another list while it is edited here is still that entry", () => {
    const row = { id: "x", name: "Milk" }, mine = { items: [row], done: [], ui: { editing: "x" }, draft: { ...row, name: "Oat milk" } }, theirs = { items: [], done: [{ ...row, bought: true }], ui: {}, draft: {} };
    expect((keepScreens({ shop: theirs }, { shop: mine }) as unknown as { shop: typeof mine }).shop).toMatchObject({ draft: { id: "x", name: "Oat milk" }, ui: { editing: "x" } });
    const twin = { shop: { ...mine, log: [row] } } as unknown as { shop: typeof mine }; // the id is in two lists, so its place in the other says nothing of a move
    expect((keepScreens({ shop: { ...theirs, log: [row] } }, twin) as unknown as { shop: typeof mine }).shop.draft).toEqual({ name: "Oat milk" });
  });
});
