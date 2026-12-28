// Attack on managed devices after the merge of DEVICES and KEYS (lane ATTACK4): new ways. Same set-up as attack4-managed.test.ts.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseV1 } from "./support/v1";

vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off
const erase = vi.hoisted(() => ({ left: [] as string[], all: 0 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => globalThis.localStorage.getItem(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`secret:${n}`, v) : globalThis.localStorage.removeItem(`secret:${n}`)), secretStays: async () => false, dropSecret: async () => undefined }));
vi.mock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => true, check: async () => true }));
vi.mock("@utopia/sync/webPasskey", async (orig) => ({ ...(await orig<object>()), passkeyOn: () => true, webPasskeySupported: async () => true, webPasskey: async () => "ok" })); // the app's own lock asks for the passkey itself
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.mock("@utopia/native/erase", async (orig) => { const o = await orig<typeof import("@utopia/native/erase")>(); return { ...o, eraseWorkspace: async (ws: string) => (erase.left.length ? erase.left : o.eraseWorkspace(ws)), eraseAll: async () => { erase.all++; store.clear(); return []; } }; });
const place = vi.hoisted(() => ({ on: false, files: new Map<string, unknown>() }));
vi.mock("@utopia/sync/store", async (orig) => { const o = await orig<typeof import("@utopia/sync/store")>(), f = place.files; return { ...o, openFolder: async (ask?: boolean) => (place.on ? { name: "Folder", list: async () => [...f.keys()], read: async (n: string) => (typeof f.get(n) === "string" ? f.get(n) : null), write: async (n: string, x: string) => void f.set(n, x), readBytes: async (n: string) => (typeof f.get(n) === "string" ? null : f.get(n) ?? null), writeBytes: async (n: string, b: Uint8Array) => void f.set(n, b), remove: async (n: string) => void f.delete(n), url: async () => null } : o.openFolder(ask)) }; });
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
const on = (d: string) => (store = disks.get(d) ?? disks.set(d, new Map()).get(d)!);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const say = (...x: unknown[]) => void process.stderr.write(`SAID ${x.map(String).join(" ")}\n`);
vi.setConfig({ testTimeout: 120_000 });
const { library } = await import("@utopia/device/device");
const { desk } = await import("@utopia/device/deviceDesk");
await import("@utopia/device/deskHere");
const ws = await import("@utopia/device/workspace");
const { indexId, shareOf } = await import("@utopia/device/workspaceShare");
const team = await import("@utopia/device/workspaceShare");
const { heldBy, limitsFor, mayOpen, managedIn } = await import("@utopia/net/rules");
const { hostAllowed } = await import("@utopia/net/egress");
library.syncSoon = (() => undefined) as never;

let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-managed-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
beforeEach(() => { disks.clear(); Object.assign(erase, { left: [], all: 0 }); place.on = false; place.files.clear(); });
afterEach(() => vi.useRealTimers());

const app = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Column", children: [] }] } }] } as never);
const put = (id: string, ...text: string[]) => { if (!library.get(id)) library.install(app(id)); library.save(id, { items: text.map((t) => ({ id: t, text: t })) }); };
const sync = async (...ds: string[]) => { for (const d of ds) { on(d); await library.sync().catch(() => false); } };
const both = async () => { await sync("shop", "till", "shop", "till"); };
/** The shop's owner and a till at the counter that joined through a group's QR. */
async function managed(limits: object = { scope: "workspace", hosts: ["shop.example"] }) {
  on("shop"); put("stock", "tea"); const w = ws.create("Shop");
  team.stateOf("stock"); (await import("@utopia/runtime/perms")).workspaces.set({ ...(await import("@utopia/runtime/perms")).workspaces.get(w)!, apps: ["stock"] });
  await team.share(w, relay);
  const group = (await desk()!.saveGroup({ ws: w, id: "", name: "Counter", limits: limits as never })) as string, link = await desk()!.invite(w, group);
  on("till"); put("diary", "private"); await library.join(link, "Till").catch(() => undefined);
  await sync("shop"); on("shop");
  const ask = desk()!.asking(w)[0]!; expect(ask).toMatchObject({ name: "Till", group });
  await desk()!.letIn({ ws: w, id: ask.id });
  await sync("till", "shop", "till");
  on("till"); expect(library.get("stock")).toBeFalsy(); expect(desk()!.asked()).toMatchObject({ wsName: "Shop", limits }); // nothing of the workspace before "Agree"
  await desk()!.agree(true);
  await both(); await both();
  on("till"); expect(library.get("stock")).toBeTruthy(); expect(desk()!.asked()).toBeNull();
  return { w, m: ask.id, group };
}
const shows = (m: string) => { on("shop"); return desk()!.devices().find((d) => d.id === m); };
/** Another workspace, owned on device `by`, that the till joins as managed. */
async function second(by: string, name: string, limits: object, till = "till") {
  on(by); if (!library.get(`${by}-app`)) put(`${by}-app`, "x"); const w = ws.create(name); ws.assign(w, `${by}-app`, true); await team.share(w, relay);
  const g = (await desk()!.saveGroup({ ws: w, id: "", name, limits: limits as never })) as string, link = await desk()!.invite(w, g);
  on(till); await library.join(link, "Till").catch(() => undefined); await sync(by); on(by); const m = desk()!.asking(w)[0]!.id; await desk()!.letIn({ ws: w, id: m });
  await sync(till); on(till); await desk()!.agree(true); await sync(by, till, by, till);
  return { w, m };
}
const day = (n: number) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(Date.now() + n * 864e5); };

/** What the relay answers to the device `d`: "old" shows what was kept while recording. */
const wire = globalThis.fetch, seen = new Map<string, Response>(); let tape: "" | "keep" | "old" = "", whose = "";
globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
  const me = store === disks.get(whose), get = (i?.method ?? "GET") === "GET", key = String(u);
  if (me && get && tape === "old" && seen.has(key)) return seen.get(key)!.clone();
  const r = await wire(u, i); if (me && get && tape === "keep") seen.set(key, r.clone()); return r;
}) as typeof fetch;
beforeEach(() => { tape = ""; seen.clear(); });
const colleague = async (w: string, name = "colleague") => { on("shop"); const { link: l } = await (await import("@utopia/device/shareDoor")).door.invite(indexId(w)); on(name); await library.join(l, name).catch(() => undefined); await sync("shop"); on("shop"); const id = Object.keys(library.shareAsks(indexId(w)))[0]!; await library.admit(indexId(w), id, "editor"); await sync(name, "shop", name); return id; };
const copy = (from: string, to: string) => disks.set(to, new Map(disks.get(from)!));
const order = async (d: string, w: string, m: string, what: "lock" | "unlock" | "erase") => { on(d); return desk()!.order({ ws: w, id: m }, what).then(() => "given", (e: Error) => `refused: ${e.message}`); };
const at = (d: string, w: string) => { on(d); return { held: !!heldBy(), opens: !!mayOpen("stock"), stock: !!library.get("stock"), diary: JSON.stringify(library.data("diary") ?? null).includes("private"), managed: managedIn().includes(w) }; };
const FREE = { held: false, opens: true, stock: true, diary: true, managed: true }, LOCKED = { ...FREE, held: true, opens: false };

