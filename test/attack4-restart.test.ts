// Attack on managed devices: a relay that shows an old state, and a restart of the app. A file of its own, because a restart here loads every module anew: cases after it would work with two copies of each. Same set-up as attack4-merged.test.ts.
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
vi.setConfig({ testTimeout: 120_000 });
const { library } = await import("@utopia/device/device");
const { desk } = await import("@utopia/device/deviceDesk");
await import("@utopia/device/deskHere");
const ws = await import("@utopia/device/workspace");
const team = await import("@utopia/device/workspaceShare");
const { heldBy, mayOpen, managedIn } = await import("@utopia/net/rules");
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

/** What the relay answers to the device `d`: "old" shows what was kept while recording. */
const wire = globalThis.fetch, seen = new Map<string, Response>(); let tape: "" | "keep" | "old" = "", whose = "";
globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
  const me = store === disks.get(whose), get = (i?.method ?? "GET") === "GET", key = String(u);
  if (me && get && tape === "old" && seen.has(key)) return seen.get(key)!.clone();
  const r = await wire(u, i); if (me && get && tape === "keep") seen.set(key, r.clone()); return r;
}) as typeof fetch;
beforeEach(() => { tape = ""; seen.clear(); });
const order = async (d: string, w: string, m: string, what: "lock" | "unlock" | "erase") => { on(d); return desk()!.order({ ws: w, id: m }, what).then(() => "given", (e: Error) => `refused: ${e.message}`); };
const at = (d: string, w: string) => { on(d); return { held: !!heldBy(), opens: !!mayOpen("stock"), stock: !!library.get("stock"), diary: JSON.stringify(library.data("diary") ?? null).includes("private"), managed: managedIn().includes(w) }; };
const LOCKED = { held: true, opens: false, stock: true, diary: true, managed: true };

describe("orders in the wrong order", () => {
  it("a relay that shows the time before the lock doesn't unlock, nor after a restart of the app", async () => {
    const { w, m } = await managed({ scope: "all" }); whose = "till"; tape = "keep"; await sync("till", "till"); tape = ""; await order("shop", w, m, "lock"); await sync("till"); tape = "old"; await sync("till", "till"); expect(at("till", w)).toEqual(LOCKED);
    vi.resetModules(); on("till"); const d = await import("@utopia/device/device"); d.library.syncSoon = (() => undefined) as never; await import("@utopia/device/deskHere"); await d.library.sync().catch(() => undefined); expect(!!(await import("@utopia/net/rules")).heldBy()).toBe(true);
  });
});
