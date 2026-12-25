// @vitest-environment jsdom
// TAKE-held, the whole way: a removed device writes into the folder, another device shows it in Settings › Devices, a tap on Take brings it in, and an ordinary sync brings it to the next one.
// The library, the relay, the folder's rounds and the drawn screen are the app's own; the folder lies in memory.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-notifications", "expo-sharing", "expo-speech", "expo-web-browser", "expo-local-authentication"]) vi.doMock(m, () => ({}));
const disks = new Map<string, Map<string, string>>(), files = new Map<string, string | Uint8Array>();
let store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const text = (v: unknown) => (typeof v === "string" ? v : null);
const folder = { name: "Folder", list: async () => [...files.keys()], read: async (n: string) => text(files.get(n)), write: async (n: string, t: string) => void files.set(n, t), readBytes: async (n: string) => { const b = files.get(n); return b instanceof Uint8Array ? b : null; }, writeBytes: async (n: string, b: Uint8Array) => void files.set(n, b), remove: async (n: string) => void files.delete(n), url: async () => "" } as Store;
vi.doMock("@utopia/sync/store", async (orig) => ({ ...(await orig<object>()), openFolder: async () => folder }));
vi.doMock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => true, check: async () => true }));
vi.doMock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => store.get(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => void (v ? store.set(`secret:${n}`, v) : store.delete(`secret:${n}`)) }));
vi.doMock("@utopia/sync/nearbyHere", () => ({ startNearby: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn(), isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/devices");
const { library } = await import("@utopia/device/device");
const { answerMatch, answerRemoval, approveDevice, asks, info, joining, removeDevice, turnOn } = await import("@utopia/sync/devicesync");
const { setHardware } = await import("@utopia/runtime/descriptor");
const { act, cleanup, render } = await import("@testing-library/react");
const { createElement } = await import("react");
const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { parsePackage } = await import("@utopia/runtime/package");
library.syncSoon = (() => undefined) as never;

let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-held-")); process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  r.keepAliveTimeout = 0; // on a loaded Mac an idle connection closes just as the next request goes out on it, and tests make each request only once (test/setup/app.ts)
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());
afterEach(cleanup);

const on = (d: string) => { setHardware({ name: d }); store = disks.get(d) ?? disks.set(d, new Map()).get(d)!; }, cfg = () => library.syncConfig()!;
/** An ordinary round, as Sync now makes it: relay and folder. */
const sync = async (d: string) => { on(d); await library.syncRelay(); await library.syncFolder(); };
const change = async (d: string, f: (r: Row[]) => Row[]) => { on(d); library.save("habits", { ...library.data("habits"), habits: f(rows(d)) }); await new Promise((r) => setTimeout(r, 4)); };
type Row = { id: string; name: string };
const rows = (d: string) => { on(d); return ((library.data("habits")?.habits ?? []) as Row[]).map(({ id, name }) => ({ id, name })).sort((a, b) => a.id.localeCompare(b.id)); };
const devicesApp = readFileSync("apps/system/devices.utopia.json", "utf8"), sys = scope(JSON.parse(devicesApp).utopia.capabilities, true);
/** Settings › Devices as it is drawn on this device now. */
function screen(d: string) {
  on(d);
  const seen = render(createElement(AppView, { runtime: new AppRuntime(parsePackage(JSON.parse(devicesApp), true), undefined, { sys: () => sys.state() as never, native: async (k: string, a?: object) => (await sys.run(k.slice(4), (a ?? {}) as never)) as never }) }));
  return { shows: (t: RegExp) => t.test(seen.baseElement.textContent ?? ""), tap: (name: string) => act(async () => { seen.getByRole("button", { name }).click(); await new Promise((r) => setTimeout(r, 50)); }) };
}

it("TAKE-held: what a removed device wrote is held, shown, taken with a tap, and an ordinary sync brings it to the next device", async () => {
  const code = "held-whole-way-aaaa-bbbb", all = ["Mac", "Phone", "Lost"];
  on("Mac");
  library.setSync({ relay, code });
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "one", name: "one" }] });
  await turnOn(cfg(), "Mac", () => library.syncRelay());
  for (const d of all.slice(1)) {
    on(d); library.setSync({ relay, code }); await library.syncRelay().catch(() => undefined);
    on("Mac"); await approveDevice(cfg(), (await asks(cfg()))[0]!.id);
    on(d); await library.syncRelay().catch(() => undefined); await answerMatch(cfg(), "yes", () => library.syncRelay());
  }
  for (const d of [...all, ...all]) await sync(d);
  for (const d of all) expect(rows(d), d).toEqual([{ id: "one", name: "one" }]);

  on("Lost"); const lost = info(cfg()).me;
  on("Mac"); await removeDevice(cfg(), lost); await sync("Mac");
  on("Phone"); await library.syncRelay().catch(() => undefined);
  for (const q of joining(cfg()).held) await answerRemoval(cfg(), q.id, true, q.outs, () => library.syncRelay());
  await sync("Phone");

  files.clear(); // it puts its own library in place of yours
  await change("Lost", (r) => [...r, { id: "late", name: "from the lost one" }]);
  await library.syncFolder();
  for (const d of ["Mac", "Phone"]) { await sync(d); expect(rows(d), `${d} takes nothing by itself`).toEqual([{ id: "one", name: "one" }]); }

  const p = screen("Mac");
  expect(p.shows(/Look inside/)).toBe(true);
  await p.tap("Look inside");
  expect(p.shows(/from the lost one/)).toBe(true);
  await p.tap("Take");
  expect(p.shows(/older Utopia/)).toBe(false);
  const both = [{ id: "late", name: "from the lost one" }, { id: "one", name: "one" }];
  expect(rows("Mac")).toEqual(both);
  cleanup(); expect(screen("Mac").shows(/Look inside/)).toBe(false); cleanup();
  for (const d of ["Mac", "Phone", "Mac", "Phone"]) await sync(d);
  for (const d of ["Mac", "Phone"]) {
    expect(rows(d), d).toEqual(both);
    expect(library.conflicts(), d).toEqual([]);
    expect(screen(d).shows(/Look inside/), `${d} asks no more`).toBe(false); cleanup();
  }
});
