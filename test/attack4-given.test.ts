// Attack on the fix that keeps the list of managed devices at a hand-over (lane/DEVICES 1412e24ea; needs that code). Same set-up as attack4-managed.test.ts.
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

const link = async (w: string, k: string, name: string) => { on("shop"); const { door } = await import("@utopia/device/shareDoor"), { link: l } = await door.invite(indexId(w)); on(name); await library.join(l, name).catch(() => undefined); await sync("shop"); on("shop"); const id = Object.keys(library.shareAsks(indexId(w)))[0]!; await library.admit(indexId(w), id, "editor"); await sync(name, "shop", name); return id; };
const give = async (from: string, w: string, to: string) => { on(from); await library.handOver(indexId(w), to); };
const list = (d: string) => { on(d); return desk()!.devices().map((x) => x.id); };
describe("the list of managed devices at a hand-over", () => {
  it("a lock the device hasn't heard yet still comes after the hand-over, and the new owner can lift it", async () => {
    const { w, m } = await managed(), k = await link(w, "", "colleague"); on("shop"); await desk()!.order({ ws: w, id: m }, "lock"); await give("shop", w, k); await sync("colleague", "colleague", "till", "till", "colleague");
    on("till"); expect.soft(mayOpen("stock")).toBe(false); on("colleague"); say("the new owner reads", JSON.stringify(desk()!.devices().find((x) => x.id === m)?.order)); await desk()!.order({ ws: w, id: m }, "unlock"); await sync("till", "till"); on("till"); expect(mayOpen("stock")).toBe(true);
  });
  it("an unlock the device hasn't heard yet still comes after the hand-over", async () => {
    const { w, m } = await managed(), k = await link(w, "", "colleague"); on("shop"); await desk()!.order({ ws: w, id: m }, "lock"); await sync("till", "shop"); on("shop"); await desk()!.order({ ws: w, id: m }, "unlock"); await give("shop", w, k); await sync("colleague", "colleague", "till", "till"); on("till"); expect(mayOpen("stock")).toBe(true);
  });
  it("there and back, with a lock and new limits in between: the first owner has it all again", async () => {
    const { w, m, group } = await managed(), k = await link(w, "", "colleague"); on("shop"); const me = shareOf(w)!.me; await give("shop", w, k); await sync("colleague", "till", "shop", "colleague");
    on("colleague"); await desk()!.saveGroup({ ws: w, id: group, name: "Front", limits: { scope: "workspace", hosts: ["new.example"] } }); await desk()!.order({ ws: w, id: m }, "lock"); await sync("till", "colleague"); await give("colleague", w, me); await sync("shop", "shop", "till", "till", "shop");
    expect(list("shop")).toContain(m); expect.soft(desk()!.groups(w).map((g) => g.name)).toEqual(["Front"]); on("till"); expect.soft(mayOpen("stock")).toBe(false); expect.soft(hostAllowed("https://new.example", "stock")).toBe(true);
    on("shop"); await desk()!.order({ ws: w, id: m }, "unlock"); await sync("till", "till"); on("till"); expect(mayOpen("stock")).toBe(true);
  });
  it("a device removed between two hand-overs isn't back on the list", async () => {
    const { w, m } = await managed(), k = await link(w, "", "colleague"); on("shop"); const me = shareOf(w)!.me; await give("shop", w, k); await sync("colleague", "till", "shop", "colleague"); on("colleague"); await desk()!.remove({ ws: w, id: m }); await sync("till", "colleague", "colleague"); await give("colleague", w, me); await sync("shop", "shop"); expect(list("shop")).not.toContain(m);
  });
  it("a workspace with 300 managed devices can be handed over", async () => {
    const { w } = await managed(), k = await link(w, "", "colleague"), all = JSON.parse(store.get("utopia:manage") ?? "null") ?? {}; on("shop"); const a = JSON.parse(store.get("utopia:manage")!), one = Object.values(a.mine[w].devices)[0] as object; void all;
    for (let i = 0; i < 300; i++) a.mine[w].devices[`${i}`.padStart(16, "0")] = { ...one, name: `Tablet number ${i}`, gone: true }; store.set("utopia:manage", JSON.stringify(a)); await give("shop", w, k); await sync("colleague", "colleague"); expect(list("colleague").length).toBeGreaterThan(299);
  });
  it("whoever is no longer the stand-in no longer holds the list", async () => {
    const { w } = await managed(), k = await link(w, "", "colleague"), { door } = await import("@utopia/device/shareDoor"); on("shop"); await door.standIn(indexId(w), k); await sync("shop", "colleague"); on("colleague"); expect(store.get("utopia:manage")).toContain("Till"); on("shop"); await door.standIn(indexId(w), ""); await sync("shop", "shop", "colleague", "colleague"); on("colleague"); expect(store.get("utopia:manage") ?? "").not.toContain("Till");
  });
});