describe("a manager who is replaced", () => {
  for (const what of ["erase", "lock"] as const) it(`an old device of the former owner, which hasn't heard of the hand-over, can't ${what} once the till knows the new one`, async () => {
    const { w, m } = await managed({ scope: "all" }), k = await colleague(w); on("shop"); copy("shop", "old"); await library.handOver(indexId(w), k); await sync("colleague", "colleague", "till", "till");
    on("till"); expect(shareOf(w)!.owner).not.toBe(undefined); say(`the old one's ${what}:`, await order("old", w, m, what)); await sync("old", "till", "till", "old", "till"); expect(at("till", w)).toEqual(FREE); expect(erase.all).toBe(0);
  });
  it("with a lock on: it holds through the hand-over, the former owner can't lift it, the new one can", async () => {
    const { w, m } = await managed({ scope: "all" }), k = await colleague(w); await order("shop", w, m, "lock"); await sync("till", "shop"); on("shop"); copy("shop", "old"); await library.handOver(indexId(w), k); await sync("till", "colleague", "colleague", "till", "till", "shop"); expect(at("till", w)).toEqual(LOCKED);
    say("the former owner:", await order("shop", w, m, "unlock")); await sync("shop", "till", "till"); expect(at("till", w)).toEqual(LOCKED);
    say("their old device:", await order("old", w, m, "unlock")); await sync("old", "till", "till"); expect(at("till", w)).toEqual(LOCKED);
    say("the new owner:", await order("colleague", w, m, "unlock")); await sync("colleague", "till", "till"); expect(at("till", w)).toEqual(FREE);
  });
  it("the till was away through a lock, a hand-over, an unlock by the new owner and new limits", async () => {
    const { w, m, group } = await managed({ scope: "all" }), k = await colleague(w); await order("shop", w, m, "lock"); on("shop"); await library.handOver(indexId(w), k); await sync("shop", "colleague", "colleague"); await order("colleague", w, m, "unlock"); await desk()!.saveGroup({ ws: w, id: group, name: "Front", limits: { scope: "all", hosts: ["new.example"] } }); await sync("colleague");
    day(40); await sync("till", "till"); expect(at("till", w)).toEqual(FREE); expect(hostAllowed("https://new.example", "stock")).toBe(true); expect(hostAllowed("https://other.example", "stock")).toBe(false);
  });
  it("handed over twice while locked: the third owner can lift it", async () => {
    const { w, m } = await managed({ scope: "all" }), k = await colleague(w), k3 = await colleague(w, "third"); await order("shop", w, m, "lock"); await sync("till"); on("shop"); await library.handOver(indexId(w), k); await sync("colleague", "colleague", "third", "till"); on("colleague"); await library.handOver(indexId(w), k3); await sync("third", "third", "till", "till", "third"); expect(at("till", w)).toEqual(LOCKED);
    say("the third:", await order("third", w, m, "unlock")); await sync("third", "till", "till"); expect(at("till", w)).toEqual(FREE);
  });
});

describe("orders in the wrong order", () => {
  it("a relay that shows the lock again after the unlock doesn't lock", async () => {
    const { w, m } = await managed({ scope: "all" }); await order("shop", w, m, "lock"); whose = "till"; tape = "keep"; await sync("till", "till"); expect(at("till", w)).toEqual(LOCKED); expect(seen.size).toBeGreaterThan(0); tape = ""; await order("shop", w, m, "unlock"); await sync("till", "till"); expect(at("till", w)).toEqual(FREE);
    tape = "old"; await sync("till", "till"); expect(at("till", w)).toEqual(FREE); tape = ""; await sync("till"); expect(at("till", w)).toEqual(FREE);
  });
  it("old limits shown again don't loosen the new ones", async () => {
    const { w, group } = await managed({ scope: "all", hosts: ["loose.example"] }); whose = "till"; tape = "keep"; await sync("till", "till"); tape = ""; on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "all", hosts: [] } }); await sync("shop", "till"); on("till"); expect(hostAllowed("https://loose.example", "stock")).toBe(false); tape = "old"; await sync("till", "till"); on("till"); expect(hostAllowed("https://loose.example", "stock")).toBe(false);
  });
  for (const then of ["lock", "unlock"] as const) it(`an erase the till hasn't heard yet isn't lost by a ${then} given after it`, async () => {
    const { w, m } = await managed(); say("erase", await order("shop", w, m, "erase")); say(`then ${then}:`, await order("shop", w, m, then)); say("the shop reads", JSON.stringify(shows(m)?.order)); await sync("shop", "till", "till", "shop", "till"); expect(at("till", w)).toMatchObject({ stock: false, diary: true });
  });
  it("two devices of the owner give a lock and an unlock at once: both show the same in the end, and it can still be lifted", async () => {
    const { w, m } = await managed({ scope: "all" }), { approveDevice, answerMatch, asks, turnOn } = await import("@utopia/sync/devicesync"), cfg = { relay, code: `shop-two-${Math.random()}` };
    on("shop"); library.setSync(cfg); await turnOn(cfg, "Shop", () => library.syncRelay()); on("shop2"); library.setSync(cfg); await sync("shop2"); on("shop"); await approveDevice(cfg, (await asks(cfg))[0]!.id); await sync("shop2"); on("shop2"); await answerMatch(cfg, "yes", async () => undefined); await sync("shop2", "shop", "shop2", "shop", "shop2");
    on("shop2"); say("the second device manages:", JSON.stringify(desk()!.places()), desk()!.devices().filter((d) => d.ws).map((d) => d.name).join(",")); if (!desk()!.places().length) return;
    await order("shop", w, m, "lock"); say("the second, which hasn't heard it:", await order("shop2", w, m, "unlock")); await sync("shop2", "shop", "shop2", "shop", "till", "till", "shop", "shop2", "shop");
    const what = (d: string) => (on(d), desk()!.devices().find((x) => x.id === m)!.order?.what); const a = what("shop"), b = what("shop2"); say("shop", a, "shop2", b, "till", JSON.stringify(at("till", w))); expect.soft(b).toBe(a); expect.soft(at("till", w).held).toBe(a === "lock");
    await order("shop", w, m, "lock"); await sync("shop", "shop2", "till", "till"); expect.soft(at("till", w)).toEqual(LOCKED); await order("shop2", w, m, "unlock"); await sync("shop2", "till", "till"); expect(at("till", w)).toEqual(FREE);
  });
});

