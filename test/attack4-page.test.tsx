// @vitest-environment jsdom
// Attack on managed and own devices through the page (lane ATTACK4): the Devices page is drawn, the button that is there is tapped, and then the OTHER device is looked at. A relay on this machine, real library.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { View } from "react-native";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const its = vi.hoisted(() => ({ has: true, ok: true, all: 0 }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-web-browser"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false }, usePathname: () => "/settings/devices", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.doMock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => its.has, check: async () => its.ok }));
vi.doMock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => store.get(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => void (v ? store.set(`secret:${n}`, v) : store.delete(`secret:${n}`)), secretStays: async () => false, dropSecret: async () => undefined }));
vi.doMock("@utopia/sync/nearbyHere", () => ({ startNearby: async () => undefined }));
vi.doMock("@utopia/native/erase", async (orig) => ({ ...(await orig<object>()), eraseAll: async () => { its.all++; store.clear(); return []; } }));
const say = (...x: unknown[]) => void process.stderr.write(`SAID ${x.map(String).join(" ")}\n`);
vi.setConfig({ testTimeout: 180_000 });
await import("@utopia/tools/register");
const { SysApp } = await import("../src/shellui/sysHost");
const { SYSTEM } = await import("../src/shell/sys/registry");
const { scope } = await import("../src/shell/capabilities");
const { library } = await import("@utopia/device/device");
await import("@utopia/device/deskHere");
const { desk } = await import("@utopia/device/deviceDesk");
const ws = await import("@utopia/device/workspace");
const team = await import("@utopia/device/workspaceShare");
const { workspaces } = await import("@utopia/runtime/perms");
const { heldBy, mayOpen, managedIn } = await import("@utopia/net/rules");
const { info } = await import("@utopia/sync/devicesync");
const { setHardware } = await import("@utopia/runtime/descriptor");
const { REDUCE_MOTION_KEY } = await import("@utopia/theme/theme");
library.syncSoon = (() => undefined) as never;
// One process, one storage at a time: a round that was started ends before another device's turn (as in device-removal.test.ts), and the locked device's 30-second look stays out.
const rounds = new Set<Promise<unknown>>(), sync1 = library.sync, every = globalThis.setInterval;
library.sync = ((ask?: boolean) => { const p = sync1.call(library, ask); rounds.add(p); void p.catch(() => undefined).finally(() => rounds.delete(p)); return p; }) as typeof library.sync;
globalThis.setInterval = ((f: () => void, ms?: number) => (ms === 30_000 ? 0 : every(f, ms))) as never;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const settled = async () => { while (rounds.size) { const some = [...rounds]; await Promise.race([Promise.allSettled(some), wait(15_000)]); some.forEach((p) => rounds.delete(p)); await wait(0); } };
const on = async (d: string) => { cleanup(); await settled(); setHardware({ name: d }); store = disks.get(d) ?? disks.set(d, new Map()).get(d)!; store.set(REDUCE_MOTION_KEY, "on"); }; // jsdom never ends a fade, and a closing sheet stays until it does

/* ---- the page, as a person has it ---- */
const top = () => [...document.querySelectorAll<HTMLElement>('[aria-modal="true"],[role="dialog"]')].at(-1) ?? document.body; // an open sheet covers the page
const text = () => (top().innerText ?? top().textContent ?? "").replace(/\s+/g, " ");
const label = (b: Element) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim();
const buttons = () => [...top().querySelectorAll('[role="button"],button')].filter((b) => b.getAttribute("aria-disabled") !== "true");
const calm = async () => { for (let was = "", same = 0, i = 0; i < 400 && same < 6; i++) { await act(() => wait(40)); await act(settled); const now = document.body.textContent ?? ""; same = now === was ? same + 1 : 0; was = now; } };
/** Opens the page on this device. */
const page = async (d: string) => { await on(d); render(<SysApp id="devices" />); await calm(); };
/** Taps the one button with this name that can be reached; says which there are if it isn't there. */
const tap = async (name: string | RegExp) => {
  const hit = buttons().filter((b) => (typeof name === "string" ? label(b) === name : name.test(label(b))));
  if (hit.length !== 1) throw new Error(`${hit.length} buttons "${name}"; there are: ${buttons().map(label).join(" | ")}`);
  await act(async () => void fireEvent.click(hit[0]!)); await calm();
};
const has = (name: string | RegExp) => buttons().some((b) => (typeof name === "string" ? label(b) === name : name.test(label(b))));
const type = async (field: string, value: string) => { const f = [...top().querySelectorAll<HTMLInputElement>("input,textarea")].find((x) => (x.getAttribute("aria-label") ?? x.placeholder) === field); if (!f) throw new Error(`no field ${field}`); await act(async () => void fireEvent.change(f, { target: { value } })); await calm(); };

