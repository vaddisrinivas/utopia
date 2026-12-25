// Attack on managed devices (lane ATTACK4): each red test here is a finding, see docs/roadmap/reports/ATTACK4/result.md. Same set-up as device-managed-relay.test.ts.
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
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.mock("@utopia/native/erase", async (orig) => { const o = await orig<typeof import("@utopia/native/erase")>(); return { ...o, eraseWorkspace: async (ws: string) => (erase.left.length ? erase.left : o.eraseWorkspace(ws)), eraseAll: async () => { erase.all++; store.clear(); return []; } }; });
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
beforeEach(() => { disks.clear(); Object.assign(erase, { left: [], all: 0 }); });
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
  on("till"); expect(library.get("stock")).toBeFalsy(); expect(desk()!.asked()).toMatchObject({ wsName: "Shop", limits }); expect(library.inbox().filter((n) => /will manage this device/.test(n.title)), "whoever waits elsewhere is told, once").toHaveLength(1); // nothing of the workspace before "Agree"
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

describe("a lock of the whole device", () => {
  it("isn't lifted by the owner of another workspace, which can be the person's own", async () => {
    const { w, m } = await managed({ scope: "all" }), other = await second("friend", "Friends", { scope: "all" });
    on("shop"); await desk()!.order({ ws: w, id: m }, "lock"); await sync("till"); on("till"); expect(heldBy()).toMatchObject({ ws: w }); expect(mayOpen("diary")).toBe(false);
    on("friend"); await desk()!.order({ ws: other.w, id: other.m }, "lock"); await sync("till"); on("friend"); await desk()!.order({ ws: other.w, id: other.m }, "unlock"); await sync("till", "till");
    await sync("shop", "till", "shop"); say("the shop reads", JSON.stringify(shows(m)!.order)); on("till"); expect({ held: heldBy()?.ws, diary: mayOpen("diary") }).toEqual({ held: w, diary: false });
  });
  it("isn't lifted by the person's own other device either", async () => {
    const { w, m } = await managed(), { approveDevice, answerMatch, asks, info, turnOn } = await import("@utopia/sync/devicesync"), code = "till-person-own-code-9", cfg = { relay, code };
    on("till"); library.setSync(cfg); await turnOn(cfg, "Till", () => library.syncRelay());
    on("tablet"); library.setSync(cfg); await sync("tablet"); on("till"); await approveDevice(cfg, (await asks(cfg))[0]!.id); await sync("tablet"); on("tablet"); await answerMatch(cfg, "yes", async () => undefined); await sync("tablet", "till", "tablet", "till");
    on("shop"); await desk()!.saveGroup({ ws: w, id: desk()!.groups(w)[0]!.id, name: "Counter", limits: { scope: "all" } }); await sync("till"); on("till"); await desk()!.agree(true);
    on("shop"); await desk()!.order({ ws: w, id: m }, "lock"); await sync("till"); on("till"); expect(heldBy()).toMatchObject({ ws: w });
    const me = info(cfg).me, { giveOrder } = await import("@utopia/device/orderRounds");
    on("tablet"); await giveOrder(me, "lock"); await sync("till", "till"); on("tablet"); await giveOrder(me, "unlock"); await sync("till", "till");
    on("till"); expect({ held: heldBy()?.ws, diary: mayOpen("diary") }).toEqual({ held: w, diary: false });
  });
});