describe("two workspaces on one device", () => {
  it("one erases while the other's lock is on: only the first one's data goes, the lock stays and can be lifted", async () => {
    const { w, m } = await managed({ scope: "all" }), o = await second("friend", "Friends", { scope: "all" }); await order("shop", w, m, "lock"); await sync("till"); await order("friend", o.w, o.m, "erase"); await sync("friend", "till", "till", "friend");
    on("till"); expect(library.get("friend-app")).toBeFalsy(); expect(at("till", w)).toEqual(LOCKED); expect(erase.all).toBe(0); await order("shop", w, m, "unlock"); await sync("till"); say("after one round", JSON.stringify(at("till", w))); await sync("shop", "till", "till"); expect(at("till", w)).toEqual(FREE);
  });
  it("the one whose lock is on erases: its lock goes with it, the other's things and the person's stay and open", async () => {
    const { w, m } = await managed({ scope: "all" }), o = await second("friend", "Friends", { scope: "all" }); await order("shop", w, m, "lock"); await sync("till"); await order("shop", w, m, "erase"); await sync("shop", "till", "till", "shop");
    on("till"); expect({ stock: !!library.get("stock"), friend: !!library.get("friend-app"), opens: !!mayOpen("friend-app"), diary: !!mayOpen("diary"), held: !!heldBy() }).toEqual({ stock: false, friend: true, opens: true, diary: true, held: false }); expect(managedIn()).toEqual([o.w]);
  });
  it("the person leaves the one that locks: no way round the lock without the other hearing nothing", async () => {
    const { w, m } = await managed({ scope: "all" }), o = await second("friend", "Friends", { scope: "all" }); await order("friend", o.w, o.m, "lock"); await sync("till"); on("till"); say("leaving the locking one:", await desk()!.leave(o.w).then(() => "left", (e: Error) => e.message)); say("then", JSON.stringify(at("till", w))); expect(managedIn()).toContain(w);
    await order("shop", w, m, "lock"); await sync("till", "till"); expect(!!heldBy()).toBe(true);
  });
});

/** The till's person has a tablet of their own, device keys on. */
async function own() {
  const { approveDevice, answerMatch, asks, info, turnOn } = await import("@utopia/sync/devicesync"), code = `till-own-${Math.random()}`, cfg = { relay, code };
  on("till"); library.setSync(cfg); await turnOn(cfg, "Till", () => library.syncRelay()); on("tablet"); library.setSync(cfg); await sync("tablet"); on("till"); await approveDevice(cfg, (await asks(cfg))[0]!.id); await sync("tablet"); on("tablet"); await answerMatch(cfg, "yes", async () => undefined); await sync("tablet", "till", "tablet", "till");
  on("tablet"); return { tablet: info(cfg).me };
}
describe("starting over in the middle of being managed", () => {
  for (const locked of [false, true]) it(`the till takes a new sync code${locked ? " while the shop's lock is on" : ""}: still managed, the lock and limits hold, nothing of the shop goes into the new place`, async () => {
    const { w, m, group } = await managed(), { tablet } = await own(); on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "all", hosts: ["shop.example"] } }); await sync("shop", "till"); on("till"); await desk()!.agree(true); await sync("till", "shop", "till"); const over = await import("@utopia/device/startOver"); if (locked) { await order("shop", w, m, "lock"); await sync("till"); }
    on("till"); const was = library.syncConfig()!.code; let said = ""; try { over.startOver([tablet]); await over.takeNewCode(); } catch (e) { said = (e as Error).message; } say("starting over:", said || "went", "new code:", library.syncConfig()!.code !== was); await sync("till", "till", "shop", "till");
    expect(at("till", w)).toEqual(locked ? LOCKED : FREE); on("till"); expect(hostAllowed("https://other.example", "diary")).toBe(false); expect(JSON.stringify(library.nearWire())).not.toContain("tea");
    if (locked) { await order("shop", w, m, "unlock"); await sync("till", "till"); expect(at("till", w)).toEqual(FREE); } await order("shop", w, m, "erase"); await sync("till", "till"); expect(at("till", w)).toMatchObject({ stock: false, diary: true }); expect(erase.all).toBe(0);
  });
  it("only the workspace is managed: the till's person takes a new sync code; the lock and limits hold, the erase still comes, nothing of the shop goes into the new place", async () => {
    const { w, m } = await managed(), { tablet } = await own(), over = await import("@utopia/device/startOver"); await order("shop", w, m, "lock"); await sync("till"); on("till"); const was = library.syncConfig()!.code; over.startOver([tablet]); expect(await over.takeNewCode()).toBe(true); expect(library.syncConfig()!.code).not.toBe(was); await sync("till", "till", "shop", "till"); say("in the middle", JSON.stringify(at("till", w)), "step", over.startingOver()?.step);
    expect(at("till", w)).toMatchObject({ opens: false, stock: true, diary: true, managed: true }); expect(hostAllowed("https://other.example", "stock")).toBe(false); expect(JSON.stringify(library.nearWire())).not.toContain("tea");
    await order("shop", w, m, "unlock"); await sync("shop", "till", "till"); expect(at("till", w)).toEqual(FREE); await order("shop", w, m, "erase"); await sync("shop", "till", "till"); expect(at("till", w)).toMatchObject({ stock: false, diary: true }); expect(erase.all).toBe(0);
  });
  it("the owner starts over: the till stays managed, and an order still comes", async () => {
    const { w, m } = await managed({ scope: "all" }), { turnOn } = await import("@utopia/sync/devicesync"), over = await import("@utopia/device/startOver"), cfg = { relay, code: `shop-own-${Math.random()}` }; on("shop"); library.setSync(cfg); await turnOn(cfg, "Shop", () => library.syncRelay()); await sync("shop", "till");
    on("shop"); over.startOver([]); say("new code taken:", await over.takeNewCode()); await sync("shop", "till", "shop"); on("shop"); expect(desk()!.devices().map((d) => d.id)).toContain(m); say(await order("shop", w, m, "lock")); await sync("shop", "till", "till"); expect(at("till", w)).toEqual(LOCKED); await order("shop", w, m, "unlock"); await sync("till"); say("after one round", JSON.stringify(at("till", w))); await sync("shop", "till", "till"); expect(at("till", w)).toEqual(FREE);
  });
});