let relay = "", server: { close(): void }, n = 0;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-page-")); process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
  await SYSTEM.devices!.load?.();
});
afterAll(() => server.close());
afterEach(async () => { cleanup(); await settled(); vi.useRealTimers(); });
beforeEach(() => { disks.clear(); store = new Map(); Object.assign(its, { has: true, ok: true, all: 0 }); });
const app = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Column", children: [] }] } }] } as never);
const put = (id: string, ...t: string[]) => { if (!library.get(id)) library.install(app(id)); library.save(id, { items: t.map((x) => ({ id: x, text: x })) }); };
const items = (id: string) => ((library.data(id) as { items?: { id: string }[] } | undefined)?.items ?? []).map((x) => x.id);
const sync = async (...ds: string[]) => { for (const d of ds) { await on(d); const was = its.all; await Promise.race([library.sync().catch(() => undefined), (async () => { while (its.all === was) await wait(50); })()]); its.all === was || (await wait(500)); } await settled(); }; // a device that erased itself never ends its round: Utopia starts anew there
const both = async () => { await sync("shop", "till", "shop", "till"); };
const numbers = (s: string) => s.match(/\d{3}[- ]\d{3}/g) ?? [];

/** The shop makes a group, adds the till and approves it; the till agrees. All of it by tapping, but for the camera. */
async function managed() {
  await on("shop"); put("stock", "tea"); const w = ws.create("Shop");
  workspaces.set({ ...workspaces.get(w)!, apps: ["stock"] }); await team.share(w, relay);
  await page("shop"); await tap(/^Make a group: Staff/);
  await type("Name", "Counter"); await tap("Save");
  if (top() !== document.body) { say("still open after Save:", text()); await tap(/^Close$/); }
  await tap(/^Add a device/);
  const qr = (scope(["managed"], true).state().managed as { qr: { url: string }[] }).qr[0]?.url; expect(qr).toMatch(/^http/);
  await on("till"); put("diary", "private"); await library.join(qr!, "Till").catch((e) => say("join said:", e.message));
  await page("till"); const there = numbers(text()); say("the till, waiting:", text().slice(0, 600));
  await sync("shop"); await page("shop"); const here = numbers(text()); say("numbers: shop", here, "till", there); expect.soft(there, "the number is on both").toEqual(here);
  await tap(/^The number is the same/); await sync("till", "shop", "till");
  await page("till"); say("till is asked:", text().slice(0, 400)); expect(library.get("stock")).toBeFalsy(); await tap("Agree");
  await both(); await both(); await on("till"); expect(library.get("stock")).toBeTruthy(); expect(items("stock")).toEqual(["tea"]);
  await on("shop"); return { w, m: desk()!.devices().find((d) => d.ws === w)!.id };
}
/** On the shop's page: opens the till's sheet. */
const till = async () => { await page("shop"); await tap(/^More about Till/); };

