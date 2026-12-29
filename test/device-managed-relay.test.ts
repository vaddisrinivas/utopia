// ADR 0172 over the real way: a workspace's owner manages another device through a relay on this machine, with nothing but the regular sync on both.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const erase = vi.hoisted(() => ({ left: [] as string[], all: 0 }));
const me = vi.hoisted(() => ({ can: true, ok: true, asked: 0 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => globalThis.localStorage.getItem(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`secret:${n}`, v) : globalThis.localStorage.removeItem(`secret:${n}`)), secretStays: async () => false, dropSecret: async () => undefined }));
vi.mock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => me.can, check: async () => (me.asked++, me.ok) }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.mock("@utopia/sync/store", async (orig) => ({ ...(await orig<object>()), openFolder: async () => null })); // no folder chosen: asking for one needs a browser
vi.mock("@utopia/native/erase", async (orig) => { const o = await orig<typeof import("@utopia/native/erase")>(); return { ...o, eraseWorkspace: async (ws: string) => (erase.left.length ? erase.left : o.eraseWorkspace(ws)), eraseAll: async () => { erase.all++; store.clear(); return []; } }; });
/** What the lock screen's module loads and this machine doesn't have. Only once a case draws it: with these in place from the start a device sends no report. */
const forScreen = () => {
  for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-web-browser"]) vi.doMock(m, () => ({}));
  vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false }, usePathname: () => "/settings/devices", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
};
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
const on = (d: string) => (store = disks.get(d) ?? disks.set(d, new Map()).get(d)!);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.setConfig({ testTimeout: 120_000 });
const { library } = await import("@utopia/device/device");
const { desk } = await import("@utopia/device/deviceDesk");
await import("@utopia/device/deskHere");
const ws = await import("@utopia/device/workspace");
const { indexId, shareOf } = await import("@utopia/device/workspaceShare");
const team = await import("@utopia/device/workspaceShare");
const { heardHere, heldBy, limitsFor, mayOpen, managedIn } = await import("@utopia/net/rules");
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
beforeEach(() => { disks.clear(); Object.assign(erase, { left: [], all: 0 }); Object.assign(me, { can: true, ok: true, asked: 0 }); });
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

describe("limits", () => {
  it("the owner sets one, it arrives, and the device follows it; changed later, it follows that", async () => {
    const { w, group } = await managed();
    on("till"); expect(hostAllowed("https://shop.example/x", "stock")).toBe(true); expect(hostAllowed("https://other.example", "stock")).toBe(false); expect(hostAllowed("https://other.example", "diary")).toBe(true);
    on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "workspace", hosts: [] } });
    await sync("till"); on("till"); expect(hostAllowed("https://shop.example/x", "stock")).toBe(false);
  });
  it("limits for some apps don't grow to the whole of Utopia without a yes", async () => {
    const { w, group } = await managed();
    on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "all", hosts: [] } });
    await sync("till"); on("till"); expect(limitsFor()).toEqual([]); expect(desk()!.asked()).toMatchObject({ limits: { scope: "all" } });
    await desk()!.agree(true); expect(limitsFor()).toHaveLength(1);
  });
  it("a no to wider limits is kept: the same ones aren't asked about again, newer ones are", async () => {
    const { w, group } = await managed(), wide = async () => { on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "all", hosts: [] } }); await sync("till"); on("till"); };
    await wide(); await desk()!.agree(false); await sync("till", "till"); on("till");
    expect(desk()!.asked()).toBeNull(); expect(limitsFor()).toEqual([]); expect(hostAllowed("https://other.example", "diary")).toBe(true);
    await wide(); expect(desk()!.asked()).toMatchObject({ limits: { scope: "all" } });
  });
  it("who doesn't agree gets nothing and isn't let in", async () => {
    on("shop"); put("stock", "tea"); const w = ws.create("Shop"); await team.share(w, relay);
    const g = (await desk()!.saveGroup({ ws: w, id: "", name: "Counter", limits: { scope: "all" } })) as string, link = await desk()!.invite(w, g);
    on("till"); await library.join(link, "Till").catch(() => undefined); await sync("shop"); on("shop"); await desk()!.letIn({ ws: w, id: desk()!.asking(w)[0]!.id });
    await sync("till"); on("till"); await desk()!.agree(false); await sync("shop");
    on("shop"); expect(desk()!.devices().filter((d) => d.ws === w)).toEqual([]); expect(Object.keys(library.sharedBase(indexId(w)).members ?? {})).toHaveLength(1);
    on("till"); expect(managedIn()).toEqual([]);
  });
});

it("an order given under a clock that was ahead is still put back when the device has taken it away, and a report still goes", async () => {
  const { w, m } = await managed(), late = (d: string, f: (x: any) => void) => { on(d); const x = JSON.parse(store.get("utopia:manage")!); f(x); store.set("utopia:manage", JSON.stringify(x)); }, year = 365 * 864e5;
  on("shop"); await desk()!.order(shows(m)! as never, "lock");
  late("shop", (x) => (x.mine[w].devices[m].order.put += year)); late("till", (x) => (x.here[w].at += year));
  await sync("shop", "till");
  late("shop", (x) => expect(x.mine[w].devices[m].order.put).toBeLessThanOrEqual(Date.now())); late("till", (x) => expect(x.here[w].at).toBeLessThanOrEqual(Date.now()));
});