describe("erased while offline", () => {
  it("off for 40 days with things typed: opens until it hears it, then the shop's data goes and the person's stays; the shop is told of what wasn't sent", async () => {
    const { w, m } = await managed(); on("till"); put("stock", "tea", "typed offline"); await order("shop", w, m, "erase"); await sync("shop"); day(40); expect(at("till", w).stock).toBe(true); await sync("till", "till", "shop", "shop"); expect(at("till", w)).toMatchObject({ stock: false, diary: true, managed: false }); on("shop"); say("the shop reads", JSON.stringify(shows(m) ?? "off the list"), "inbox", library.inbox().map((x) => `${x.title}: ${x.body}`).join(" / "));
    expect([...disks.get("till")!.values()].some((v) => v.includes("typed offline"))).toBe(false);
  });
  it("the deleting fails at first: nothing opens meanwhile, and the next round ends it", async () => {
    const { w, m } = await managed(); await order("shop", w, m, "erase"); erase.left = ["stock"]; await sync("till", "shop"); const mid = at("till", w); say("in the middle", JSON.stringify(mid), "the shop reads", JSON.stringify(shows(m)?.order)); expect.soft(mid.opens && mid.stock).toBe(false); erase.left = []; await sync("till", "till", "shop"); expect(at("till", w)).toMatchObject({ stock: false, diary: true });
  });
  it("the app is killed in the middle of the erase and starts again: it ends, and only the workspace is gone", async () => {
    const { w, m } = await managed(); await order("shop", w, m, "erase"); on("till"); const s = store, set = s.set.bind(s), del = s.delete.bind(s); let left = 6; const dying = <T extends unknown[], R>(f: (...a: T) => R) => (...a: T): R => { if (left-- <= 0) throw new Error("killed"); return f(...a); };
    s.set = dying(set) as never; s.delete = dying(del) as never; await library.sync().catch(() => undefined); s.set = set as never; s.delete = del as never; say("after the kill", JSON.stringify(at("till", w))); await sync("till", "till", "shop", "till"); expect(at("till", w)).toMatchObject({ stock: false, diary: true }); expect(erase.all).toBe(0);
  });
  it("erased, then asked in again and let in: the old erase doesn't strike again", async () => {
    const { w, m, group } = await managed(); await order("shop", w, m, "erase"); await sync("till", "till", "shop", "shop"); on("shop"); const link = await desk()!.invite(w, group); on("till"); await library.join(link, "Till").catch((e: Error) => say("join:", e.message)); await sync("shop"); on("shop"); const q = desk()!.asking(w)[0]!; await desk()!.letIn({ ws: w, id: q.id }); await sync("till"); on("till"); await desk()!.agree(true); await both(); await both(); expect(at("till", w)).toEqual(FREE);
  });
});
describe("a lock after an erase that left something (DEVICES allows it again)", () => {
  it("the erase left the app there, then a lock: the shop's data still goes once deleting works, and nothing opens before", async () => {
    const { w, m } = await managed(); await order("shop", w, m, "erase"); erase.left = ["stock"]; await sync("till", "shop"); on("shop"); say("left:", JSON.stringify(shows(m)?.order)); say("lock:", await order("shop", w, m, "lock")); await sync("till"); erase.left = []; await sync("till", "shop", "till", "shop"); const now = at("till", w); say("after:", JSON.stringify(now)); expect.soft(now.opens && now.stock, "opens").toBe(false); expect(now.stock, "still there").toBe(false);
  });
  it("and unlocked after it: the app that should have been erased doesn't open again", async () => {
    const { w, m } = await managed(); await order("shop", w, m, "erase"); erase.left = ["stock"]; await sync("till", "shop"); await order("shop", w, m, "lock"); await sync("till", "shop"); say("unlock:", await order("shop", w, m, "unlock")); erase.left = []; await sync("till", "shop", "till", "shop"); const now = at("till", w); say("after:", JSON.stringify(now)); expect(now.opens && now.stock).toBe(false);
  });
});