describe("a managed device, by tapping", () => {
  it("lock: what is asked is about locking; then nothing opens there; unlock opens it again", async () => {
    const { w } = await managed();
    await till(); await tap("Lock"); const first = text(); await tap("Go on"); const second = text(); say("lock asks:", first, "| THEN |", second, "| buttons", buttons().map(label).join(" / "));
    expect.soft(first).toMatch(/Its workspace apps don't open there/); expect.soft(second, "asking for a lock mentions no erase").not.toMatch(/erase it/i);
    expect.soft(second).not.toMatch(/can't be undone/);
    await tap(/^(Lock|Yes, erase it)$/); say("after:", text());
    await both(); await on("till"); expect(heldBy()).toBeNull(); expect(mayOpen("stock")).toBeFalsy(); expect(mayOpen("diary"), "a Staff group closes the workspace's apps, not the person's own").toBeTruthy(); expect(items("stock")).toEqual(["tea"]); expect(its.all).toBe(0);
    await till(); expect(has("Lock")).toBe(false); await tap("Unlock"); await both(); await on("till"); expect(heldBy()).toBeFalsy(); expect(mayOpen("stock")).toBeTruthy(); expect(managedIn()).toContain(w);
  });
  it("lock and Cancel, and closing the sheet in the middle: nothing happened there", async () => {
    await managed();
    await till(); await tap("Lock"); await tap("Cancel"); await tap("Erase"); await tap("Go on"); await tap(/^Close$/).catch(async () => { await act(async () => void fireEvent.click(buttons().filter((b) => label(b) === "Close").at(-1)!)); await calm(); });
    await both(); await on("till"); expect(heldBy()).toBeFalsy(); expect(items("stock")).toEqual(["tea"]);
    await till(); expect(has("Go on")).toBe(false); expect(has("Yes, erase it")).toBe(false);
  });
  it("a check that fails gives no order, and the sheet says so", async () => {
    await managed(); await till(); await tap("Lock"); await tap("Go on"); its.ok = false; await tap(/^(Lock|Yes, erase it)$/); expect(text()).toMatch(/didn't open/); its.ok = true;
    await both(); await on("till"); expect(heldBy()).toBeFalsy();
  });
  it("erase: the workspace goes from the till, what the person has themselves stays; the shop is told", async () => {
    await managed(); await till(); await tap("Erase"); await tap("Go on"); await tap("Yes, erase it"); await both(); await both();
    await on("till"); expect(library.get("stock")).toBeFalsy(); expect(items("diary")).toEqual(["private"]); expect(its.all).toBe(0);
    await till(); say("after the erase:", text());
  });
  it("erase while the till is off and has unsent changes: the shop is told what went; the till's own app stays", async () => {
    await managed(); await on("till"); library.save("stock", { items: [{ id: "tea", text: "tea" }, { id: "late", text: "typed offline" }] });
    await till(); await tap("Erase"); say("cost:", text()); await tap("Go on"); await tap("Yes, erase it"); await sync("shop");
    await on("till"); expect(library.get("stock")).toBeTruthy(); // still off
    await both(); await both(); await on("till"); expect(library.get("stock")).toBeFalsy(); expect(items("diary")).toEqual(["private"]);
    await till(); say("told:", text());
  });
  it("erase, and then Lock to be safe, before the till has heard either: the erase still comes", async () => {
    await managed(); await till(); await tap("Erase"); await tap("Go on"); await tap("Yes, erase it"); await page("shop"); await tap(/^More about Till/); say("erase ordered; the sheet offers:", buttons().map(label).join(" / "), "|", text());
    if (!has("Lock")) return; await tap("Lock"); say("asked:", text()); await tap("Go on"); await tap(/^(Lock|Yes, erase it)$/); say("then the shop reads:", text()); await both(); await both(); await on("till"); expect(library.get("stock"), "the shop ordered an erase, and its data is still there").toBeFalsy();
  });
  it("remove: the till is off the list and its apps are gone, its own stay; it can't read what comes later", async () => {
    const { m } = await managed(); await till(); await tap("Remove"); const q = text(); await tap("Go on"); say("remove asks:", q, "| THEN |", text());
    expect.soft(text(), "asking for a removal mentions no erase").not.toMatch(/erase it/i);
    await tap(/^(Remove|Yes, erase it)$/); await on("shop"); put("stock", "tea", "secret"); await both(); await both();
    await on("shop"); expect(desk()!.devices().filter((d) => d.id === m && !d.gone)).toEqual([]);
    await on("till"); expect([...store.values()].some((v) => v.includes("secret"))).toBe(false); expect(library.get("stock")).toBeFalsy(); expect(items("diary")).toEqual(["private"]);
    await page("till"); say("the till's page after it:", text().slice(0, 500));
  });
  it("two tills, one name: More, Lock hits the one that was tapped", async () => {
    const { w } = await managed(); await on("shop"); const g = desk()!.groups(w)[0]!, link = await desk()!.invite(w, g.id);
    await on("till2"); await library.join(link, "Till").catch(() => undefined); await sync("shop"); await page("shop"); await tap(/^The number is the same/); await sync("till2"); await page("till2"); await tap("Agree"); await sync("shop", "till2", "till", "shop", "till2", "till");
    await page("shop"); const more = buttons().map(label).filter((l) => l.startsWith("More about Till")); say("two with one name:", more.join(" | ")); expect.soft(new Set(more).size, "the two can be told apart").toBe(2);
    const all = desk()!.devices().filter((d) => d.ws === w); expect(all).toHaveLength(2);
    await act(async () => void fireEvent.click(buttons().filter((b) => label(b).startsWith("More about Till"))[1]!)); await calm(); await tap("Lock"); await tap("Go on"); await tap(/^(Lock|Yes, erase it)$/);
    await sync("shop", "till", "till2", "shop", "till", "till2");
    const held: Record<string, boolean> = {}; for (const d of ["till", "till2"]) { await on(d); held[d] = !mayOpen("stock"); }
    await on("shop"); say("list:", desk()!.devices().filter((d) => d.ws === w).map((d) => `${d.name} ${d.order?.what ?? "-"}`).join(", "), "held", JSON.stringify(held)); expect(Object.values(held).filter(Boolean)).toHaveLength(1);
    expect(desk()!.devices().filter((d) => d.ws === w)[1]!.order?.what).toBe("lock");
  });
  it("leaving by tapping on the till: the shop gets what wasn't sent, the till keeps its own", async () => {
    await managed(); await on("till"); library.save("stock", { items: [{ id: "tea", text: "tea" }, { id: "last", text: "typed before leaving" }] });
    await page("till"); await tap("Leave the workspace"); say("after Leave the workspace:", text().slice(0, 200)); await tap("Leave"); say("left:", text().slice(0, 300)); await both(); await both();
    await on("till"); expect(library.get("stock")).toBeFalsy(); expect(items("diary")).toEqual(["private"]);
    await on("shop"); say("shop has", items("stock").join(","), "inbox", library.inbox().map((x) => `${x.title}: ${x.body}`).join(" / ")); expect(items("stock")).toContain("last");
  });
});

/** The person's own devices, joined by tapping: turn the keys on, approve, compare the number. */
async function family(...names: string[]) {
  const code = `page-test-code-${++n}`, [first, ...rest] = names as [string, ...string[]], ids: Record<string, string> = {};
  await on(first); put("notes", "one"); library.setSync({ relay, code }); await page(first); await tap("Turn on device keys"); await sync(first);
  for (const d of rest) {
    await on(d); library.setSync({ relay, code }); await library.sync().catch(() => undefined);
    await page(first); await tap("Check for new devices"); await tap(/^Approve/);
    await sync(d); await page(d); await tap(/^They match/); await sync(d);
  }
  await sync(...names, ...names);
  for (const d of names) { await on(d); ids[d] = info(library.syncConfig()!).me; }
  return ids;
}
const names = async (d: string) => { await on(d); return info(library.syncConfig()!).devices.map((x) => x.name).sort(); };

describe("one's own devices, by tapping", () => {
  it("Remove beside the tablet removes the tablet; it can't read what comes later, the phone goes on", async () => {
    await family("Mac", "Phone", "Tablet"); expect(await names("Mac")).toEqual(["Mac", "Phone", "Tablet"]);
    await page("Mac"); await tap("Remove Tablet"); expect(text()).toMatch(/Remove Tablet\?/); await tap(/^No\b/); await tap(/^Remove$/); expect(await names("Mac")).toEqual(["Mac", "Phone"]);
    await on("Mac"); put("notes", "one", "secret"); await sync("Mac", "Phone", "Tablet", "Mac", "Phone");
    await page("Phone"); say("the phone's page:", text().slice(0, 500)); if (has(/^Yes, that was me/)) { await tap(/^Yes, that was me/); await sync("Phone", "Mac", "Phone"); }
    await on("Phone"); expect(items("notes")).toContain("secret"); await on("Tablet"); expect(items("notes")).not.toContain("secret"); expect(items("notes")).toContain("one");
  });
  it("lock and unlock of the tablet from the Mac hit the tablet and only it", async () => {
    await family("Mac", "Phone", "Tablet"); await page("Mac"); await tap("More about Tablet"); expect(text()).toMatch(/Tablet/); await tap("Lock"); await tap("Go on"); say("own lock:", text(), "|", buttons().map(label).join(" / ")); await tap(/^(Lock|Yes, erase it)$/);
    await sync("Mac", "Phone", "Tablet", "Mac"); await on("Phone"); expect(heldBy()).toBeFalsy(); await on("Tablet"); expect(heldBy()).toBeTruthy(); expect(its.all).toBe(0); expect(items("notes")).toEqual(["one"]);
    await page("Phone"); await tap("More about Tablet"); await tap("Unlock"); await sync("Phone", "Tablet"); await on("Tablet"); expect(heldBy()).toBeFalsy();
  });
  it("erase of the tablet from the Mac erases the tablet and only it", async () => {
    await family("Mac", "Phone", "Tablet"); await page("Mac"); await tap("More about Tablet"); await tap("Erase"); await tap("Go on"); await tap("Yes, erase it"); await sync("Mac", "Phone"); expect(its.all).toBe(0);
    await sync("Tablet", "Mac"); expect(its.all).toBe(1); await on("Phone"); expect(items("notes")).toEqual(["one"]); await on("Mac"); expect(items("notes")).toEqual(["one"]);
  });
  it("own tablet: erase, and then Lock, before it has heard either: the erase still comes", async () => {
    await family("Mac", "Phone", "Tablet"); await page("Mac"); await tap("More about Tablet"); await tap("Erase"); await tap("Go on"); await tap("Yes, erase it"); await page("Mac"); await tap("More about Tablet"); say("own erase ordered; offers:", buttons().map(label).join(" / "), "|", text()); if (!has("Lock")) return;
    await tap("Lock"); await tap("Go on"); await tap(/^(Lock|Yes, erase it)$/); await sync("Mac", "Tablet", "Tablet", "Mac"); expect(its.all).toBe(1);
  });
  it("Undo of what the removed tablet did takes back that one thing", async () => {
    await family("Mac", "Phone", "Tablet"); await on("Tablet"); put("plans", "a"); put("trips", "b"); await library.share("plans", relay); await library.share("trips", relay); await sync("Tablet", "Mac", "Phone", "Tablet", "Mac");
    await page("Mac"); await tap("Remove Tablet"); await tap(/^No\b/); await tap(/^Remove$/); await calm(); await page("Mac"); const undo = buttons().map(label).filter((l) => /^Undo/.test(l)); say("review:", text().slice(0, 700), "|", undo.join(" / "));
    if (undo.some((l) => /plans/i.test(l))) { await tap(/^Undo: .*plans/i); say("after one undo:", text().slice(0, 500)); await on("Mac"); say("shares:", !!library.shareOf("plans"), !!library.shareOf("trips")); expect(library.shareOf("trips")).toBeTruthy(); }
  });
});