describe("limits", () => {
  it("hold for the workspace's app though the person had an app of their own under that id before", async () => {
    on("till"); put("stock", "my own"); on("shop"); put("stock", "tea"); const w = ws.create("Shop"); ws.assign(w, "stock", true); await team.share(w, relay);
    const g = (await desk()!.saveGroup({ ws: w, id: "", name: "Counter", limits: { scope: "workspace", hosts: ["shop.example"] } })) as string, link = await desk()!.invite(w, g);
    on("till"); await library.join(link, "Till").catch(() => undefined); await sync("shop"); on("shop"); const m = desk()!.asking(w)[0]!.id; await desk()!.letIn({ ws: w, id: m });
    await sync("till"); on("till"); await desk()!.agree(true); await both(); await both(); on("till");
    team.take(w, "stock", "aside"); await both(); await both(); on("till"); expect(JSON.stringify(library.data("stock"))).toContain("tea");
    expect.soft(hostAllowed("https://other.example", "stock")).toBe(false);
    library.setSync({ relay, code: "till-person-own-code-3" }); await library.syncRelay(); expect.soft(JSON.stringify(library.nearWire())).not.toContain("tea");
    on("shop"); await desk()!.order({ ws: w, id: m }, "erase"); await sync("till", "shop"); say("after the erase the shop reads", JSON.stringify(shows(m)?.order ?? "off the list: erased")); on("till"); expect.soft(JSON.stringify(library.data("stock") ?? null)).not.toContain("tea"); expect(JSON.stringify(library.data("stock-2"))).toContain("my own");
  });
  it("don't end in one sitting by moving the clock on a day and restarting, thirty times", async () => {
    await managed({ scope: "all", hosts: [] }); on("till"); expect(hostAllowed("https://other.example", "diary")).toBe(false);
    let last = await import("@utopia/net/manage"); vi.useFakeTimers({ toFake: ["Date"] }); const t = Date.now(), began = performance.now();
    for (let i = 1; i <= 31; i++) { vi.setSystemTime(t + i * 864e5); vi.resetModules(); const d = await import("@utopia/device/device"); d.library.syncSoon = (() => undefined) as never; await import("@utopia/device/deskHere"); last = await import("@utopia/net/manage"); await d.library.sync().catch(() => false); }
    say("restarts took", Math.round((performance.now() - began) / 1000), "s"); const w = last.managers()[0]!.ws;
    if (last.mayGoOn(w)) { last.goOn(w); const { hostAllowed: may } = await import("@utopia/net/egress"); on("shop"); await desk()!.saveGroup({ ws: w, id: desk()!.groups(w)[0]!.id, name: "Counter", limits: { scope: "all", hosts: [] } }); on("till"); await (await import("@utopia/device/device")).library.sync().catch(() => false); say("went on without a manager; after new limits from the shop a foreign address is allowed:", may("https://other.example", "diary")); }
    expect(last.mayGoOn(w) || last.managers()[0]!.free).toBe(false);
  });
});

describe("orders", () => {
  for (const again of [false, true]) it(`a lock holds though the device spoils its box${again ? ", also after its role was set again" : ""}`, async () => {
    const { w, m } = await managed(), { dh, put: over } = await import("@utopia/runtime/session/shared"), { shaHex } = await import("@utopia/util/hash"), { sha256 } = await import("@noble/hashes/sha2.js");
    on("shop"); await desk()!.order({ ws: w, id: m }, "lock"); if (again) await library.admit(indexId(w), m, "editor"); await sync("shop");
    on("till"); const c = shareOf(w)!, k = dh(c.key, c.owner); await over(relay, { id: shaHex(new Uint8Array([...k, 4]), 32), key: sha256(new Uint8Array([...k, 5])) } as never, () => ({ signed: "x", sig: "y" }));
    await sync("till", "till"); on("till"); expect(mayOpen("stock")).toBe(false);
  });
  it("a lock that waits still counts after the device moved to another group", async () => {
    const { w, m } = await managed(); on("shop"); const g = (await desk()!.saveGroup({ ws: w, id: "", name: "Kids", limits: { scope: "workspace" } })) as string;
    await desk()!.order({ ws: w, id: m }, "lock"); await desk()!.move({ ws: w, id: m }, g); await sync("till"); on("till"); expect(mayOpen("stock")).toBe(false);
  });
  it("one managed device can't take an app away from another, with what wasn't sent there", async () => {
    const { w, group } = await managed(); on("shop"); const link = await desk()!.invite(w, group); on("till2"); await library.join(link, "Till 2").catch(() => undefined); await sync("shop"); on("shop"); await desk()!.letIn({ ws: w, id: desk()!.asking(w)[0]!.id });
    await sync("till2"); on("till2"); await desk()!.agree(true); await sync("shop", "till2", "shop", "till2"); on("till2"); expect(library.get("stock")).toBeTruthy(); put("stock", "tea", "not sent yet");
    on("till"); team.takeOut(w, "stock"); await sync("till", "shop", "shop", "till2", "till2"); on("till2"); expect(!!library.get("stock")).toBe(true); expect(JSON.stringify(library.data("stock"))).toContain("not sent yet");
  });
  it("after the workspace was handed over, the new owner can unlock a device that was locked", async () => {
    const { w, m } = await managed(), index = indexId(w); on("shop"); const { link } = await (await import("@utopia/device/shareDoor")).door.invite(index);
    on("colleague"); await library.join(link, "Colleague").catch(() => undefined); await sync("shop"); on("shop"); const k = Object.keys(library.shareAsks(index))[0]!; await library.admit(index, k, "editor"); await sync("colleague", "shop", "colleague");
    on("shop"); await desk()!.order({ ws: w, id: m }, "lock"); await sync("till", "shop"); await library.handOver(index, k); await sync("colleague", "colleague", "till", "colleague", "shop", "till");
    on("colleague"); expect(shareOf(w)!.role).toBe("owner"); expect.soft(desk()!.devices().map((d) => d.id)).toContain(m);
    await desk()!.order({ ws: w, id: m }, "unlock").catch(() => undefined); await sync("till", "till"); on("till"); expect(mayOpen("stock")).toBe(true);
  });
});