describe("a device locked as a whole, and nobody there to open it again", () => {
  const CODE = "the-persons-own-long-code-7";
  const days = (w: string, n: number) => { const k = `utopia:rules:${w}`; store.set(k, JSON.stringify({ ...JSON.parse(store.get(k)!), days: n })); };
  /** What the lock screen shows and what its button says back. */
  const screen = async () => { forScreen(); const { scope } = await import("../src/shell/capabilities"); await import("../src/shell/sys/appframe"); return scope(["appframe", "appframe.openOwn"], true); };
  const offers = async () => { const s = (await screen()).state({ part: "gate", gate: "held", state: "lock", id: "sys-held" }).appframe as { gate: { held: { mine: { code: unknown[] }[] }[] }[] }; return s.gate[0]!.held[0]!.mine; };
  const press = async (code?: string) => (await screen()).run("appframe.openOwn", code === undefined ? {} : { code }) as Promise<string>;
  async function lockedUp(own = "") {
    const { w, m, group } = await managed({ scope: "workspace" });
    if (own) { on("till"); library.setSync({ relay, code: own }); }
    on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "all" } }); await sync("till"); on("till"); await desk()!.agree(true); await both(); put("diary", "private");
    on("shop"); await desk()!.order(shows(m)! as never, "lock"); await sync("till"); on("till"); expect(heldBy()).toMatchObject({ ws: w }); expect(mayOpen("diary")).toBe(false);
    return { w, m };
  }
  /** Everything stored but the lock and the note that the limits on one's own things ended. */
  const rest = (w: string) => JSON.stringify([...store].filter(([k]) => ![ "utopia:held", `utopia:rules:${w}`].includes(k)).sort());

  it("after 30 quiet days its person opens their own things with the sync code; the workspace's stay shut, and nothing else stored changes", async () => {
    const { w } = await lockedUp(CODE); days(w, 29); expect(await offers()).toEqual([]); expect(await press(CODE)).toMatch(/last 30 days/); expect(heldBy()).toBeTruthy();
    days(w, 30); expect((await offers())[0]!.code).toHaveLength(1); const before = rest(w);
    expect(await press()).toMatch(/isn't your sync code/); for (let i = 0; i < 25; i++) expect(await press(`wrong ${i}`)).toMatch(/isn't your sync code/);
    expect(heldBy()).toBeTruthy(); expect(mayOpen("diary")).toBe(false); expect(rest(w)).toBe(before); expect(me.asked).toBe(0);
    expect(await press(` ${CODE.toUpperCase()} `)).toBe(""); expect(heldBy()).toBeNull(); expect(mayOpen("diary")).toBe(true); expect(library.data("diary")).toMatchObject({ items: [{ text: "private" }] });
    expect(mayOpen("stock")).toBe(false); expect(rest(w)).toBe(before); expect(JSON.parse(store.get(`utopia:rules:${w}`)!).shut).toBeTruthy();
    const { withoutManaged } = await import("@utopia/net/manage"); expect(JSON.stringify(withoutManaged(library.snapshot() as never))).not.toContain("tea");
  });
  it("without a sync code it asks this device, each time anew; where nothing can be asked it says so first", async () => {
    const { w } = await lockedUp(); days(w, 30); expect((await offers())[0]!.code).toEqual([]);
    me.ok = false; expect(await press()).toMatch(/didn't open/); expect(heldBy()).toBeTruthy(); expect(me.asked).toBe(1);
    me.can = false; expect(await press()).toMatch(/Press again/); expect(heldBy()).toBeTruthy(); expect(await press()).toBe(""); expect(mayOpen("diary")).toBe(true); expect(mayOpen("stock")).toBe(false);
  });
  it("a code made for the person that sync never used isn't asked for: they were never shown it", async () => {
    const { w } = await lockedUp(); library.vaultCode(); days(w, 30); expect((await offers())[0]!.code).toEqual([]); expect(await press()).toBe(""); expect(mayOpen("diary")).toBe(true);
  });
  it("the owner comes back: the workspace's apps stay shut until the unlock, one's own stay open and are never erased; a new lock holds the device again", async () => {
    const { w, m } = await lockedUp(); days(w, 30); expect(await press()).toBe("");
    on("shop"); const g = desk()!.groups(w)[0]!; await desk()!.saveGroup({ ...g, limits: { scope: "all", quiet: true } } as never); await both(); await both(); on("till"); expect(heldBy()).toBeNull(); expect(mayOpen("diary")).toBe(true); expect(mayOpen("stock")).toBe(false);
    on("shop"); await desk()!.order(shows(m)! as never, "unlock"); await both(); on("till"); expect(mayOpen("stock")).toBe(true);
    on("shop"); await desk()!.order(shows(m)! as never, "lock"); await sync("till"); on("till"); expect(heldBy()).toMatchObject({ ws: w }); expect(mayOpen("diary")).toBe(false);
    days(w, 30); expect(await press()).toBe(""); on("shop"); await desk()!.order(shows(m)! as never, "erase"); await both(); on("till"); expect(library.get("stock")).toBeFalsy(); expect(library.data("diary")).toMatchObject({ items: [{ text: "private" }] }); expect(erase.all).toBe(0);
  });
  it("started anew while locked, with no sync of its person's own, it still asks its owner: the unlock arrives", async () => {
    const { m } = await lockedUp(); expect(library.syncConfig()).toBeNull(); const { heldNow } = await import("@utopia/device/orderRounds");
    on("shop"); await desk()!.order(shows(m)! as never, "unlock"); on("till"); expect(heldBy()).toBeTruthy(); await heldNow(); expect(heldBy()).toBeNull(); await sync("till"); on("till"); expect(mayOpen("stock")).toBe(true); // the round after, once the list names the unlock too
  });
  it("a lock by one of the person's own devices isn't opened this way", async () => {
    const { w } = await lockedUp(); days(w, 30); const { setHeld } = await import("@utopia/net/manage"); setHeld({ by: "Mac", at: 1 }); expect(await offers()).toEqual([]); expect(await press()).not.toBe(""); expect(heldBy()).toMatchObject({ by: "Mac" });
  });
});
describe("a phone put back from a backup", () => {
  it("sends and takes nothing of the workspace's app until its group has answered; then both arrive", async () => {
    const { w } = await managed(), was = { ...heardHere };
    const has = (d: string) => { on(d); return JSON.stringify(library.data("stock")); };
    on("shop"); put("stock", "tea", "from the shop"); on("till"); put("stock", "tea", "from the till");
    Object.assign(heardHere, { has: () => false, add: () => undefined }); // no answer yet
    try {
      await sync("till"); on("till"); expect([mayOpen("stock"), mayOpen("diary"), !!library.shareOf(indexId(w))]).toEqual([false, true, true]);
      await sync("shop", "till"); expect(has("shop")).not.toContain("from the till"); expect(has("till")).not.toContain("from the shop");
      const T = await import("@utopia/runner/track"); on("till"); // a recorded route: the person's own goes on
      for (const id of ["stock", "diary"]) T.save(id, { on: true, name: id, ask: "auto", n: 0 });
      await T.wake([{ coords: { latitude: 1, longitude: 2, altitude: null, accuracy: 5 }, timestamp: 1 }]).catch(() => undefined); // the phone's own location part isn't here
      expect([T.routeOf("stock").length, T.routeOf("diary").length]).toEqual([0, 1]);
    } finally { Object.assign(heardHere, was); }
    await both(); await both();
    expect(has("shop")).toContain("from the till"); expect(has("till")).toContain("from the shop");
  });
});