describe("the questions in the shop's app stay off the person's own devices", () => {
  const items = (id: string, text: string) => library.save(id, { items: [{ id: "a", text }] }), wait = () => new Promise((r) => setTimeout(r, 5));
  /** Each device under its own name before its round: here one process plays them all, and two edits under one name count as one hand's, which asks nothing. */
  const sync = async (...ds: string[]) => { for (const d of ds) { on(d); library.nearWire(); await library.sync().catch(() => false); } }, both = () => sync("shop", "till", "shop", "till");
  /** The shop and the till change the same line at once. */
  const clash = async (n = "") => { on("shop"); items("stock", `line${n}`); await both(); on("shop"); items("stock", `SHOPS${n}`); await wait(); on("till"); items("stock", `TILLS${n}`); await sync("till", "shop", "till", "shop", "till", "shop", "till"); };
  const asked = (d: string, id = "stock") => { on(d); return library.conflicts().filter((c) => c.app === id && !c.done); };
  const disk = (d: string) => JSON.stringify([...disks.get(d)!]), OF_SHOP = /SHOPS|TILLS/;
  /** As a device wrote it before: the question lies in its own sync store. */
  const before = async (d: string, id: string, a: string, b: string) => {
    const crdt = await import("@utopia/runtime/session/crdt"); on(d); const s = crdt.load(JSON.parse(store.get("utopia:crdt")!));
    crdt.record(s, crdt.differ({ data: { [id]: { items: [{ id: "a", text: a }] } } } as never, { data: { [id]: { items: [{ id: "a", text: b }] } } } as never));
    store.set("utopia:crdt", JSON.stringify(s.getMergeableContent()));
  };

  it("neither version reaches the person's tablet, the folder, a device nearby or a backup; the shop has the question too", async () => {
    await managed(); await own(); await clash(); await sync("tablet", "till", "tablet"); place.on = true;
    expect(asked("till"), "asked on the till").toHaveLength(1); expect(JSON.stringify(asked("till"))).toMatch(/SHOPS[^]*TILLS|TILLS[^]*SHOPS/);
    expect.soft(disk("tablet"), "the tablet").not.toMatch(OF_SHOP); on("tablet"); expect.soft(library.conflicts()).toEqual([]);
    on("till"); expect.soft(JSON.stringify(library.nearWire()), "nearby, relay, folder and cloud take this").not.toMatch(OF_SHOP); expect.soft(store.get("utopia:crdt")).not.toMatch(OF_SHOP);
    await library.syncFolder(); expect(place.files.size, "control: the folder is in use").toBeGreaterThan(0); expect.soft(JSON.stringify([...place.files])).not.toMatch(OF_SHOP);
    expect.soft(JSON.stringify((await import("@utopia/device/backup")).makeBackup())).not.toMatch(OF_SHOP);
    expect(asked("shop"), "asked in the shop").toHaveLength(1); expect(JSON.stringify(asked("shop"))).toMatch(/SHOPS[^]*TILLS|TILLS[^]*SHOPS/);
  });
  it("answered on the till: the shop gets the line that was chosen, and the tablet nothing", async () => {
    await managed(); await own(); await clash(); const [q] = asked("till"), other = JSON.stringify(q!.other).includes("SHOPS") ? "SHOPS" : "TILLS"; expect(JSON.stringify(library.data("stock"))).not.toContain(other);
    library.settle(q!.id!, "other"); expect(JSON.stringify(library.data("stock"))).toContain(other); expect(asked("till")).toEqual([]); expect(library.conflicts().filter((c) => c.done), "Settled recently").toHaveLength(1);
    await sync("till", "shop", "till", "tablet"); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain(other); expect(disk("tablet")).not.toMatch(OF_SHOP);
    on("till"); library.settle(q!.id!, "undo"); expect(asked("till")).toHaveLength(1); expect(JSON.stringify(library.data("stock"))).not.toContain(other);
  });
  for (const [by, to] of [["shop", "till"], ["till", "shop"]] as const) it(`answered on the ${by}: the question closes on the ${to} too, with the same line, and nothing of it goes to the tablet`, async () => {
    await managed(); await own(); await clash(); expect(asked(to)).toHaveLength(1); const [q] = asked(by); library.settle(q!.id!, "other"); const line = JSON.stringify(library.data("stock")?.items);
    await sync(by, to, by, to, "till", "tablet"); expect(asked(to)).toEqual([]); expect(asked(by)).toEqual([]); on(to); expect(JSON.stringify(library.data("stock")?.items)).toBe(line); expect(disk("tablet")).not.toMatch(OF_SHOP); expect(disks.get("till")!.get("utopia:crdt") ?? "").not.toMatch(OF_SHOP);
  });
  it("taken out of the workspace by the person and put into a shared one of their own: refused, and nothing of it goes to those people", async () => {
    const { w } = await managed(); on("till"); const own = ws.create("Mine"); ws.assign(own, "diary", true); await team.share(own, relay); team.takeOut(w, "stock"); expect(() => team.add(own, "stock")).toThrow(/belongs to a workspace that someone else manages/);
    const other = ws.create("Later"); ws.assign(other, "stock", true); await team.share(other, relay); expect(team.indexOf(other).apps.map((a) => a.id)).not.toContain("stock");
    const { workspaces } = await import("@utopia/runtime/perms"); workspaces.set({ ...workspaces.get(own)!, apps: ["diary", "stock"] }); const { takeHome } = await import("@utopia/device/shareRounds"); expect([takeHome("stock"), takeHome("diary")], "the round itself, whatever the record says").toEqual([undefined, own]);
    const { door } = await import("@utopia/device/shareDoor"), { link } = await door.invite(indexId(own)); on("friend"); await library.join(link, "Friend").catch(() => undefined); await sync("till"); on("till"); await library.admit(indexId(own), Object.keys(library.shareAsks(indexId(own)))[0]!, "editor"); await sync("till", "friend", "till", "friend");
    on("friend"); expect(JSON.stringify(library.data("diary")), "control").toContain("private"); expect(library.get("stock")).toBeFalsy(); on("till"); team.putBack(w, "stock"); expect(team.indexOf(w).apps.map((a) => a.id)).toContain("stock");
  });
  it("the stored keys are lost: a link of the same owner lets it back in after a new yes, with what wasn't sent; a made-up link doesn't", async () => {
    const { w, group } = await managed(); on("till"); const owner = shareOf(w)!.owner; put("stock", "tea", "NOT SENT"); store.delete("secret:share"); expect([shareOf(w), managedIn()]).toEqual([null, [w]]);
    const { newShare, shareText } = await import("@utopia/runtime/session/shared"), fake = shareText({ ...newShare(relay, indexId(w)), owner }); await expect(library.join(fake, "Till")).rejects.toThrow(/belongs to a workspace that someone else manages/); expect(shareOf(w)).toBeNull();
    on("shop"); const link = await desk()!.invite(w, group); on("till"); await library.join(link, "Till").catch(() => undefined); await sync("shop"); on("shop"); await desk()!.letIn({ ws: w, id: desk()!.asking(w)[0]!.id }); await sync("till"); on("till"); expect(managedIn()).toEqual([w]);
    expect(desk()!.asked()).toMatchObject({ wsName: "Shop" }); await desk()!.agree(true); await both(); await both(); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("NOT SENT"); on("till"); expect([JSON.stringify(library.data("stock")).includes("NOT SENT"), mayOpen("stock"), desk()!.asked()]).toEqual([true, true, null]);
  });
  it("an older share of the person's own on an app that is the workspace's: nobody can be taken out of it or get it handed over, for both would send the entries under a new code", async () => {
    await managed(); const { newShare } = await import("@utopia/runtime/session/shared"); on("till"); const old = { ...newShare(relay, "stock"), name: "Till" }; library.setShare("stock", old);
    await expect(library.removeMember("stock", [])).rejects.toThrow(/belongs to a workspace that someone else manages/); await expect(library.handOver("stock", "m2")).rejects.toThrow(/belongs to a workspace that someone else manages/); expect(library.shareOf("stock")!.code).toBe(old.code);
    await library.share("diary", relay, "Till"); const code = library.shareOf("diary")!.code; await library.removeMember("diary", []); expect(library.shareOf("diary")!.code, "control: the person's own").not.toBe(code);
  });
  it("the owner comes back after the person went on without them: the workspace's apps were open and usable all along and stayed in, and now everything holds as before, with what was typed meanwhile", async () => {
    const { w } = await managed({ scope: "all", hosts: ["shop.example"] }), { goOn, managers } = await import("@utopia/net/manage"), other = "https://other.example"; on("till"); expect(hostAllowed(other, "diary")).toBe(false);
    day(40); const k = `utopia:rules:${w}`; store.set(k, JSON.stringify({ ...JSON.parse(store.get(k)!), days: 30 })); goOn(w); expect([mayOpen("stock"), hostAllowed(other, "diary"), hostAllowed(other, "stock")]).toEqual([true, true, false]);
    put("stock", "tea", "MEANWHILE"); await expect(library.share("stock", relay, "Till")).rejects.toThrow(/belongs to a workspace/); expect(() => ws.leave(w)).toThrow(/manages this device/); await sync("till"); on("till"); expect([managers()[0]!.free, mayOpen("stock")], "the owner is still away").toEqual([true, true]);
    await both(); await both(); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("MEANWHILE"); on("till");
    expect([managers()[0]!.free, hostAllowed(other, "diary"), hostAllowed("https://shop.example", "diary"), mayOpen("stock"), desk()!.asked()]).toEqual([false, false, true, true, null]); expect(JSON.stringify(library.data("stock"))).toContain("MEANWHILE");
  });
  it("without a manager, on a phone set up from a backup: the workspace's apps open once the relay has answered, not before, and it goes on without a manager", async () => {
    const { w } = await managed(), { goOn, managers } = await import("@utopia/net/manage"), { heardHere } = await import("@utopia/net/rules"), was = { ...heardHere }, asked = new Set<string>(), real = globalThis.fetch; await both(); on("till");
    const k = `utopia:rules:${w}`; store.set(k, JSON.stringify({ ...JSON.parse(store.get(k)!), days: 30 })); goOn(w); Object.assign(heardHere, { has: (x: string) => asked.has(x), add: (x: string) => void asked.add(x) });
    try {
      expect([mayOpen("stock"), mayOpen("diary")]).toEqual([false, true]); globalThis.fetch = (async () => { throw new TypeError("offline"); }) as typeof fetch; await sync("till"); on("till"); expect(mayOpen("stock"), "no answer").toBe(false);
      globalThis.fetch = real; await sync("till"); on("till"); expect([mayOpen("stock"), managers()[0]!.free]).toEqual([true, true]);
    } finally { globalThis.fetch = real; Object.assign(heardHere, was); }
  });
  it("without a manager a lock its owner gave stays, on the workspace's apps only", async () => {
    const { w, m } = await managed(), { goOn } = await import("@utopia/net/manage"); await order("shop", w, m, "lock"); await sync("till", "till"); on("till"); expect([mayOpen("stock"), mayOpen("diary")]).toEqual([false, true]);
    const k = `utopia:rules:${w}`; store.set(k, JSON.stringify({ ...JSON.parse(store.get(k)!), days: 30 })); goOn(w); expect([mayOpen("stock"), mayOpen("diary")]).toEqual([false, true]);
  });
  it("answering who owns an older share of one's own, on an app that is the workspace's now, sends none of its entries to another code", async () => {
    await managed(); const { newShare } = await import("@utopia/runtime/session/shared"), { door } = await import("@utopia/device/shareDoor"); on("till"); const t = { by: "x", key: "k", code: "c", at: 1, n: 1, heir: false, heirs: {} }, old = { ...newShare(relay, "stock"), role: "editor" as const, name: "Till" };
    library.setShare("stock", { ...old, both: t } as never); await expect(door.follow("stock", true)).rejects.toThrow(/belongs to a workspace that someone else manages/);
    library.setShare("stock", { ...old, both: t, was: { ...t, owner: old.owner, code: "before" } } as never); await expect(door.follow("stock", false)).rejects.toThrow(/belongs to a workspace that someone else manages/); expect(library.shareOf("stock")!.code).toBe(old.code);
  });
  it("an older share of one's own, on an app that is the workspace's now, ends on the relay too, so the people in it are told", async () => {
    await managed(); const { newShare, space } = await import("@utopia/runtime/session/shared"); on("till"); const old = { ...newShare(relay, "stock"), name: "Till" };
    library.setShare("stock", old as never); await sync("till", "till"); on("till"); expect(library.shareOf("stock")).toBeNull();
    expect(((await (await fetch(`${relay}/s/${space(old.code).id}`)).json()) as { rev: number }).rev, "the close is there").toBeGreaterThan(0);
  });
  it("an erased device leaves the workspace's people once it said so", async () => {
    const { w, m } = await managed(); expect(await order("shop", w, m, "erase")).toBe("given"); await sync("till", "shop", "till", "shop"); on("shop");
    expect(library.sharedBase(indexId(w)).members![m]).toBeUndefined(); expect(desk()!.devices().find((d) => d.id === m), "the list still says so").toMatchObject({ gone: true, order: { did: "erased" } }); at("till", w); expect(library.get("stock")).toBeFalsy();
  });
  it("a device that waits for the owner's answer looks for it again by itself, and stops once it is in", async () => {
    on("shop"); put("stock", "tea"); const w = ws.create("Shop"); await team.share(w, relay); const g = (await desk()!.saveGroup({ ws: w, id: "", name: "Counter", limits: { scope: "workspace" } })) as string, link = await desk()!.invite(w, g);
    let looks = 0; library.syncSoon = (() => void looks++) as never; vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      on("till"); await library.join(link, "Till").catch(() => undefined); await sync("till"); await vi.advanceTimersByTimeAsync(25_000); expect(looks, "waiting").toBeGreaterThan(0);
      await sync("shop"); on("shop"); await desk()!.letIn({ ws: w, id: desk()!.asking(w)[0]!.id }); await sync("till"); on("till"); await desk()!.agree(true); await both(); await both(); looks = 0; await vi.advanceTimersByTimeAsync(60_000); expect(looks, "in").toBe(0);
    } finally { library.syncSoon = (() => undefined) as never; }
  });
  it("ownership back from another of one's own devices without a hand-over: the list it wrote since counts, not the older one kept here", async () => {
    const { w, m } = await managed(), { place } = await import("@utopia/device/managedRounds"), { sign } = await import("@utopia/runtime/session/invite"), { keygen, } = await import("@utopia/spec/sign"), { canon } = await import("@utopia/util/json"); on("shop");
    const k = keygen(), had = place(w), body = { ...had, n: had.n + 1, devices: { ...had.devices, [m]: { ...had.devices[m]!, name: "Renamed there" } } }, n = { by: k.key, at: Date.now(), body }, key = `manage/${w}`;
    store.set("utopia:ownNotes", JSON.stringify({ [key]: { ...n, sig: sign(k.secret, `note:v1:${key}:${n.by}:${n.at}:${canon(body)}`) } }));
    expect(desk()!.devices().find((d) => d.id === m)!.name).toBe("Renamed there");
  });
  it("a day on which the relay shows a word older than the one known here is no day of silence; a day with the newest one, or with none at all, is", async () => {
    const { w, group } = await managed(), { kept } = await import("@utopia/net/rules"); whose = "till"; tape = "keep"; await sync("till", "till"); tape = ""; on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "workspace", hosts: [] } }); await sync("shop", "till", "till");
    const days = () => (on("till"), kept(w)!.days), was = days(), real = globalThis.fetch; let none = false;
    globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => (String(u).endsWith("/health") ? new Response("", { headers: { date: new Date().toUTCString() } }) : none && (i?.method ?? "GET") === "GET" ? new Response(JSON.stringify({ rev: 0 }), { headers: { "content-type": "application/json" } }) : real(u, i))) as typeof fetch;
    try { tape = "old"; day(1); await sync("till"); expect(days(), "an older one").toBe(was); tape = ""; day(1); await sync("till"); expect(days(), "the newest one").toBe(was + 1); none = true; day(1); await sync("till"); expect(days(), "none: a relay may have forgotten it").toBe(was + 2); } finally { globalThis.fetch = real; }
  });
  for (const yes of [true, false]) it(`put back from a backup, keys gone, let in once more: shut while the question is open, ${yes ? "open after the yes and one round" : "and after a no it stays shut, with everything kept, until a new link and a yes"}`, async () => {
    const { w, group } = await managed(), { heardHere } = await import("@utopia/net/rules"), was = { ...heardHere }, asked = new Set<string>(); on("till"); put("stock", "tea", "NOT SENT"); store.delete("secret:share");
    const back = async () => { on("shop"); const link = await desk()!.invite(w, group); on("till"); await library.join(link, "Till").catch(() => undefined); await sync("shop"); on("shop"); await desk()!.letIn({ ws: w, id: desk()!.asking(w)[0]!.id }); await sync("till", "till"); on("till"); };
    Object.assign(heardHere, { has: (x: string) => asked.has(x), add: (x: string) => void asked.add(x) });
    try {
      await back(); expect(desk()!.asked()).toMatchObject({ wsName: "Shop" }); expect([mayOpen("stock"), mayOpen("diary")]).toEqual([false, true]); await desk()!.agree(yes); await both(); await both(); on("till"); expect(mayOpen("stock")).toBe(yes); if (yes) return;
      asked.add(w); expect([mayOpen("stock"), mayOpen("diary"), shareOf(w)], "also where the group had answered before").toEqual([false, true, null]); expect(JSON.stringify(library.data("stock"))).toContain("NOT SENT");
      await back(); await desk()!.agree(true); await both(); await both(); on("till"); expect(mayOpen("stock")).toBe(true); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("NOT SENT");
    } finally { Object.assign(heardHere, was); }
  });
  it("the managed device owns the workspace itself now: the former owner's limits and lock end, its apps stay", async () => {
    const { w, m } = await managed({ scope: "all", hosts: [] }); on("till"); expect(hostAllowed("https://other.example", "diary")).toBe(false);
    on("shop"); await library.handOver(indexId(w), m); await sync("till", "till", "shop", "till"); on("till"); expect(shareOf(w)!.role).toBe("owner");
    expect([managedIn(), !!heldBy(), hostAllowed("https://other.example", "diary"), mayOpen("stock")]).toEqual([[], false, true, true]); expect(JSON.stringify(library.data("stock"))).toContain("tea");
  });
  it("named as the stand-in, it can't take the workspace over while it is managed, nor once it goes on without a manager", async () => {
    const { w, m } = await managed(), { door } = await import("@utopia/device/shareDoor"), index = indexId(w), { goOn } = await import("@utopia/net/manage"); on("shop"); await expect(door.standIn(index, m), "not on offer").rejects.toThrow(/is managed, so it can't take over/);
    const list = library.sharedBase(index).members!; await library.syncShared(index, false, { ...list, [m]: { ...list[m]!, standIn: true } }); await both(); on("till"); expect(library.sharedBase(index).members![m]!.standIn, "named before it was managed").toBe(true);
    await expect(door.takeOver(index)).rejects.toThrow(/belongs to a workspace that someone else manages/); expect(store.get(`utopia:shareHeard:${index}`) ?? "").not.toContain('"mine"');
    const k = `utopia:rules:${w}`; store.set(k, JSON.stringify({ ...JSON.parse(store.get(k)!), days: 30 })); goOn(w); await expect(door.takeOver(index)).rejects.toThrow(/belongs to a workspace that someone else manages/); expect(store.get(`utopia:shareHeard:${index}`) ?? "").not.toContain('"mine"');
  });
  it("the owner is told that nobody could take over: every device is managed, or the one named is; and only the others are on offer", async () => {
    const { w, m } = await managed(), index = indexId(w), { noHeir } = await import("@utopia/device/managedRounds"), { door } = await import("@utopia/device/shareDoor"), { peopleState } = await import("@utopia/device/sharePeople"); on("shop"); expect(noHeir(w)).toMatch(/^Every device in this workspace is managed/);
    const k = await colleague(w); on("shop"); expect(noHeir(w)).toBe(""); const offered = () => peopleState({ id: index }).shared[0]!.members.filter((x) => x.manage[0]?.stands.length).map((x) => x.m); expect(offered()).toEqual([k]);
    const list = library.sharedBase(index).members!; await library.syncShared(index, false, { ...list, [m]: { ...list[m]!, standIn: true } }); expect(noHeir(w)).toBe("Till is managed, so it can't take over as the stand-in. Name another device."); expect(offered().sort(), "can be taken back").toEqual([k, m].sort());
    await door.standIn(index, k); expect([noHeir(w), offered()]).toEqual(["", [k]]);
  });
  it("the person's own tablet shares an app under the same id: the till neither joins that share nor says anything about it, round after round", async () => {
    await managed(); await own(); on("tablet"); put("stock", "MINE"); await library.share("stock", relay, "Tablet"); for (let i = 0; i < 3; i++) await sync("tablet", "till");
    on("till"); expect(library.shareOf("stock")).toBeNull(); expect(disk("till")).not.toMatch(/ownShare\/stock|"MINE"/); expect(JSON.stringify(library.data("stock"))).toContain("tea");
  });
  it("no AI, set in the group, reaches the device: the person's assistant has nothing of the workspace's app", async () => {
    await managed({ scope: "workspace", deny: ["ai"] }); const { shutToAi } = await import("@utopia/ai/ai"); on("till"); expect([shutToAi("stock"), shutToAi("diary")]).toEqual([true, false]);
  });
  it("a share of its own from before it was the workspace's ends: its people get nothing of the workspace, and the app goes on with the workspace", async () => {
    const { newShare, shareText } = await import("@utopia/runtime/session/shared"); await managed(); on("till"); const old = { ...newShare(relay, "stock"), name: "Till" }; library.setShare("stock", old);
    on("shop"); put("stock", "tea", "OF THE SHOP"); await both(); await both(); on("till"); expect(library.shareOf("stock")).toBeNull(); expect(JSON.stringify(library.data("stock"))).toContain("OF THE SHOP");
    put("stock", "tea", "OF THE SHOP", "TYPED AT WORK"); await sync("till", "shop"); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("TYPED AT WORK");
    on("friend"); await library.join(shareText(old), "Friend").catch(() => undefined); await sync("friend"); expect(disk("friend")).not.toMatch(/OF THE SHOP|TYPED AT WORK/);
  });
  it("the person has locked the shop's app as well: the answer is the right text, sealed, and nothing of it is in their own store", async () => {
    await managed(); await own(); await clash(); const [q] = asked("till"), other = JSON.stringify(q!.other).includes("SHOPS") ? "SHOPS" : "TILLS"; expect(await library.setLock("stock", true)).toBe(true);
    const { relock, unlock } = await import("@utopia/sync/applock"), mine = () => [store.get("utopia:crdt") ?? "", JSON.stringify(library.nearWire())].join();
    expect(disk("till"), "nothing readable on the disk").not.toMatch(OF_SHOP); relock("stock"); expect(JSON.stringify(library.conflicts())).not.toMatch(OF_SHOP); expect(() => library.settle(q!.id!, "other")).toThrow();
    expect(await unlock("stock", "stock")).toBe(true); expect(asked("till")).toHaveLength(1); library.settle(q!.id!, "other");
    expect(JSON.stringify(library.data("stock"))).toContain(other); expect(asked("till")).toEqual([]); expect(disk("till")).not.toMatch(OF_SHOP); expect(mine()).not.toMatch(OF_SHOP); expect(mine()).not.toContain('"stock"');
    library.settle(q!.id!, "undo"); expect(asked("till")).toHaveLength(1); expect(JSON.stringify(library.data("stock"))).not.toContain(other); library.settle(q!.id!, "other"); await sync("till", "tablet"); expect(disk("tablet")).not.toMatch(OF_SHOP);
    on("till"); expect(await library.setLock("stock", false)).toBe(true); await sync("till", "shop", "till"); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain(other);
  });
  it("erased while a list of it is on a public page that can't be reached: the erase isn't held up, the owner is told how many pages, not which, and it is tried again until the relay confirms", async () => {
    const { w, m } = await managed(); on("till"); store.set("utopia:publish:stock/items", JSON.stringify({ id: "0".repeat(32), key: "1".repeat(32), formats: { page: true }, relay: "http://127.0.0.1:9" }));
    expect(await order("shop", w, m, "erase")).toBe("given"); await sync("shop", "till", "till", "shop"); expect(disk("till")).not.toContain("utopia:publish:stock"); expect(at("till", w)).toMatchObject({ stock: false });
    expect(shows(m)?.order).toMatchObject({ did: "erased", pages: 1 }); const { pagesLeft, takePagesDown } = await import("@utopia/sync/publish");
    on("till"); const row = store.get("utopia:pagesDown")!; expect(JSON.parse(row), "only what taking it down needs").toEqual([{ id: "0".repeat(32), key: "1".repeat(32), relay: "http://127.0.0.1:9", ws: w }]);
    await takePagesDown(); expect(await pagesLeft(w), "still not reached: read from what is stored, so a restart knows it too").toBe(1); expect(store.get("utopia:pagesDown")).toBe(row);
    store.set("utopia:pagesDown", row.replace("http://127.0.0.1:9", relay)); await sync("till"); expect(await pagesLeft(w), "the next sync, with the relay there").toBe(0); expect(store.has("utopia:pagesDown")).toBe(false);
  });
  it("carried by both devices from before: gone from both after a round, still asked on the till, and the person's own question stays on both", async () => {
    await managed(); await own(); await before("tablet", "stock", "SHOPS old", "TILLS old"); await before("tablet", "diary", "mine one", "mine two"); await sync("tablet"); expect(disk("tablet"), "control").toMatch(OF_SHOP);
    await sync("till", "till", "tablet", "till", "tablet");
    expect.soft(disk("tablet")).not.toMatch(OF_SHOP); on("tablet"); expect(library.conflicts().map((c) => c.app)).toEqual(["diary"]); expect(JSON.stringify(library.conflicts())).toMatch(/mine one|mine two/);
    expect.soft(disks.get("till")!.get("utopia:crdt")).not.toMatch(OF_SHOP); expect(asked("till"), "once").toHaveLength(1); expect(asked("till", "diary")).toHaveLength(1);
  });
  for (const how of ["erase", "remove"] as const) it(`${how}: what the person's devices still carry goes from the tablet as well`, async () => {
    const { w, m } = await managed(); await own(); await before("tablet", "stock", "SHOPS old", "TILLS old"); await before("tablet", "diary", "mine one", "mine two"); await sync("tablet"); await clash();
    if (how === "erase") expect(await order("shop", w, m, "erase")).toBe("given"); else { on("shop"); await desk()!.remove({ ws: w, id: m }); }
    await sync("shop", "till", "till", "shop", "till", "tablet", "till", "tablet"); expect(at("till", w)).toMatchObject({ stock: false, diary: true });
    expect.soft(disk("till"), "the till").not.toMatch(OF_SHOP); expect.soft(disk("tablet"), "the tablet").not.toMatch(OF_SHOP); expect(asked("till", "diary")).toHaveLength(1); expect(asked("tablet", "diary")).toHaveLength(1);
  });
  it("a picture in the shop's app doesn't go to the person's own folder or cloud; one in their own app does", async () => {
    const { kept } = await import("@utopia/device/mediaStore"), read = vi.spyOn(kept, "get").mockImplementation(async () => ({ bytes: new Uint8Array([1]), mime: "image/png" })), pic = (id: string) => `f-${id}-0123456789abcdef.png`;
    try {
      await managed(); await own(); place.on = true; on("till"); items("stock", `media:${pic("stock")}`); items("diary", `private media:${pic("diary")}`); await sync("till"); await library.syncFolder();
      const sent = read.mock.calls.map(([n]) => n); expect(sent).toContain(pic("diary")); expect(sent).not.toContain(pic("stock"));
    } finally { read.mockRestore(); }
  });
  it("a picture kept in the shop's app itself still reaches the shop", async () => {
    await managed(); on("till"); items("stock", "data:image/png;base64,UElDVFVSRQ=="); await sync("till", "shop"); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("UElDVFVSRQ==");
  });
  it("a photo from before the device was managed stays in the person's own folder, though the shop's app has its place here now", async () => {
    const pic = "f-stock-0123456789abcdef.png", ago = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), run = async () => { on("till"); place.on = true; await library.syncFolder(); place.on = false; };
    await managed(); await own(); on("tablet"); put("stock", "mine"); items("stock", `media:${pic}`); await sync("tablet", "till"); // the person's own app under that id, on their tablet
    on("till"); expect(JSON.stringify(library.data("stock")), "control: the shop's here").not.toContain(pic);
    store.set("utopia:files", JSON.stringify([pic])); store.set("utopia:days", JSON.stringify({ day: ago(0), n: 9, seen: Object.fromEntries([8, 7, 6, 5, 4, 3, 2, 1, 0].map((n, i) => [ago(n), i + 1])) })); store.set("utopia:unnamed", JSON.stringify({ [pic]: { at: Date.now() - 6 * 864e5, n: 2 } }));
    place.files.set(pic, new Uint8Array([1])); await run(); await run(); expect([...place.files.keys()]).toContain(pic);
  });
  it("the watch is given the person's own apps and inbox lines, never the shop's; the car, a screen of this device, shows both", async () => {
    const { glance } = await import("@utopia/device/glance"); await managed(); await clash(); on("till"); library.note({ app: "diary", title: "of my own", body: "" });
    expect(JSON.stringify(glance()), "control").toContain("stock"); expect(JSON.stringify(glance(20, true))).not.toMatch(/stock|SHOPS|TILLS/); expect(JSON.stringify(glance(20, true))).toContain("of my own");
  });
});
