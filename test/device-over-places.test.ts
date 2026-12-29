// @vitest-environment jsdom
// Settings › Devices where no list of devices is kept: device keys off, a Google account, a folder. Nothing can be removed there, so a lost device leads straight to starting over (ADR 0168).
// The screen's own buttons, tapped from the question to Finish; the relay is the real one, the Drive a fake, the folder in memory.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { drive } from "./fakes";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-local-authentication", "expo-location", "expo-notifications", "expo-print", "expo-sharing", "expo-sms", "expo-store-review"]) vi.doMock(m, () => ({}));
type Files = Map<string, string | Uint8Array>;
const it_ = vi.hoisted(() => ({ has: true })), disks = new Map<string, Map<string, string>>(), places = new Map<string, Files>();
let store = new Map<string, string>(), me = "";
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.doMock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => it_.has, check: async () => true }));
vi.doMock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => store.get(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => void (v ? store.set(`secret:${n}`, v) : store.delete(`secret:${n}`)) }));
const str = (v?: string | Uint8Array) => (typeof v === "string" ? v : null);
const folder = (f: Files): Store => ({ name: "Shared", list: async () => [...f.keys()], read: async (n) => str(f.get(n)), write: async (n, t) => void f.set(n, t), readBytes: async (n) => { const b = f.get(n); return b instanceof Uint8Array ? b : null; }, writeBytes: async (n, b) => void f.set(n, b), remove: async (n) => void f.delete(n), url: async () => "" });
let picked: Files | null = null;
vi.doMock("@utopia/sync/store", async (orig) => ({ ...(await orig<object>()), openFolder: async () => (places.has(me) ? folder(places.get(me)!) : null), pickFolder: async () => void places.set(me, picked!), folderName: () => (places.has(me) ? "Shared" : ""), forgetFolder: async () => void places.delete(me) }));
const G = drive(), wire = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => (String(u).includes("googleapis.com") ? G.fetch(String(u), init) : wire(u, init))) as never;
vi.doMock("@utopia/runtime/session/drive", async (orig) => { const m = await orig<typeof import("@utopia/runtime/session/drive")>(); return { ...m, storeIo: (x: Store, name: string) => m.storeIo(x, name, 0), appData: async () => m.driveStore("tok", { folder: "appDataFolder" } as never), signInGoogle: async () => undefined }; });
vi.doMock("@utopia/device/mediaStore", async (orig) => ({ ...(await orig<object>()), blobHome: async () => null, kept: { get: async () => null, put: async () => undefined, url: async () => null, drop: async () => undefined } })); // no picture lies here
vi.doMock("@utopia/sync/nearbyHere", () => ({ startNearby: async () => undefined, stopNearby: () => undefined, adding: () => null, answerAdding: () => undefined, addDevice: async () => "" }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn(), isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
vi.setConfig({ testTimeout: 90_000 });
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/devices"); await import("../src/shell/sys/storage");
const { library } = await import("@utopia/device/device");
const { agree } = await import("@utopia/device/asks");
const { comeOver, startingOver } = await import("@utopia/device/startOver");
const { info } = await import("@utopia/sync/devicesync");
const { setHardware } = await import("@utopia/runtime/descriptor");
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { createElement } = await import("react");
const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { parsePackage } = await import("@utopia/runtime/package");
const { router } = await import("expo-router");
library.syncSoon = (() => undefined) as never;
const caps = (f: string) => scope(JSON.parse(readFileSync(`apps/system/${f}.utopia.json`, "utf8")).utopia.capabilities, true), s = caps("devices"), st = caps("storage");
const on = (d: string) => { me = d; setHardware({ name: d }); store = disks.get(d) ?? disks.set(d, new Map()).get(d)!; }, tick = () => new Promise((r) => setTimeout(r, 5));
const over = () => s.state().over as Record<string, any>;
const { unwired } = await import("./support/wired");
const page = JSON.parse(readFileSync("apps/system/devices.utopia.json", "utf8"));
function screen() {
  cleanup();
  const app = parsePackage(page, true), runtime = () => new AppRuntime(app, undefined, { sys: () => s.state() as never, native: async (k: string, a?: object) => (await s.run(k.slice(4), (a ?? {}) as never)) as never });
  const draw = () => { cleanup(); expect(unwired(page, s.state())).toEqual([]); return render(createElement(AppView, { runtime: runtime() })); }; let seen = draw(); // the app draws anew after each call; here each tap does
  const wait = () => new Promise((r) => setTimeout(r, 60)), then = async (f: () => void) => { await act(async () => { f(); await wait(); }); seen = draw(); };
  return {
    has: (name: string) => !!seen.queryByRole("button", { name }), text: () => seen.baseElement.textContent ?? "",
    tap: (name: string, role = "button") => then(() => seen.getByRole(role, { name }).click()),
    type: (label: string, value: string) => act(async () => { fireEvent.change(seen.getByLabelText(label), { target: { value } }); await wait(); }), // not drawn anew: the text is in the field
  };
}
let relay = "", server: { close(): void }, n = 0;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-places-")); process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  Object.assign(r, { keepAliveTimeout: 0 }); // a loaded machine idles past the default 5 s: a connection closed then is a lost request
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());
afterEach(cleanup);
beforeEach(() => { disks.clear(); places.clear(); it_.has = true; s.run("removal.no"); vi.mocked(router.push).mockClear(); });

const notes = () => ((library.data("notes")?.items ?? []) as { id: string }[]).map((x) => x.id).sort();
const write = async (id: string) => { library.save("notes", { items: [...((library.data("notes")?.items ?? []) as object[]), { id, text: id }] } as never); await tick(); };
const go = async (d: string) => { on(d); await library.sync(); await tick(); };
type Place = "relay" | "google" | "folder";
/** Mac, the phone that gets lost, and a tablet, each with a note of its own that all have. */
async function start(at: Place) {
  const code = `places-old-code-${++n}`, files: Files = new Map();
  for (const d of ["Mac", "Phone", "Tablet"]) {
    on(d); library.setSync({ relay: at === "relay" ? relay : at === "google" ? "google" : "", code }); if (at === "folder") places.set(d, files);
    if (d === "Mac") library.install(parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))) as never, undefined as never);
    else await library.sync();
    await tick(); await write(d); await library.sync();
  }
  for (const d of ["Mac", "Phone", "Tablet"]) await go(d);
  on("Mac");
  return { code, files };
}
for (const at of ["relay", "google", "folder"] as Place[]) it(`${at}: from "Lost a device?" to Finish, by the buttons; the phone gets nothing new and nobody loses anything`, async () => {
  const { code, files } = await start(at); expect(notes()).toEqual(["Mac", "Phone", "Tablet"]);
  let p = screen(); expect(p.has("Remove")).toBe(false); await p.tap("Lost a device? Start over"); expect(p.text()).toContain("Tick the devices you keep"); expect(library.vaultCode()).toBe(code);
  await p.tap("Cancel"); expect(startingOver()).toBeNull(); p = screen();
  await p.tap("Lost a device? Start over"); await p.tap("Tablet", "checkbox"); await p.type("Another device you keep", "Old laptop"); await p.tap("Add"); expect(p.text()).toContain("These come along: Tablet, Old laptop.");
  await p.tap("Start over"); await vi.waitFor(() => expect(library.vaultCode()).not.toBe(code), 5000); await tick(); const fresh = library.vaultCode();
  if (at === "folder") {
    p = screen(); expect(p.text()).toContain("Choose a new, empty folder"); await p.tap("Open Storage"); await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/settings/storage"), 2000);
    picked = new Map(); expect(await st.run("storage.pickFolder")).toMatch(/what is left to do/); await tick();
  }
  await vi.waitFor(() => expect(startingOver()!.step).toBe("devices"), 5000);
  expect(startingOver()).toMatchObject({ first: true, step: "devices", missing: [{ id: "Tablet" }, { id: "Old laptop" }] });
  if (at === "google") expect(JSON.stringify(over())).toContain("until Google signs it out");
  // "Sync now" in Storage meanwhile, with the code that is there: this device stays the first
  if (at === "relay") { await st.run("storage.relaySync", { relay, code: fresh }); await tick(); expect(startingOver()).toMatchObject({ first: true, step: "devices" }); }
  if (at === "google") { await st.run("storage.googleSync"); await tick(); expect(startingOver()).toMatchObject({ first: true, step: "devices" }); }
  await write("after");

  on("Tablet"); await write("unsent");
  if (at === "google") expect(await st.run("storage.useCode", { code: fresh })).not.toMatch(/^✗/);
  else expect(await agree({ sync: { relay: at === "relay" ? relay : "", code: fresh } })).toBe("/settings/devices");
  await tick();
  if (at === "folder") { expect(screen().text()).toContain("the one your first device uses now"); picked = places.get("Mac")!; expect(await st.run("storage.pickFolder")).not.toMatch(/^✗/); await tick(); }
  await vi.waitFor(() => expect(startingOver()!.step).toBe("done"), 5000); await screen().tap("Finish, and delete the copy from before"); expect(startingOver()).toBeNull();
  await go("Mac"); await go("Tablet"); await go("Mac"); expect(notes()).toEqual(["Mac", "Phone", "Tablet", "after", "unsent"]); await go("Tablet"); expect(notes()).toEqual(["Mac", "Phone", "Tablet", "after", "unsent"]);

  on("Phone"); await library.sync().catch(() => undefined); expect(notes()).not.toContain("after"); if (at === "folder") expect(places.get("Mac")).not.toBe(files);
  on("Mac"); await s.run("over.came", { id: "Tablet" }); p = screen(); expect(p.text()).toContain("Old laptop is still missing."); await p.tap("Go on without it");
  await vi.waitFor(() => expect(startingOver()!.step).toBe("done"), 2000); await screen().tap("Finish, and delete the copy from before"); expect(startingOver()).toBeNull(); expect(screen().has("Lost a device? Start over")).toBe(true);
});
it("a device is ticked off with its button, and a browser without an unlock can start over too", async () => {
  it_.has = false; await start("relay"); let p = screen(); await p.tap("Lost a device? Start over"); await p.tap("Tablet", "checkbox"); await p.tap("Start over"); await vi.waitFor(() => expect(startingOver()?.step).toBe("devices"), 5000);
  await tick(); p = screen(); await p.tap("It has the new code"); await vi.waitFor(() => expect(startingOver()!.missing).toEqual([]), 2000);
});
it("New in Storage leads to the question where no list is kept, and changes nothing by itself; synced again after the first time it stays the same code", async () => {
  const { code } = await start("relay"), made = (await st.run("storage.newCode")) as string;
  expect(await st.run("storage.relaySync", { relay, code: made })).toMatch(/starting over/); expect(library.vaultCode()).toBe(code); expect(router.push).toHaveBeenCalledWith("/settings/devices");
  on("Lone"); const own = (await st.run("storage.newCode")) as string; await st.run("storage.relaySync", { relay, code: own }); await tick(); expect(library.vaultCode()).toBe(own); await st.run("storage.relaySync", { relay, code: own }); expect(library.vaultCode()).toBe(own); expect(startingOver()).toBeNull();
});
it("device keys turned on elsewhere: a device that synced a moment ago asks to join at once, and says so", async () => {
  await start("relay"); expect(await s.run("devices.enable")).toMatch(/Device keys are on/); on("Tablet"); await write("mine"); await expect(library.sync()).rejects.toThrow(/approve this one/);
  expect(await st.run("storage.relaySync", { relay, code: library.vaultCode() })).toMatch(/approve this one/); expect(notes()).toEqual(["Mac", "Phone", "Tablet", "mine"]); on("Mac"); expect(await s.run("devices.asks")).toMatchObject([{ line: expect.stringContaining("Tablet") }]);
});
it("a mistyped code changes nothing: it is said and stays to be looked at, one tap brings the old one back, and New starts over from it", async () => {
  const { code } = await start("relay"), wrong = `${code}x`, had = () => [...store].filter(([k]) => k !== "utopia:egress" && !k.includes("log")).sort(), lies = () => readdirSync(process.env.RELAY_DIR!, { recursive: true }).sort(); on("Tablet"); await write("mine");
  const was = [had(), lies()], sync = (c: string, r = relay) => st.run("storage.relaySync", { relay: r, code: c }); expect(await sync(wrong)).toMatch(/^✗ No other device was found under this sync code/);
  expect(await sync(wrong, "http://127.0.0.1:9")).toMatch(/^✗/); expect([had(), lies()]).toEqual(was); expect(over()).toMatchObject({ on: [] }); // not reached: nobody can say, so nothing changes either
  expect(await st.run("storage.oldCode")).toBe(code); expect(await sync(code)).toMatch(/^✓/); await go("Mac"); expect(notes()).toEqual(["Mac", "Phone", "Tablet", "mine"]);
  on("Tablet"); await sync(wrong); const made = (await st.run("storage.newCode")) as string; expect(await sync(made)).toMatch(/starting over/); const p = screen(); await p.tap("Lost a device? Start over"); expect(p.text()).toContain("Tick the devices you keep");
  await p.tap("Mac", "checkbox"); await p.tap("Start over"); await vi.waitFor(() => expect(startingOver()?.step).toBe("devices"), 5000); await tick(); expect([code, wrong]).not.toContain(library.vaultCode()); expect(notes()).toEqual(["Mac", "Phone", "Tablet", "mine"]);
  const now = library.vaultCode(); on("Mac"); expect(await sync(now)).toMatch(/^✓/); expect(library.vaultCode()).toBe(now); // and a right one is taken as before
});
it("a mistyped code with device keys on: the device keeps its place on the list; a new device's is refused before it sends anything", async () => {
  const { code } = await start("relay"), lies = () => readdirSync(process.env.RELAY_DIR!, { recursive: true }).length; expect(await s.run("devices.enable")).toMatch(/Device keys are on/); await go("Mac"); await write("late");
  expect(await st.run("storage.relaySync", { relay, code: `${code}x` })).toMatch(/^✗ No other device was found/); await library.sync(); expect(info(library.syncConfig()).status).toBe("on"); expect(notes()).toContain("late");
  on("New"); const was = lies(); expect(await st.run("storage.relaySync", { relay, code: `${code}x`, join: true })).toMatch(/^✗ No other device was found/); expect(library.syncConfig()).toBeNull(); expect(lies()).toBe(was);
  expect(await st.run("storage.relaySync", { relay, code, join: true })).toMatch(/approve this one/); expect(library.vaultCode()).toBe(code);
});
it("a device that an earlier version left under a mistyped code can start over from there", async () => {
  await start("relay"); await comeOver({ relay, code: `lost-${n}-code` }).catch(() => undefined); const p = screen(); await p.tap("Lost a device? Start over"); await p.tap("Tablet", "checkbox"); await p.tap("Start over");
  await vi.waitFor(() => expect(startingOver()).toMatchObject({ first: true, step: "devices" }), 5000); await tick(); await library.sync(); expect(notes()).toEqual(["Mac", "Phone", "Tablet"]);
});
it("a device that never synced has no such button", () => { on("Alone"); expect(over().lost).toEqual([]); expect(screen().has("Lost a device? Start over")).toBe(false); });
it("files that can't be fetched: named on the screen, nothing changed; Go on tries again, Go on without them goes on", async () => {
  const { code } = await start("relay"); library.save("notes", { items: [...((library.data("notes")!.items ?? []) as object[]), { id: "pic", text: "media:f-notes-0011223344556677.png" }] } as never); await tick();
  let p = screen(); await p.tap("Lost a device? Start over"); await p.tap("Tablet", "checkbox"); await p.tap("Start over"); await vi.waitFor(() => expect(startingOver()?.lacks).toHaveLength(1), 5000); await tick();
  p = screen(); expect(p.text()).toMatch(/These files aren't on this device yet: .* \(1\)/); expect(library.vaultCode()).toBe(code);
  await p.tap("Go on"); await tick(); p = screen(); expect(startingOver()!.step).toBe("code"); expect(library.vaultCode()).toBe(code); expect(p.has("Go on without the connection")).toBe(false);
  await p.tap("Go on without them"); await vi.waitFor(() => expect(startingOver()!.step).toBe("devices"), 5000); expect(library.vaultCode()).not.toBe(code); await tick(); expect(screen().has("Go on without them")).toBe(false);
});
it("the sync file in the Google account is gone: Storage and Devices say so with the way out, which leads to a new code; then it is quiet again", async () => {
  await start("google"); const fresh = library.vaultCode(); G.files.filter((f) => f.name.startsWith("utopia-sync")).forEach((f) => { f.trashed = true; });
  await write("later"); await expect(library.sync()).rejects.toThrow(/gone, older or damaged/);
  const { harm } = await import("../src/shell/sys/startover"); expect(unwired(JSON.parse(readFileSync("apps/system/storage.utopia.json", "utf8")), { storage: { harm: harm() } }).filter((x) => x.includes("harm"))).toEqual([]); expect(harm()[0]!.text).toMatch(/^Your sync file in your Google account is gone/); st.run("storage.devices"); expect(router.push).toHaveBeenCalledWith("/settings/devices");
  let p = screen(); expect(p.text()).toContain("gone, older or damaged"); await p.tap("Lost a device? Start over"); expect(p.text()).toContain("Tick the devices you keep");
  expect(await s.run("over.begin")).not.toMatch(/^✗/); await tick(); await vi.waitFor(() => expect(library.vaultCode()).not.toBe(fresh), 5000); await library.sync(); expect(harm()).toEqual([]);
  for (const f of G.files.filter((x) => x.name.startsWith("utopia-sync"))) f.trashed = true;
  await expect(library.sync()).rejects.toThrow(/gone, older/); p = screen(); expect(p.has("Lost a device? Start over")).toBe(false); expect(p.text()).toContain("Finish this one first");
});