describe("leaving on a phone put back from a backup", () => {
  it("waits for the group: nothing is sent, left or lost before its answer; then what wasn't sent goes and it leaves", async () => {
    const { w } = await managed(), was = { ...heardHere };
    on("till"); put("stock", "tea", "before leaving");
    Object.assign(heardHere, { has: () => false, add: () => undefined }); // no answer yet
    try {
      await expect(team.handIn(w)).rejects.toThrow("hasn't answered yet"); await expect(library.leave(indexId(w))).rejects.toThrow("hasn't answered yet");
      expect(shareOf(w)).toBeTruthy(); expect(JSON.stringify(library.data("stock"))).toContain("before leaving");
      await sync("shop"); on("shop"); expect(JSON.stringify(library.data("stock"))).not.toContain("before leaving");
    } finally { Object.assign(heardHere, was); }
    on("till"); await team.handIn(w); expect(shareOf(w)).toBeFalsy();
    await sync("shop"); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("before leaving");
  });
});

describe("orders", () => {
  it("an app taken out of the workspace goes from the device in its next round, with a sentence; the person's own stays", async () => {
    const { w } = await managed(); on("shop");
    team.takeOut(w, "stock");
    await both(); await both(); on("till");
    expect(library.get("stock")).toBeFalsy(); expect(library.get("diary")).toBeTruthy(); expect(library.inbox().map((n) => n.title).join()).toContain("taken out of"); expect(library.trash().map((t) => t.id)).not.toContain("stock");
  });
  it("who leaves is said to the owner, and is off the list", async () => {
    const { w, m } = await managed(); on("till"); await desk()!.leave(w); await sync("shop", "shop");
    expect(shows(m)).toBeUndefined(); expect(library.inbox().map((n) => n.title)).toContain("Till left");
  });
  it("a lock shuts the workspace's apps, drops nothing, says so, and unlocks", async () => {
    const { w, m } = await managed();
    await desk()!.order({ ws: w, id: m }, "lock").catch(() => undefined); on("shop"); await desk()!.order({ ws: w, id: m }, "lock");
    expect(shows(m)!.order).toMatchObject({ what: "lock", done: false, did: "" });
    on("till"); put("stock", "tea", "made meanwhile");
    await sync("till"); on("till"); expect(mayOpen("stock")).toBe(false); expect(mayOpen("diary")).toBe(true); expect(heldBy()).toBeNull();
    await sync("shop"); expect(shows(m)!.order).toMatchObject({ what: "lock", done: true });
    on("shop"); await desk()!.order({ ws: w, id: m }, "unlock"); await both(); on("till"); expect(mayOpen("stock")).toBe(true);
    await sync("shop"); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("made meanwhile");
  });
  it("an erase takes the workspace and nothing else; unsent changes go, the owner is told how many", async () => {
    const { w, m } = await managed();
    on("till"); put("stock", "tea", "unsent"); on("shop"); await desk()!.order({ ws: w, id: m }, "erase");
    await sync("till"); on("till");
    expect(library.get("stock")).toBeFalsy(); expect([...store].filter(([k, v]) => /unsent|stock|Counter/.test(k + v)).map(([k, v]) => { const i = (k + v).search(/unsent|stock|Counter/); return `${k}: ${(k + v).slice(Math.max(0, i - 120), i + 60)}`; })).toEqual([]); expect(JSON.stringify(library.data("diary"))).toContain("private"); expect(managedIn()).toEqual([]); expect(shareOf(w)).toBeFalsy();
    expect(library.inbox()[0]).toMatchObject({ title: expect.stringContaining("removed from") });
    await sync("shop"); expect(shows(m)!.order).toMatchObject({ what: "erase", done: true, did: "erased", lost: expect.any(Number) }); expect(shows(m)!.order!.lost).toBeGreaterThan(0);
  });
  it("what could not be erased is named, and it isn't called erased", async () => {
    const { w, m } = await managed(); erase.left = ["keys"];
    on("shop"); await desk()!.order({ ws: w, id: m }, "erase"); await sync("till", "shop");
    expect(shows(m)!.order).toMatchObject({ done: false, did: "left", left: ["keys"] });
  });
  it("removed: out at once, erased at its next round, and its answer still counts", async () => {
    const { w, m } = await managed();
    on("shop"); await desk()!.remove({ ws: w, id: m }); expect(library.sharedBase(indexId(w)).members?.[m]).toBeUndefined(); expect(shows(m)).toMatchObject({ gone: true, order: { did: "" } });
    await sync("till"); on("till"); expect(library.get("stock")).toBeFalsy(); expect(library.get("diary")).toBeTruthy();
    await sync("shop"); expect(shows(m)).toBeUndefined();
  });
  it.each(["", "nobody"])("a device that isn't managed here (%j) gets no order, name, group or removal, and none is written down", async (id) => {
    const { w, group } = await managed(), R = await import("@utopia/device/managedRounds"); on("shop"); const was = store.get("utopia:manage");
    for (const f of [() => R.orderTo(w, id, "lock"), () => R.orderTo(w, id, "erase"), () => R.renameTo(w, id, "x"), () => R.moveTo(w, id, group), () => R.removeFrom(w, id)]) await expect((async () => f())()).rejects.toThrow(/isn't on the list any more/);
    await expect(R.letIn(w, id)).rejects.toThrow(); expect(store.get("utopia:manage")).toBe(was);
  });
  it("an order the owner's list names but the box doesn't hold: the workspace's apps stay shut until it is there", async () => {
    const { w, m } = await managed();
    const { order } = await import("@utopia/runtime/session/shared");
    on("shop"); await desk()!.order({ ws: w, id: m }, "unlock"); await sync("till"); on("till"); expect(mayOpen("stock")).toBe(true);
    on("shop"); await desk()!.order({ ws: w, id: m }, "lock"); const c = { ...shareOf(w)! }, base = library.sharedBase(indexId(w)), key = base.members![m]!.key; await order(c, base, { id: m, key }, (had) => ({ ...had, orders: [] }));
    await sync("till", "till"); on("till"); expect(mayOpen("stock")).toBe(false);
  });
  it("says how it is: version, last sync, what is unsent; no app by name", async () => {
    const { m } = await managed(); await both();
    const d = shows(m)!; expect(d.report).toMatchObject({ unsent: 0 }); expect(JSON.stringify(d.report)).not.toMatch(/stock|diary/);
  });
});

it("the managed workspace's apps never go to the person's own devices, and their sync doesn't remove them", async () => {
  await managed(); on("till");
  library.setSync({ relay, code: "till-person-own-code-1" }); await library.syncRelay();
  expect(JSON.stringify(library.nearWire())).not.toContain("stock");
  on("till"); expect(library.get("stock")).toBeTruthy(); expect(library.ids()).toEqual(expect.arrayContaining(["stock", "diary"]));
  on("tablet"); library.setSync({ relay, code: "till-person-own-code-1" }); await library.syncRelay(); expect(library.get("diary")).toBeTruthy(); expect(library.get("stock")).toBeFalsy();
  put("diary", "private", "from the tablet"); await library.syncRelay(); on("till"); await library.syncRelay(); expect(library.get("stock")).toBeTruthy(); expect(JSON.stringify(library.data("diary"))).toContain("from the tablet");
});
it("a person whose own tablet is in the workspace already: its apps stay there when this device becomes managed", async () => {
  const code = "till-person-own-code-2", { takeRules } = await import("@utopia/net/manage"), { rulesChanged } = await import("@utopia/net/rules"), { keygen, sign } = await import("@utopia/spec/sign"), k = keygen();
  const { workspaces } = await import("@utopia/runtime/perms");
  on("till"); put("stock", "tea"); put("diary", "private"); workspaces.set({ id: "shop", owner: k.key, name: "Shop", groups: {}, people: {}, devices: {}, apps: ["stock"] }); library.setSync({ relay, code }); await library.syncRelay();
  on("tablet"); library.setSync({ relay, code }); await library.syncRelay(); expect(library.get("stock")).toBeTruthy();
  on("till"); rulesChanged();
  expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["stock", indexId("shop")], by: "Asha", to: "me", n: 1, group: "g", name: "G", limits: { scope: "workspace" as const } }, k.secret), k.key, "me")).toBe("");
  put("diary", "private", "later"); await library.syncRelay(); expect(library.get("stock")).toBeTruthy();
  on("tablet"); rulesChanged(); await library.syncRelay();
  expect(JSON.stringify(library.data("diary"))).toContain("later"); // the round arrived
  expect(library.get("stock")).toBeTruthy(); expect(JSON.stringify(library.data("stock"))).toContain("tea"); expect(workspaces.get("shop")?.apps).toEqual(["stock"]);
});

describe("a managed device is a member, never one of the owner's own devices", () => {
  it("it holds none of the owner's keys and isn't on their list; a round of the owner's own sync changes nothing about that", async () => {
    on("shop"); put("mine", "owner private"); library.setSync({ relay, code });
    const { turnOn, info, asks } = await import("@utopia/sync/devicesync"); await turnOn({ relay, code }, "Shop Mac", () => library.syncRelay());
    const { w } = await managed(); await both();
    on("shop"); const secrets = [code, ...[...store.values()].join(" ").match(/"(?:secret|key|root|sign|dh)":"[0-9a-f]{64,}"/g)?.map((x) => x.split(":")[1]!.slice(1, -1)) ?? [], shareOf(w)!.key];
    expect(secrets.length).toBeGreaterThan(3); const known = [shareOf(w)!.owner, ...Object.values(library.sharedBase(indexId(w)).members!).map((x) => x.key), ...desk()!.devices().map((d) => (JSON.parse(store.get("utopia:manage")!) as { mine: Record<string, { devices: Record<string, { key: string }> }> }).mine[w]!.devices[d.id]?.key)]; // public keys, meant to be seen
    expect(info(library.syncConfig()).devices.map((d) => d.name)).toEqual(["Shop Mac"]); expect(await asks(library.syncConfig())).toEqual([]);
    const till = [...disks.get("till")!.values()].join(" "); // everything there, the secrets too
    expect(secrets.filter((x) => !known.includes(x) && till.includes(x)).map((x) => x.slice(0, 6))).toEqual([]); expect(till).not.toContain("owner private");
  });
  let code = "", n = 0;
  beforeEach(() => { code = `owner-sync-code-of-the-shop-${++n}-x`; });
  const keysOn = async () => { on("shop"); library.setSync({ relay, code }); await (await import("@utopia/sync/devicesync")).turnOn({ relay, code }, "Shop Mac", () => library.syncRelay()); };
  /** The till types the owner's code, and the owner lets it onto their own list all the same. */
  const ontoTheirList = async () => {
    const { answerMatch, approveDevice, asks, follow } = await import("@utopia/sync/devicesync");
    on("till"); store.set("secret:sync", JSON.stringify({ relay, code })); await follow({ relay, code }, "Till").catch(() => undefined);
    on("shop"); await approveDevice({ relay, code }, (await asks({ relay, code }))[0]!.id);
    on("till"); await follow({ relay, code }, "Till").catch(() => undefined); await answerMatch({ relay, code }, "yes", async () => undefined);
  };
  it("limited as a whole, it takes no other sync code; limited for some apps it may have its person's own", async () => {
    await managed({ scope: "all" }); on("till"); const before = store.get("secret:sync");
    expect(() => library.setSync({ relay, code })).toThrow(/managed by/); expect(store.get("secret:sync")).toBe(before);
    const { scope } = await import("../src/shell/capabilities"); await import("../src/shell/sys/devices"); const devices = store.get("secret:devices");
    expect(await scope(["devices", "devices.recover"], true).run("devices.recover", { relay, key: "AAAA-BBBB" })).toMatch(/managed by/); expect(store.get("secret:devices")).toBe(devices);
    disks.clear(); await managed(); on("till"); library.setSync({ relay, code: "the-persons-own-long-code-3" }); expect(library.syncConfig()?.code).toBe("the-persons-own-long-code-3");
  });
  it("let onto its manager's own list all the same, it takes nothing from there and sends nothing; the workspace goes on", async () => {
    await keysOn(); put("mine", "owner private"); await library.syncRelay(); const { w, m, group } = await managed(); await both(); await ontoTheirList();
    on("till"); await expect(library.syncRelay()).rejects.toThrow(/its manager's own devices/);
    await both(); on("till"); expect([...store.values()].join(" ")).not.toContain("owner private"); on("shop"); expect(library.get("diary")).toBeFalsy(); expect(shows(m)).toBeTruthy();
    on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "workspace", hosts: [] } }); await sync("till"); on("till"); expect(hostAllowed("https://shop.example/x", "stock")).toBe(false);
  });
  it("on its manager's own list, it takes nothing from there once its person goes on without a manager either; a code of their own is free then", async () => {
    await keysOn(); put("mine", "owner private"); await library.syncRelay(); const { w } = await managed({ scope: "all" }); await both(); await ontoTheirList(); const { goOn } = await import("@utopia/net/manage"); on("till");
    const k = `utopia:rules:${w}`; store.set(k, JSON.stringify({ ...JSON.parse(store.get(k)!), days: 30 })); goOn(w); await expect(library.syncRelay()).rejects.toThrow(/its manager's own devices/); expect([...store.values()].join(" ")).not.toContain("owner private");
    library.setSync({ relay, code: "the-persons-own-long-code-4" }); expect(library.syncConfig()?.code).toBe("the-persons-own-long-code-4");
  });
  it("on that list already, from before: it can't agree to be managed until it is removed there", async () => {
    await keysOn(); await ontoTheirList(); on("shop"); put("stock", "tea"); const w = ws.create("Shop"); await team.share(w, relay);
    const g = (await desk()!.saveGroup({ ws: w, id: "", name: "Kids", limits: { scope: "all" } })) as string, link = await desk()!.invite(w, g);
    on("till"); await library.join(link, "Till").catch(() => undefined); await sync("shop"); on("shop"); await desk()!.letIn({ ws: w, id: desk()!.asking(w)[0]!.id });
    await sync("till"); on("till"); await expect(desk()!.agree(true)).rejects.toThrow(/Remove it there first/); expect(managedIn()).toEqual([]);
  });
});
describe("who looks after the devices next", () => {
  const given = (d: string, w: string) => (JSON.parse(disks.get(d)!.get("utopia:manage") ?? "{}") as { given?: Record<string, { devices: Record<string, { report?: object }>; groups: { name: string }[] }> }).given?.[w];
  /** A colleague who isn't managed: an ordinary editor of the workspace. */
  async function colleague(w: string) {
    const { door } = await import("@utopia/device/shareDoor"); on("shop"); const { link } = await door.invite(indexId(w));
    on("colleague"); await library.join(link, "Colleague").catch(() => undefined); await sync("shop"); on("shop"); const k = Object.keys(library.shareAsks(indexId(w)))[0]!; await library.admit(indexId(w), k, "editor"); await sync("colleague", "shop", "colleague");
    return { k, door };
  }
  it("a stand-in is left the list of devices and groups, also after a change; an ordinary member isn't", async () => {
    const { w, m, group } = await managed(), { k, door } = await colleague(w); await sync("till", "shop", "colleague"); expect(given("colleague", w)).toBeUndefined();
    on("shop"); await door.standIn(indexId(w), k); await sync("shop", "colleague"); expect(Object.keys(given("colleague", w)!.devices)).toEqual([m]); expect(given("colleague", w)!.devices[m]!.report).toBeUndefined();
    on("shop"); await desk()!.saveGroup({ ws: w, id: group, name: "Front counter", limits: { scope: "workspace" } }); await sync("shop", "colleague"); expect(given("colleague", w)!.groups.map((g) => g.name)).toEqual(["Front counter"]);
    expect(given("till", w)).toBeUndefined();
  });
  it("the new owner's limits reach a device after a hand-over, and its answers come to them", async () => {
    const { w, m, group } = await managed(), { k } = await colleague(w); on("shop"); await library.handOver(indexId(w), k); await sync("colleague", "till", "colleague", "till");
    on("colleague"); expect(library.inbox().filter((x) => /look after the devices of Shop now: 1/.test(x.title))).toMatchObject([{ body: expect.stringMatching(/QR codes.*don't work any more/) }]);
    await desk()!.saveGroup({ ws: w, id: group, name: "Counter", limits: { scope: "workspace", hosts: ["new.example"] } }); await sync("till"); on("till"); expect([hostAllowed("https://new.example/x", "stock"), hostAllowed("https://shop.example/x", "stock")]).toEqual([true, false]);
    on("colleague"); await desk()!.order({ ws: w, id: m }, "lock"); await sync("till", "colleague"); on("till"); expect(mayOpen("stock")).toBe(false); on("colleague"); expect(desk()!.devices().find((d) => d.id === m)).toMatchObject({ order: { what: "lock", did: "locked" } });
  });
  it("what a managed device took out stays on the others also after it was removed itself", async () => {
    const { w, m, group } = await managed(); on("shop"); const link = await desk()!.invite(w, group); on("till2"); await library.join(link, "Till 2").catch(() => undefined); await sync("shop"); on("shop"); await desk()!.letIn({ ws: w, id: desk()!.asking(w)[0]!.id });
    await sync("till2"); on("till2"); await desk()!.agree(true); await sync("shop", "till2", "shop", "till2"); on("till2"); put("stock", "tea", "not sent yet");
    on("till"); team.takeOut(w, "stock"); await sync("till", "shop"); on("shop"); await desk()!.remove({ ws: w, id: m }); await sync("till", "shop", "shop", "till2", "till2"); on("till2"); expect(JSON.stringify(library.data("stock"))).toContain("not sent yet");
  });
});

describe("a device that asks more than once", () => {
  /** Its keys are gone (put back from a backup): it needs a new link. Returns the shop's list of who asks. */
  const joins = async (w: string, group: string, d = "till", name = "Till") => { on("shop"); const link = await desk()!.invite(w, group); on(d); await library.join(link, name).catch(() => undefined); await sync("shop"); on("shop"); return desk()!.asking(w); };
  const keysGone = (w: string) => { on("till"); expect(shareOf(w)).toBeTruthy(); store.delete("secret:share"); expect(shareOf(w)).toBeFalsy(); };
  const letIn = (w: string, id: string) => { on("shop"); return desk()!.letIn({ ws: w, id }); };

  it("after a no its request is off the shop's list; the next one stands there alone, the old one can't be let in from a screen still open, and what wasn't sent arrives after the yes", async () => {
    const { w, group } = await managed(); on("till"); put("stock", "tea", "NOT SENT"); keysGone(w);
    const kept = () => { on("till"); return JSON.stringify(library.data("stock")).includes("NOT SENT"); };
    const [first, ...none] = await joins(w, group); expect(none).toEqual([]); await letIn(w, first!.id); await sync("till", "till"); on("till"); expect(desk()!.asked()).toMatchObject({ wsName: "Shop" });
    await desk()!.agree(false); await sync("till", "shop"); on("shop"); expect(desk()!.asking(w)).toEqual([]); expect(kept()).toBe(true);
    const [second, ...others] = await joins(w, group); expect(others).toEqual([]); expect(second!.id).not.toBe(first!.id); expect(second!.number).not.toBe(first!.number);
    await expect(letIn(w, first!.id)).rejects.toThrow(/isn't open any more/); expect(kept()).toBe(true);
    await letIn(w, second!.id); await sync("till", "till"); on("till"); expect(desk()!.asked()).toMatchObject({ wsName: "Shop" }); await desk()!.agree(true); await both(); await both();
    on("till"); expect(mayOpen("stock")).toBe(true); on("shop"); expect(JSON.stringify(library.data("stock"))).toContain("NOT SENT");
  });
  it("one that couldn't take its older request back: only the newest is on the list, also when its clock was set back", async () => {
    const { w, group } = await managed(); keysGone(w); const [first] = await joins(w, group); keysGone(w);
    on("shop"); const link = await desk()!.invite(w, group); on("till"); vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 2 * 864e5 }); await library.join(link, "Till").catch(() => undefined); vi.useRealTimers();
    await sync("shop"); on("shop"); const now = desk()!.asking(w); expect(now).toHaveLength(1); expect(now[0]!.id).not.toBe(first!.id); await expect(letIn(w, first!.id)).rejects.toThrow(/isn't open any more/);
  });
  it("let in, and before it answered it asked anew: the place that nobody will answer isn't shown", async () => {
    const { w, group } = await managed(); keysGone(w); const [first] = await joins(w, group); await letIn(w, first!.id); keysGone(w);
    const [second, ...others] = await joins(w, group); expect(others).toEqual([]); await letIn(w, second!.id); await sync("shop"); on("shop"); expect(shows(first!.id)).toBeUndefined(); expect(shows(second!.id)).toBeTruthy();
  });
  it.each([["said yes", true], ["hadn't answered yet", false]])("two devices from one backup: the first was let in and %s when the second asked; both get in, whoever is first", async (_, early) => {
    const { w, group } = await managed({ scope: "all" }), link = async () => { on("shop"); return desk()!.invite(w, group); };
    on("one"); put("diary", "private"); library.nearId(); disks.set("two", new Map(store)); const ids: string[] = [];
    const join = async (d: string) => { const l = await link(); on(d); await library.join(l, d).catch(() => undefined); };
    const enter = async (d: string) => { await sync("shop"); on("shop"); const q = desk()!.asking(w); expect(q.map((x) => x.name)).toEqual([d]); ids.push(q[0]!.id); await letIn(w, q[0]!.id); await sync(d, d); on(d); expect(desk()!.asked()).toMatchObject({ wsName: "Shop" }); };
    await join("one"); await enter("one"); if (early) await desk()!.agree(true);
    await join("two"); await enter("two"); expect(!!shows(ids[0]!)).toBe(early);
    if (!early) { await sync("shop"); on("one"); await desk()!.agree(true); }
    on("two"); await desk()!.agree(true);
    for (let i = 0; i < 3; i++) await sync("shop", "one", "two");
    for (const d of ["one", "two"]) { on(d); expect(library.get("stock"), d).toBeTruthy(); expect(limitsFor(), d).toHaveLength(1); }
    expect(ids.map((id) => shows(id)?.name)).toEqual(["one", "two"]);
  });
  it("let in twice, and the owner removes the newer one: the older open question is on the list again, so it can be taken back", async () => {
    const { w, group } = await managed(); keysGone(w); const [first] = await joins(w, group); await letIn(w, first!.id); keysGone(w);
    const [second] = await joins(w, group); await letIn(w, second!.id); expect(shows(first!.id)).toBeUndefined();
    await desk()!.remove({ ws: w, id: second!.id }); expect(shows(first!.id)).toMatchObject({ joining: true });
  });
  it("two devices with the same name are two", async () => {
    const { w, group } = await managed(); await joins(w, group, "till2"); const both2 = await joins(w, group, "till3"); expect(both2.map((x) => x.name)).toEqual(["Till", "Till"]); expect(new Set(both2.map((x) => x.number)).size).toBe(2);
  });
});

describe("the workspace on another device of the same person, who manages that one themselves", () => {
  const pic = `f-stock-${"c".repeat(16)}.jpg`, where = () => [...store].filter(([, v]) => v.includes("SHOPWORD") || v.includes(pic)).map(([k]) => k);
  /** The same while an erase isn't finished: its own list of what is still to go names the files, not what is in them. */
  const back = () => where().filter((k) => !k.startsWith("utopia:erasing:"));
  /** The person's tablet is an ordinary member of the shop's workspace, and shares their own sync with the till. */
  async function withTablet() {
    const { shareText } = await import("@utopia/runtime/session/shared"), code = `own-member-${Date.now()}-abcd`, { w, m, group } = await managed(), id = indexId(w);
    on("shop"); const text = shareText(shareOf(w)!); on("tab"); await library.join(text, "Tab"); const t = shareOf(w)!.me; await sync("shop"); on("shop"); await library.admit(id, t, "editor"); await sync("shop", "tab", "tab");
    on("shop"); library.save("stock", { items: [{ id: "tea", text: "SHOPWORD" }, { id: "p", text: `media:${pic}` }] }); await sync("shop", "tab", "till", "shop", "tab", "till");
    for (const d of ["tab", "till"]) { on(d); library.setSync({ relay, code }); } await sync("tab", "till", "tab", "till");
    return { w, m, group, code };
  }
  const has = (d: string) => { on(d); return JSON.stringify(library.data("stock") ?? null).includes("SHOPWORD"); };

  it("while managed, their own sync keeps nothing of it here; the erase takes all of it, says who else has it, and it doesn't come back, also after a start and when the tablet syncs late", async () => {
    const { m, code } = await withTablet();
    on("till"); expect(where()).not.toContain("utopia:crdt"); expect(where()).not.toContain("utopia:syncBase"); expect(where()).toContain("utopia:data:stock"); expect(library.data("diary")).toMatchObject({ items: [{ text: "private" }] });
    on("shop"); await desk()!.order(shows(m)! as never, "erase"); await both(); on("till"); expect(library.get("stock")).toBeFalsy(); expect(where()).toEqual([]);
    on("shop"); expect(library.inbox().filter((n) => n.title === "This person has the workspace on another device too.").map((n) => n.body)).toEqual(["Till"]);
    on("tab"); library.save("stock", { items: [{ id: "tea", text: "SHOPWORD later" }, { id: "p", text: `media:${pic}` }] }); put("diary", "private", "from the tablet"); await sync("tab", "till", "tab", "till");
    on("till"); expect(library.get("stock")).toBeFalsy(); expect(where()).toEqual([]); expect(JSON.stringify(library.data("diary"))).toContain("from the tablet");
    vi.resetModules(); const { library: anew } = await import("@utopia/device/device"); on("till"); await anew.sync().catch(() => false); await anew.sync().catch(() => false); expect(anew.get("stock")).toBeFalsy(); expect(where()).toEqual([]);
    expect(has("tab")).toBe(true); on("third"); library.setSync({ relay, code }); await sync("third", "third"); expect(has("third")).toBe(true); // nothing was deleted for the person's other devices, and the relay still has it whole
  });
  it("joined again with a new yes, it is here again", async () => {
    const { w, m, group } = await withTablet(); on("shop"); await desk()!.order(shows(m)! as never, "erase"); await both(); expect(has("till")).toBe(false);
    on("shop"); const link = await desk()!.invite(w, group); on("till"); await library.join(link, "Till").catch(() => undefined); await sync("shop", "tab", "till"); expect(has("till")).toBe(false);
    on("shop"); await desk()!.letIn({ ws: w, id: desk()!.asking(w)[0]!.id }); await sync("till", "till"); expect(has("till")).toBe(false); on("till"); await desk()!.agree(true); await both(); await both(); await sync("tab", "till"); expect(has("till")).toBe(true); expect(has("tab")).toBe(true); on("till"); expect(where()).not.toContain("utopia:crdt");
  });
  it.each(["the network goes the moment the erase is done", "it stops after the erase, before the answer is written", "no room for the note that keeps its apps out"])("%s: nothing comes back by either road, and the owner hears of it once it can", async (what) => {
    const { w, m } = await withTablet(), real = globalThis.fetch, disk = disks.get("till")!, put_ = disk.set.bind(disk), gone = () => !disk.has(`utopia:rules:${w}`); let hit = 0;
    on("shop"); await desk()!.order(shows(m)! as never, "erase"); await sync("shop");
    if (what.startsWith("the network")) globalThis.fetch = ((...a: Parameters<typeof fetch>) => (gone() ? (hit++, Promise.reject(new TypeError("Failed to fetch"))) : real(...a))) as typeof fetch;
    else disk.set = ((k: string, v: string) => { if (what.startsWith("no room") ? k === "utopia:stayOut" : k === "utopia:manage" && gone()) { hit++; throw new Error("stopped"); } return put_(k, v); }) as typeof disk.set;
    try { await sync("till", "tab", "till"); } finally { globalThis.fetch = real; delete (disk as { set?: unknown }).set; }
    expect(hit, "control: it was cut off").toBeGreaterThan(0); on("till"); expect(back()).toEqual([]); expect(mayOpen("stock") && !!library.get("stock")).toBe(false);
    on("tab"); library.save("stock", { items: [{ id: "tea", text: "SHOPWORD later" }] });
    for (let i = 0; i < 3; i++) { await sync("tab", "till"); on("till"); expect(where(), `round ${i}`).toEqual([]); expect(library.get("stock")).toBeFalsy(); }
    expect(shareOf(w)).toBeFalsy(); await sync("shop"); expect(shows(m)?.order).toMatchObject({ did: "erased", done: true }); expect(has("tab")).toBe(true); on("till"); expect(JSON.stringify(library.data("diary"))).toContain("private");
  });
  it("a full storage refuses the note, and it stops right after the erase, before the second try: at the next start, before anything is finished, no round brings anything in", async () => {
    const { w, m } = await withTablet(), disk = disks.get("till")!, set = disk.set.bind(disk), del = disk.delete.bind(disk); let refused = 0, stopped = 0;
    on("shop"); await desk()!.order(shows(m)! as never, "erase"); await sync("shop");
    disk.set = ((k: string, v: string) => { if (k === "utopia:stayOut") { refused++; throw new Error("full"); } return set(k, v); }) as typeof disk.set;
    disk.delete = (k: string) => { if (k === "utopia:lockNames" && refused === 1) { stopped++; throw new Error("stopped"); } return del(k); }; // the last thing before the second try
    try { on("till"); await library.syncShared(indexId(w)).catch(() => false); await sync("till"); } finally { delete (disk as { set?: unknown }).set; delete (disk as { delete?: unknown }).delete; }
    expect(refused, "refused once").toBeGreaterThan(0); expect(stopped, "stopped before the second try").toBeGreaterThan(0); on("till"); expect(store.has("utopia:stayOut")).toBe(false); expect(back()).toEqual([]);
    vi.resetModules(); const { library: anew } = await import("@utopia/device/device"); await import("@utopia/device/deskHere"); on("tab"); library.save("stock", { items: [{ id: "tea", text: "SHOPWORD later" }] }); await sync("tab");
    on("till"); expect(managedIn(), "not finished").toContain(w); for (const id of [indexId(w), "stock"]) { await anew.syncShared(id).catch(() => false); expect(back(), id).toEqual([]); expect(library.get("stock")).toBeFalsy(); }
    for (let i = 0; i < 3; i++) { await anew.sync().catch(() => false); expect(where(), `round ${i}`).toEqual([]); } expect(managedIn()).toEqual([]); expect(shareOf(w)).toBeFalsy();
    await sync("shop"); expect(shows(m)?.order).toMatchObject({ did: "erased", done: true }); expect(has("tab")).toBe(true); on("till"); expect(JSON.stringify(library.data("diary"))).toContain("private");
  });
  it("a picture their other devices put in their own folder or cloud isn't taken from there by the managed device, not after the erase either", async () => {
    const { m } = await withTablet(), { tidy } = await import("@utopia/device/mediaStore"), rm = vi.fn(async () => undefined), day = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    const clean = async (d: string) => { on(d); rm.mockClear(); store.set("utopia:days", JSON.stringify({ day: day(0), n: 9, seen: Object.fromEntries([8, 7, 6, 5, 4, 3, 2, 1, 0].map((n, i) => [day(n), i + 1])) })); store.set("utopia:unnamed", JSON.stringify({ [pic]: { at: Date.now() - 6 * 864e5, n: 2 } })); const now = await tidy([pic], rm).catch(() => [] as string[]); store.delete("utopia:unnamed"); return { taken: rm.mock.calls.length, now }; };
    expect((await clean("elsewhere")).taken, "control: a device that knows all of it cleans up").toBe(1);
    expect(await clean("till")).toEqual({ taken: 0, now: [] }); on("shop"); await desk()!.order(shows(m)! as never, "erase"); await both(); expect(await clean("till")).toEqual({ taken: 0, now: [] }); on("till"); expect(where()).toEqual([]);
  });
  it("without such a device the owner isn't told there is one", async () => {
    const { m } = await managed(); on("till"); library.setSync({ relay, code: `alone-${Date.now()}-abcd` }); await sync("till", "till"); on("shop"); await desk()!.order(shows(m)! as never, "erase"); await both(); on("shop"); expect(library.inbox().filter((n) => n.title.includes("another device"))).toEqual([]);
  });
});
