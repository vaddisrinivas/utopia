// @vitest-environment jsdom
// Settings › Devices, removing one of one's own (ADR 0168, 0172): the screen's own buttons over a relay on this machine. The removal comes first, the look back afterwards.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-notifications", "expo-sharing", "expo-speech", "expo-web-browser", "expo-local-authentication"]) vi.doMock(m, () => ({}));
const it_ = vi.hoisted(() => ({ ok: true, has: true, deeds: null as null | (() => Promise<unknown>), old: "", node: "", hello: false, mac: null as null | { ok: boolean; asked: number } }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.doMock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => it_.has, check: async () => it_.ok }));
vi.doMock("@utopia/sync/desktop", async (orig) => { const o = await orig<typeof import("@utopia/sync/desktop")>(); return { ...o, desktop: async () => { const m = it_.mac; return m ? { has: (op: string) => op === "unlock", call: async () => (m.asked++, m.ok) } : o.desktop(); } }; }); // the unlock the app locks themselves ask for
vi.doMock("@utopia/sync/webPasskey", async (orig) => ({ ...(await orig<object>()), webPasskeySupported: async () => it_.hello }));
vi.doMock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => store.get(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => void (v ? store.set(`secret:${n}`, v) : store.delete(`secret:${n}`)) }));
vi.doMock("@utopia/sync/devicesync", async (orig) => { const o = await orig<typeof import("@utopia/sync/devicesync")>(); return { ...o, devices: (c: never) => (it_.node ? { [it_.node]: { surfaces: ["headless"] } } : o.devices(c)), oldRecovery: (c: never) => it_.old || o.oldRecovery(c) }; });
vi.doMock("@utopia/sync/nearbyHere", () => ({ startNearby: async () => undefined, adding: () => null, answerAdding: () => undefined, onAdding: () => () => undefined }));
vi.doMock("@utopia/device/deviceDeeds", async (orig) => { const o = await orig<typeof import("@utopia/device/deviceDeeds")>(); return { ...o, deedsOf: (d: string) => (it_.deeds ? it_.deeds() : o.deedsOf(d)), undoDeed: async (id: string) => (undone.push(id), "undone") }; });
vi.doMock("@utopia/native/erase", async (orig) => ({ ...(await orig<object>()), eraseAll: async () => ["still there"] })); // what it empties is test/device-erase.test.ts
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn(), isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
vi.setConfig({ testTimeout: 90_000 });
const undone: string[] = [];
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/devices");
const { library } = await import("@utopia/device/device");
const { answerMatch, approveDevice, asks, follow, info, joining, turnOn } = await import("@utopia/sync/devicesync");
const { orderOn } = await import("@utopia/device/orderRounds");
const { agree } = await import("@utopia/device/asks");
const { heldBy } = await import("@utopia/net/rules");
const { setHardware } = await import("@utopia/runtime/descriptor");
library.syncSoon = (() => undefined) as never;
const on = (d: string) => { setHardware({ name: d }); store = disks.get(d) ?? disks.set(d, new Map()).get(d)!; };
const { unwired } = await import("./support/wired");
const page = JSON.parse(readFileSync("apps/system/devices.utopia.json", "utf8")), wired = () => expect(unwired(page, s.state())).toEqual([]); // each look at the screen checks that every button knows what it is for
const cfg = () => library.syncConfig()!, s = scope(JSON.parse(readFileSync("apps/system/devices.utopia.json", "utf8")).utopia.capabilities, true), now = () => { wired(); return s.state().removal as Record<string, any>; }, only = (op: string, a: Record<string, unknown> = {}) => s.run(op === "ask" ? "devices.remove" : op === "recovery" ? "devices.recovery" : `removal.${op}`, a) as Promise<string>;
/** A tap on Remove, and "No" to "Could somebody else have had it open?": the removal is all there is. */
const run = async (op: string, a: Record<string, unknown> = {}) => { const r = await only(op, a); if (op === "ask") s.run("removal.had", { answer: "no" }); return r; };
// All these devices live in one process and take turns with one storage, which real ones never do. So a round that was started and not waited for ends before another device's
// turn: otherwise it goes on in that one's storage, and a lock meant for the phone is written into the next test's Mac. The 30-second look of a locked device stays out for the same reason.
const rounds = new Set<Promise<unknown>>(), sync1 = library.sync, every = globalThis.setInterval;
library.sync = ((ask?: boolean) => { const p = sync1.call(library, ask); rounds.add(p); void p.catch(() => undefined).finally(() => rounds.delete(p)); return p; }) as typeof library.sync;
globalThis.setInterval = ((f: () => void, ms?: number) => (ms === 30_000 ? 0 : every(f, ms))) as never;
const settled = async () => { while (rounds.size) { await Promise.allSettled([...rounds]); await new Promise((r) => setTimeout(r, 0)); } };
const turn = async (d: string) => { await settled(); on(d); }, go = async (d: string) => { await turn(d); await library.sync().catch(() => undefined); };
let relay = "", server: { close(): void }, n = 0;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-removal-")); process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  (r as import("node:http").Server).keepAliveTimeout = 0; // on a loaded Mac an idle connection closes just as the next request goes out on it, and tests make each request only once (test/setup/app.ts)
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());
afterEach(async () => { await settled(); vi.useRealTimers(); });
beforeEach(() => { disks.clear(); undone.length = 0; Object.assign(it_, { ok: true, has: true, old: "", node: "", hello: false, mac: null, deeds: async () => ({ deeds: [], sure: true }) }); s.run("removal.no"); });
/** The first one turned device keys on; `by` let the last one in. */
async function family(...names: string[]) {
  const code = `removal-test-code-${++n}`, [first, ...rest] = names as [string, ...string[]], ids: Record<string, string> = {};
  await turn(first); library.setSync({ relay, code }); await turnOn(cfg(), first, () => library.syncRelay());
  for (const [i, d] of rest.entries()) {
    const by = names[i]!; // each lets the next one in
    await turn(d); library.setSync({ relay, code }); await go(d); await turn(by); await go(by); await approveDevice(cfg(), (await asks(cfg()))[0]!.id);
    await go(d); await turn(d); await answerMatch(cfg(), "yes", async () => undefined); await go(d);
  }
  for (const d of [...names, ...names]) await go(d);
  for (const d of names) { await turn(d); ids[d] = info(cfg()).me; }
  return ids;
}
it("They match is about the number on the screen: one that came in behind it is not confirmed", async () => {
  const code = `removal-test-code-${++n}`, { secret, setSecret } = await import("@utopia/net/secrets");
  await turn("Mac"); library.setSync({ relay, code }); await turnOn(cfg(), "Mac", () => library.syncRelay());
  await turn("Phone"); library.setSync({ relay, code }); await go("Phone"); await turn("Mac"); await go("Mac"); await approveDevice(cfg(), (await asks(cfg()))[0]!.id);
  await go("Phone"); await turn("Phone");
  const seen = joining(cfg()).compare[0]!.number, st = JSON.parse(secret("devices"));
  setSecret("devices", JSON.stringify({ ...st, pend: { ...st.pend, key: "ab".repeat(32) } })); // what somebody else with the sync code put in its place
  await expect(answerMatch(cfg(), "yes", async () => undefined)).rejects.toThrow(/number changed/);
  expect(info(cfg()).status).toBe("waiting");
  expect(joining(cfg()).compare[0]!.number).not.toBe(seen); // the screen shows the new one, to be compared
});
const list = (d: string) => { on(d); return info(cfg()).devices.map((x) => x.name).sort(); };

it("no check, no removal; with it the device is off the list at once, also while the look back hangs or fails", async () => {
  const f = await family("Mac", "Phone", "Tablet"); await turn("Mac");
  it_.ok = false; await run("ask", { id: f.Tablet }); expect(await run("go")).toMatch(/^✗/); expect(list("Mac")).toEqual(["Mac", "Phone", "Tablet"]);
  it_.ok = true; it_.deeds = () => new Promise(() => undefined); // never answers
  await turn("Mac"); expect(await run("go")).toMatch(/Removed Tablet/); expect(list("Mac")).toEqual(["Mac", "Phone"]);
  expect(now()).toMatchObject({ isAsk: false, review: [{ note: "Looking..." }] });
});
it("whom it let in is ticked beside it and goes too, unless unticked; with erase each gets its order", async () => {
  const f = await family("Mac", "Phone", "Tablet"); await turn("Mac");
  await run("ask", { id: f.Phone }); expect(now().ask[0]).toMatchObject({ q: "Remove Phone?", along: [{ name: "Tablet", on: true }] });
  s.run("removal.tick", { id: f.Tablet }); expect(now().ask[0].along[0].on).toBe(false); s.run("removal.tick", { id: f.Tablet });
  await run("go", { erase: true }); expect(list("Mac")).toEqual(["Mac"]);
  expect([orderOn(f.Phone!), orderOn(f.Tablet!)]).toMatchObject([{ what: "erase", did: "" }, { what: "erase", did: "" }]);
});
it("the look back is found again after a restart, undoes one or all, and goes when done", async () => {
  const f = await family("Mac", "Phone"); await turn("Mac");
  const deed = (id: string) => ({ id, what: "share", name: id, seen: Date.now(), undone: undone.includes(id), undo: "yes" });
  it_.deeds = async () => ({ deeds: [deed("a"), deed("b")], sure: false });
  await run("ask", { id: f.Phone }); await run("go");
  await vi.waitFor(() => expect(now().review[0].deeds).toHaveLength(2), 5000); expect(now().review[0]).toMatchObject({ unsure: [{}], all: [{}] });
  s.reset(); expect(now().review).toHaveLength(1); // left and opened again
  await run("undo", { id: "a" }); expect(undone).toEqual(["a"]); await run("undoAll"); expect(undone).toEqual(["a", "b"]); expect(now().review[0].all).toEqual([]);
  s.run("removal.done"); expect(now().review).toEqual([]);
});
it("removed while the look at an earlier one still runs: what is shown is the later one's", async () => {
  const f = await family("Mac", "Phone", "Tablet"); await turn("Mac"); let first!: (x: unknown) => void, asked = 0;
  it_.deeds = async () => (asked++ ? { deeds: [{ id: "later", what: "share", name: "Later", seen: Date.now(), undone: false, undo: "yes" }], sure: true } : new Promise((ok) => (first = ok)));
  await run("ask", { id: f.Tablet }); await run("go"); await vi.waitFor(() => expect(asked).toBe(1), 5000); await turn("Mac"); await run("ask", { id: f.Phone }); await run("go"); await settled();
  first({ deeds: [], sure: true }); await vi.waitFor(() => expect(now().review[0].deeds).toMatchObject([{ id: "later" }]), 5000);
});
it("a device taken off its own person's list says on its Home that its sync has stopped, and in Settings why; so does one that is asked about a removal", async () => {
  await import("../src/shell/sys/library"); await import("../src/shell/sys/sync"); const home = () => scope(["syncStatus", "sync"], true).state() as { syncStatus: Record<string, unknown>; sync: Record<string, unknown> };
  const f = await family("Mac", "Phone", "Tablet"), says = (why: RegExp) => expect(home()).toMatchObject({ syncStatus: { label: expect.stringMatching(/^Sync has stopped/), warn: [{}] }, sync: { headline: "Sync has stopped", about: expect.stringMatching(why) } });
  await turn("Mac"); await run("ask", { id: f.Tablet }); await run("go");
  await go("Phone"); await turn("Phone"); says(/one of your devices removed another/);
  await run("yes", { id: now().questions[0].id }); await go("Phone"); await turn("Phone"); expect(home().syncStatus.label).not.toMatch(/stopped/);
  await go("Tablet"); await turn("Tablet"); expect(info(cfg()).status).toBe("revoked"); says(/^This device was removed from your devices/);
});
it("a removal made elsewhere names who made it; no keeps everything, yes follows; both take this device's own check", async () => {
  const f = await family("Mac", "Phone", "Tablet"); await turn("Mac"); await run("ask", { id: f.Phone }); s.run("removal.tick", { id: f.Tablet }); await run("go");
  await go("Tablet"); await turn("Tablet"); expect(now().questions[0].line).toMatch(/^Mac removed Phone on .* Was that you\?$/);
  const id = now().questions[0].id; it_.ok = false; expect(await run("yes", { id })).toMatch(/^✗/); expect(joining(cfg()).held).toHaveLength(1); it_.ok = true;
  await run("refuse", { id }); expect(now().questions[0]).toMatchObject({ answer: [], refused: [{}] }); expect(list("Tablet")).toContain("Phone");
  await run("yes", { id }); expect(list("Tablet")).toEqual(["Mac", "Tablet"]);
});
it("without an unlock it takes the recovery key, and only the right one", async () => {
  const f = await family("Mac", "Phone"); await turn("Mac"); const key = await run("recovery"); expect(now().confirm).toHaveLength(1);
  expect(await run("confirm", { text: "nonsense" })).toMatch(/^✗/); expect(await run("confirm", { text: key })).toMatch(/counts now/); expect(now().confirm).toEqual([]);
  it_.has = false; await run("ask", { id: f.Phone }); expect(await run("go")).toMatch(/Type your recovery key/); expect(now().ask[0].key).toHaveLength(1);
  expect(await run("go", { key: "wrong" })).toMatch(/isn't your current recovery key/); expect(list("Mac")).toContain("Phone");
  await turn("Mac"); expect(await run("go", { key })).toMatch(/Removed Phone/); expect(list("Mac")).toEqual(["Mac"]);
});
it("a browser with neither an unlock nor a recovery key says how to go on, and the key is made and used right there", async () => {
  const f = await family("Mac", "Phone"); await turn("Mac"); it_.has = false; await run("ask", { id: f.Phone }); expect(now().ways).toEqual([]);
  expect(await run("go")).toMatch(/no recovery key yet. Make one in Settings › Devices/); expect(now()).toMatchObject({ isAsk: true, ways: [{ id: "key", text: "Make a recovery key" }] }); expect(list("Mac")).toContain("Phone");
  await turn("Mac"); expect(await run("way", { id: "key" })).toBe(""); const key = now().made[0].text; expect(now()).toMatchObject({ isAsk: true, ways: [], confirm: [{}] });
  expect(await run("go", { key })).toMatch(/^✗/); expect(list("Mac"), "a key that wasn't typed back removes nothing").toContain("Phone");
  await turn("Mac"); expect(await run("confirm", { text: key })).toMatch(/counts now/); expect(now().ask[0].key).toHaveLength(1);
  expect(await run("go")).toMatch(/Type your recovery key/); expect(await run("go", { key: "wrong" })).toMatch(/^✗/); expect(list("Mac")).toContain("Phone");
  await turn("Mac"); expect(await run("go", { key })).toMatch(/Removed Phone/); expect(list("Mac")).toEqual(["Mac"]);
});
it("where the browser could check but its switch is off, it says so and leads there; it never turns the switch on", async () => {
  const f = await family("Mac", "Phone"), { router } = await import("expo-router"); await turn("Mac"); Object.assign(it_, { has: false, hello: true }); await run("ask", { id: f.Phone });
  expect(await run("go")).toMatch(/Settings › One app only › More/); expect(now().ways.map((x: { id: string }) => x.id)).toEqual(["key", "unlock"]);
  await run("way", { id: "key" }); await run("confirm", { text: now().made[0].text }); await run("go"); expect(now().ways.map((x: { id: string }) => x.id), "a key they can't find: the switch is still a way").toEqual(["unlock"]);
  await run("way", { id: "unlock" }); expect(router.push).toHaveBeenLastCalledWith("/settings/lock"); expect(now().isAsk).toBe(false); expect(store.get("utopia:passkey:on")).toBeUndefined(); expect(list("Mac")).toContain("Phone");
});
it("an earlier version's recovery key ends with the removal: said before, and the new one comes in the same step unless switched off", async () => {
  const f = await family("Mac", "Phone", "Tablet"); await turn("Mac"); await run("ask", { id: f.Tablet }); expect(now().ask[0].oldKey).toEqual([]); // nothing to say
  it_.old = "Your earlier key ends"; expect(now().ask[0].oldKey).toEqual([{ text: "Your earlier key ends", on: true }]);
  s.run("removal.tick", { id: "newKey" }); expect(now().ask[0].oldKey[0].on).toBe(false); await run("go"); expect(now().made).toEqual([]);
  await turn("Mac"); await run("ask", { id: f.Phone }); await run("go"); const made = now().made[0].text; expect(made).not.toBe("");
  expect(await run("confirm", { text: made })).toMatch(/counts now/); expect(now()).toMatchObject({ made: [], confirm: [] });
});
it("a home runner has nobody to ask: it is shown as waiting, and a device that had no part in the removal answers for it after its own check", async () => {
  const f = await family("Mac", "Tablet", "Runner", "Phone"); vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 20 * 864e5 });
  const asRunner = async () => { await turn("Runner"); await follow(cfg(), "Runner", true); }; // a runner's round: another own device may answer for it
  await asRunner(); await turn("Mac"); await run("ask", { id: f.Phone }); await run("go");
  await expect(asRunner()).rejects.toThrow(/stopped/); expect(joining(cfg()).held).toHaveLength(1);
  await go("Tablet"); await turn("Tablet"); it_.node = f.Runner!; expect(now().waiting).toEqual([]); // first its own question
  await run("yes", { id: now().questions[0].id }); expect(now().waiting[0].node[0].text).toMatch(/^Runner is waiting for your answer/);
  it_.ok = false; expect(await run("instead", { id: f.Runner })).toMatch(/^✗/); it_.ok = true;
  await turn("Tablet"); expect(await run("instead", { id: f.Runner })).toMatch(/Answered/);
  await asRunner(); expect(joining(cfg()).held).toEqual([]); expect(list("Runner")).toEqual(["Mac", "Runner", "Tablet"]);
});
it("a device whose removal was right can ask to join again, and waits there for approval", async () => {
  const f = await family("Mac", "Phone"); await turn("Mac"); await run("ask", { id: f.Phone }); await run("go");
  await go("Phone"); await turn("Phone"); expect(now().questions[0].line).toMatch(/^Mac removed this device/); await run("yes", { id: now().questions[0].id });
  expect(now().again).toHaveLength(1); await run("again"); expect(now().again).toEqual([]);
  await go("Mac"); await turn("Mac"); expect(await asks(cfg())).toMatchObject([{ name: "Phone" }]); expect(list("Mac")).toEqual(["Mac"]);
});
it("a removal made without a connection says so, stops this device, and goes out with Send", async () => {
  const f = await family("Mac", "Phone", "Tablet"); await turn("Mac"); const c = cfg(), real = globalThis.fetch;
  await run("ask", { id: f.Tablet }); globalThis.fetch = (async () => { throw new TypeError("offline"); }) as never;
  const said = await run("go"); globalThis.fetch = real;
  expect(said).toMatch(/Your sync hasn't got it yet/); expect(cfg()).toEqual(c); expect(now().late).toHaveLength(1);
  await turn("Mac"); expect(await run("send")).not.toMatch(/^✗/); await go("Mac"); await turn("Mac"); expect(now().late).toEqual([]); expect(list("Mac")).toEqual(["Mac", "Phone"]);
});

// "Could somebody else have had it open?" (startover.ts)
await import("../src/shell/sys/storage");
const s2 = scope(JSON.parse(readFileSync("apps/system/storage.utopia.json", "utf8")).utopia.capabilities, true);
const over = () => (s.state().over as { on: Record<string, any>[] }).on, step = (id: string) => s.run("over.do", { id }) as Promise<string>;
it("nothing is removed before the question is answered; closing it removes nothing; only No offers the plain removal", async () => {
  const f = await family("Mac", "Phone"); await turn("Mac"); await only("ask", { id: f.Phone });
  expect(now().ask[0]).toMatchObject({ who: [{}], plain: [], over: [], along: [] }); expect(await only("go")).toMatch(/^✗ Say first/);
  for (const answer of ["yes", "unsure"]) { s.run("removal.had", { answer }); expect(now().ask[0]).toMatchObject({ who: [], plain: [], over: [{ kept: "No other device comes along." }] }); expect(await only("go")).toMatch(/^✗ Say first/); }
  s.run("removal.no"); expect(await s.run("over.begin")).toBe(""); expect(list("Mac")).toEqual(["Mac", "Phone"]); expect(over()).toEqual([]);
  await only("ask", { id: f.Phone }); expect(now().ask[0].who).toHaveLength(1); s.run("removal.had", { answer: "no" }); expect(now().ask[0]).toMatchObject({ who: [], plain: [{}], over: [] });
});
it("Yes starts over: the device is out, this one has a new code, and Devices names what is left until it is finished", async () => {
  const f = await family("Mac", "Phone", "Tablet"), old = (on("Mac"), cfg().code);
  await only("ask", { id: f.Phone }); s.run("removal.had", { answer: "yes" }); s.run("removal.tick", { id: f.Tablet }); expect(now().ask[0].over[0].kept).toBe("These come along: Tablet.");
  it_.ok = false; expect(await s.run("over.begin")).toMatch(/^✗/); expect(cfg().code).toBe(old); expect(over()).toEqual([]); it_.ok = true;
  expect(await s.run("over.begin")).toMatch(/Removed Phone.*new sync code/); await turn("Mac");
  const to = { ...cfg() }; expect(to.code).not.toBe(old); expect(list("Mac")).toEqual(["Mac"]);
  expect(over()[0]).toMatchObject({ missing: [{ id: f.Tablet, text: "Tablet is still missing." }], link: [{}], next: [], paper: [] });
  s.reset(); expect(over()).toHaveLength(1); // left and opened again
  expect(await only("ask", { id: f.Mac })).toMatch(/^✗/); expect(now().isAsk).toBe(false); // not this device itself
  await turn("Tablet"); expect(await agree({ sync: to })).toBe("/settings/devices"); await vi.waitFor(() => expect(info(cfg()).status).toBe("waiting"), 5000); expect(cfg().code).toBe(to.code); expect(over()).toHaveLength(1);
  await turn("Mac"); const [row] = (await s.run("devices.asks")) as { id: string; plain: unknown[]; can: { id: string; ask: string; text: string }[] }[];
  expect(row).toMatchObject({ plain: [], can: [{ id: f.Tablet, text: "This is Tablet" }] });
  it_.ok = false; expect(await s.run("over.letIn", row!.can[0])).toMatch(/^✗/); it_.ok = true; await turn("Mac"); expect(await s.run("over.letIn", row!.can[0])).not.toMatch(/^✗/);
  await go("Tablet"); await turn("Tablet"); expect(await s.run("devices.answer", { answer: "yes" })).not.toMatch(/^✗/); await turn("Tablet"); expect(over()[0]!.next).not.toMatchObject([{ id: "sync" }]); await go("Tablet");
  { await turn("Mac"); const card = () => (s.state().devices as { approved: unknown[] }).approved; expect([over()[0]!.missing.length, card().length]).toEqual([1, 1]); // not heard from yet
    await s.run("devices.asks"); expect([over()[0]!.missing.length, card().length], "Check for new devices sees that the tablet is in; the number to compare stays, since a stranger's device can report right after the approval too").toEqual([0, 1]); }
  await go("Mac"); await go("Tablet"); await go("Mac");
  await turn("Mac"); expect(list("Mac")).toEqual(["Mac", "Tablet"]); expect(over()[0]).toMatchObject({ missing: [], paper: [{}] });
  { const at = list("Mac")[1]!, id = info(cfg()).devices.find((d) => d.name === at)!.id; await only("ask", { id }); s.run("removal.had", { answer: "yes" }); expect(await s.run("over.begin")).toMatch(/already starting over/); expect(list("Mac")).toEqual(["Mac", "Tablet"]); s.run("removal.no"); }
  expect(await step("finish")).toMatch(/^✗/);
  const { asideList, bringBack } = await import("@utopia/device/aside"); expect(asideList().map((x) => x.key)).toContain("beforeOver"); expect(bringBack("beforeOver")?.at).toBeGreaterThan(0); // "See the copy from before"
  const key = await only("recovery"); expect(await only("confirm", { text: key })).toMatch(/counts now/); await turn("Mac"); if (over()[0]!.next[0]?.id === "sync") await step("sync");
  expect(over()[0]!.next).toMatchObject([{ id: "finish" }]); expect(await step("finish")).toBe(""); expect(over()).toEqual([]);
});
it("without a connection it stops before the new code, says so, and goes on or is given up", async () => {
  const f = await family("Mac", "Phone"); await turn("Mac"); const old = cfg().code, real = globalThis.fetch;
  await only("ask", { id: f.Phone }); s.run("removal.had", { answer: "unsure" });
  globalThis.fetch = async () => { throw new TypeError("offline"); };
  try { expect(await s.run("over.begin", { erase: true })).toMatch(/can't be reached/); await turn("Mac"); expect(await step("go")).toMatch(/can't be reached/); } finally { globalThis.fetch = real; }
  await turn("Mac"); expect(cfg().code).toBe(old); expect(over()[0]).toMatchObject({ next: [{ id: "go" }] }); expect(over()[0]!.more.map((m: { id: string }) => m.id)).toEqual(["anyway", "old", "stop"]);
  expect(await step("go")).toMatch(/new sync code/); await turn("Mac"); expect(cfg().code).not.toBe(old); expect(await step("stop")).toMatch(/only goes forward/);
  const g = await family("Mac2", "Phone2"); await turn("Mac2"); await only("ask", { id: g.Phone2 }); s.run("removal.had", { answer: "yes" }); globalThis.fetch = async () => { throw new TypeError("offline"); };
  try { await s.run("over.begin"); } finally { globalThis.fetch = real; }
  await turn("Mac2"); expect(await step("stop")).toBe(""); expect(over()).toEqual([]); expect(list("Mac2")).toEqual(["Mac2"]); // the removal stays
});
it("a code made with New is a start over too, with every other device to come along; a typed one from elsewhere is not", async () => {
  await family("Mac", "Tablet"); await turn("Mac"); const old = cfg().code, made = (await s2.run("storage.newCode")) as string;
  expect(await s2.run("storage.relaySync", { relay, code: made })).toMatch(/new sync code.*what is left to do/); await turn("Mac");
  expect(cfg().code).not.toBe(old); expect(over()[0]).toMatchObject({ missing: [{ text: "Tablet is still missing." }] }); expect(list("Mac")).toEqual(["Mac"]);
  await turn("Mac"); await s.run("over.without", { id: over()[0]!.missing[0].id }); expect(over()[0]).toMatchObject({ missing: [], paper: [{}] });
});
it("from the button to the mark on the other device: lock, unlock and erase go through the ordinary sync alone", async () => {
  const f = await family("Mac", "Phone"), press = (op: string, a: Record<string, unknown> = {}) => s.run(`managed.${op}`, a) as Promise<string>;
  await turn("Mac"); expect((s.state().devices as { list: { id: string; more: unknown[] }[] }).list.find((d) => d.id === f.Phone)!.more).toHaveLength(1); // the More button is there
  await press("open", { id: f.Phone, ws: "" }); await press("ask", { what: "lock" }); it_.ok = false; expect(await press("go")).toMatch(/^✗/); await go("Phone"); await turn("Phone"); expect(heldBy()).toBeNull();
  it_.ok = true; await turn("Mac"); expect(await press("go")).not.toMatch(/^✗/); await turn("Phone"); expect(heldBy()).toBeNull(); await go("Phone"); await turn("Phone"); expect(heldBy()).toMatchObject({ by: "Mac" });
  await turn("Mac"); expect(await press("unlock")).not.toMatch(/^✗/); await go("Phone"); await turn("Phone"); expect(heldBy()).toBeNull();
  await turn("Mac"); await press("ask", { what: "erase" }); await press("sure"); expect(await press("go")).not.toMatch(/^✗/); await turn("Phone"); void library.sync().catch(() => undefined); await vi.waitFor(() => expect(heldBy()).toMatchObject({ by: "Mac", erase: true }), 5000);
});

it("locked by the only other device, and that one is lost: the recovery key on a new device opens it; without a key the question before the lock says it stays shut", async () => {
  const f = await family("Mac", "Phone"), press = (op: string, a: Record<string, unknown> = {}) => s.run(`managed.${op}`, a) as Promise<string>, warned = () => (s.state().managed as { open: { ask: { key: unknown[] }[] }[] }).open[0]!.ask[0]!.key.length;
  await turn("Mac"); await press("open", { id: f.Phone, ws: "" }); await press("ask", { what: "lock" }); expect(warned()).toBe(1); await press("no");
  const key = await only("recovery"); expect(await only("confirm", { text: key })).toMatch(/counts now/); await press("ask", { what: "lock" }); expect(warned()).toBe(0);
  expect(await press("go")).not.toMatch(/^✗/); await go("Phone"); await turn("Phone"); expect(heldBy()).toMatchObject({ by: "Mac" });
  disks.delete("Mac"); await turn("New"); const { recoverWith } = await import("@utopia/sync/devicesync"); library.setSync({ relay, code: await recoverWith(relay, key, "New") as never }); 
  await go("New"); await turn("New"); expect(list("New")).toContain("Phone"); await press("open", { id: f.Phone, ws: "" }); expect(await press("unlock")).not.toMatch(/^✗/);
  await go("Phone"); await turn("Phone"); expect(heldBy()).toBeNull();
});

it.each(["had its own code", "synced before, sync is off now"])("the recovery key on a browser with a locked app (%s): its own check first, refused it changes nothing; then the lock opens there and on the others", async (was) => {
  await family("Mac"); await turn("Mac"); const theirs = cfg().code, key = await only("recovery"); expect(await only("confirm", { text: key })).toMatch(/counts now/);
  const { isLocked, relock, unlock } = await import("@utopia/sync/applock"), { parsePackage } = await import("@utopia/runtime/package"), mine = { habits: [{ id: "a", name: "Morning run" }] }, own = `my own code river ${n}`;
  await turn("New"); it_.mac = { ok: true, asked: 0 }; library.setSync({ relay: was.startsWith("synced") ? relay : "", code: own }); library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")))); library.grant("habits"); library.save("habits", mine);
  if (was.startsWith("synced")) await go("New");
  await library.setLock("habits", true); relock(); if (was.startsWith("synced")) { await go("New"); library.setSync(null); }
  const kept = () => [library.vaultCode(), store.get("utopia:data:habits"), store.get("utopia:locks")], before = kept();
  Object.assign(it_.mac, { ok: false, asked: 0 }); await s.run("devices.recover", { relay, key }); expect(it_.mac.asked).toBe(1); expect(kept()).toEqual(before);
  it_.mac.ok = true; expect(await s.run("devices.recover", { relay, key })).not.toMatch(/^✗/); expect(library.vaultCode()).toBe(theirs);
  expect(isLocked("habits")).toBe(true); expect(await unlock("habits", "Habits")).toBe(true); expect(library.data("habits")).toMatchObject(mine);
  relock(); await go("New"); await go("Mac"); await turn("Mac"); relock(); expect(isLocked("habits")).toBe(true); expect(await unlock("habits", "Habits")).toBe(true); expect(library.data("habits")).toMatchObject(mine);
});

it.each(["", "nobody"])("an empty or unknown device (%j) is refused everywhere, in words, and changes nothing: no new key, no order, never \"Removed\"", async (id) => {
  const f = await family("Mac", "Phone"); await turn("Mac"); const { keep, removeDevice } = await import("@utopia/sync/devicesync"), { giveOrder } = await import("@utopia/device/orderRounds"), GONE = /isn't on the list any more/;
  const { startOver, letOver } = await import("@utopia/device/startOver"), was = JSON.stringify(keep.get()), orders = store.get("utopia:orders");
  expect(await only("ask", { id })).toMatch(/^✗/); expect(now().isAsk).toBe(false);
  await expect(removeDevice(cfg(), id)).rejects.toThrow(GONE); await expect(removeDevice(cfg(), [f.Phone!, id])).rejects.toThrow(GONE); await expect(removeDevice(cfg(), [])).rejects.toThrow(GONE);
  for (const what of ["lock", "unlock", "erase"] as const) await expect(giveOrder(id, what)).rejects.toThrow(GONE);
  expect(await s.run("managed.open", { id, ws: "" })).toMatch(/^✗/); expect(await s.run("managed.unlock")).toMatch(/^✗/); expect(await s.run("managed.go")).toMatch(/^✗/);
  for (const op of ["yes", "refuse", "instead", "undo"]) expect(await run(op, { id })).toMatch(/^✗/); expect(undone).toEqual([]);
  expect(await s.run("devices.approve", { id })).toMatch(/^✗/); expect(list("Mac")).toEqual(["Mac", "Phone"]); expect(JSON.stringify(keep.get())).toBe(was); expect(store.get("utopia:orders")).toBe(orders);
  startOver([f.Phone!]); await expect(letOver(id, "x")).rejects.toThrow(GONE);
});

// The buttons themselves, tapped on the screen as a person does: what a button is wired to counts, not only what the call behind it does.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const { createElement } = await import("react");
const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { parsePackage } = await import("@utopia/runtime/package");
const { router } = await import("expo-router");
/** Settings › Devices as it is drawn now. `tap` taps the one button with this name; it throws when there is none. */
function screen() {
  wired();
  const busy = new Set<Promise<unknown>>(); // what a tap started: a loaded machine can take any time over it
  const app = parsePackage(page, true), rt: InstanceType<typeof AppRuntime> = new AppRuntime(app, undefined, { sys: () => s.state() as never, native: async (k: string, a?: object) => { const p = Promise.resolve(s.run(k.slice(4), (a ?? {}) as never)); busy.add(p); try { return (await p) as never; } finally { busy.delete(p); queueMicrotask(() => rt.relink()); } } }), seen = render(createElement(AppView, { runtime: rt }));
  return { again: () => act(async () => rt.relink()), has: (name: string) => !!seen.queryByRole("button", { name }), tap: (name: string) => act(async () => { seen.getByRole("button", { name }).click(); do await new Promise((r) => setTimeout(r, 50)); while (busy.size && (await Promise.allSettled([...busy]))); }), type: (name: string, text: string) => act(async () => { fireEvent.change(seen.getAllByRole("textbox", { name }).at(-1)!, { target: { value: text } }); }) };
}
afterEach(cleanup);
it("tapped: Remove and More know which device they stand beside", async () => {
  await family("Mac", "Phone"); await turn("Mac"); await screen().tap("Remove Phone"); expect(now().ask[0].q).toBe("Remove Phone?"); s.run("removal.no"); cleanup();
  await screen().tap("More about Phone"); expect((s.state().managed as { open: object[] }).open[0]).toMatchObject({ name: "Phone" }); s.run("managed.close");
});
it("the removal question opens without the line of what was done before it, also while that is still being sent", async () => {
  await family("Mac"); const code = cfg().code, real = globalThis.fetch; await turn("Phone"); library.setSync({ relay, code }); await go("Phone"); await turn("Mac"); await go("Mac");
  const p = screen(); await p.tap("Check for new devices"); let open = () => undefined as void; const gate = new Promise<void>((ok) => { open = ok; });
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { if (info(cfg()).devices.length > 1) await gate; return real(...a); }) as never;
  const click = (name: string) => act(async () => { within(document.body).getByRole("button", { name }).click(); await new Promise((r) => setTimeout(r, 300)); });
  await click("Approve"); await p.again(); await click("Remove Phone"); expect(document.body.textContent).toContain("Remove Phone?");
  open(); globalThis.fetch = real; await act(async () => { await new Promise((r) => setTimeout(r, 1000)); });
  const last = (document.querySelector("[aria-modal=true]") ?? within(document.body).getByText("Remove Phone?").parentElement!.parentElement!).textContent!; expect(last).toContain("Could somebody else have had it open?"); expect(last).not.toMatch(/Approved|Working on it/);
  s.run("removal.no"); await p.again(); expect(document.body.textContent).toContain("Approved. That device now shows a number"); // it stands on the page it belongs to
});
it("tapped: a new device answers that a removal is right", async () => {
  const f = await family("Mac", "Phone", "Tablet"); await turn("Mac"); await run("ask", { id: f.Phone }); await run("go");
  await go("Phone"); await turn("Phone"); expect(now().questions).toHaveLength(1); await screen().tap("Yes, that was me"); await vi.waitFor(() => expect(now().questions).toEqual([]), 5000);
});
it("tapped: Send the removal", async () => {
  const f = await family("Mac", "Phone", "Tablet"), real = globalThis.fetch; await turn("Mac"); await run("ask", { id: f.Tablet });
  globalThis.fetch = (async () => { throw new TypeError("offline"); }) as never; await run("go"); globalThis.fetch = real;
  await turn("Mac"); await screen().tap("Send the removal"); await vi.waitFor(() => expect(now().late).toEqual([]), 5000);
  await go("Phone"); await turn("Phone"); expect(joining(cfg()).held).toHaveLength(1); // it has arrived: the other device asks about it
});
it("tapped: These are all mine, after this device's own check, and it is asked once", async () => {
  await family("Mac", "Phone"); await turn("Mac"); const { keep } = await import("@utopia/sync/devicesync"); keep.set({ ...keep.get()!, all: true } as never);
  it_.ok = false; const p = screen(); await p.tap("These are all mine"); expect(now().all).toHaveLength(1);
  it_.ok = true; await p.tap("These are all mine"); await vi.waitFor(() => expect(now().all).toEqual([]), 5000); cleanup(); expect(screen().has("These are all mine")).toBe(false); expect(list("Mac")).toEqual(["Mac", "Phone"]);
});
it("tapped: Join again", async () => {
  const f = await family("Mac", "Phone"); await turn("Mac"); await run("ask", { id: f.Phone }); await run("go");
  await go("Phone"); await turn("Phone"); await run("yes", { id: now().questions[0].id });
  await screen().tap("Join again"); await vi.waitFor(() => expect(now().again).toEqual([]), 5000); await vi.waitFor(() => expect(info(cfg()).status).toBe("waiting"), 5000);
  await turn("Mac"); await vi.waitFor(async () => expect(await asks(cfg())).toMatchObject([{ name: "Phone" }]), 5000);
});
it("tapped: See the copy from before leads to the page where it can be brought back", async () => {
  const f = await family("Mac", "Phone"); await turn("Mac"); await only("ask", { id: f.Phone }); s.run("removal.had", { answer: "yes" }); expect(await s.run("over.begin")).toMatch(/new sync code/);
  await turn("Mac"); vi.mocked(router.push).mockClear(); await screen().tap("See the copy from before"); await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/settings/backup"), 5000);
  const { asideList } = await import("@utopia/device/aside"); expect(asideList().find((x) => x.key === "beforeOver")).toBeTruthy();
});
// No unlock here, so each of these takes the recovery key: the step that asks for it must also show where to type it.
it.each(["These are all mine", "Send the removal", "Yes, that was me", "Approve"])("tapped without an unlock: %s asks for the recovery key and takes it", async (button) => {
  const f = await family("Mac", "Phone", "Tablet"); await turn("Mac"); const key = await only("recovery"); await only("confirm", { text: key }); await go("Tablet");
  await turn("Mac"); const { keep } = await import("@utopia/sync/devicesync");
  if (button === "These are all mine") keep.set({ ...keep.get()!, all: true } as never);
  if (button === "Send the removal") { const real = globalThis.fetch; await run("ask", { id: f.Tablet }); globalThis.fetch = (async () => { throw new TypeError("offline"); }) as never; await run("go"); globalThis.fetch = real; await turn("Mac"); }
  if (button === "Yes, that was me") { await run("ask", { id: f.Phone }); await run("go"); await go("Tablet"); await turn("Tablet"); }
  if (button === "Approve") { const { code, relay: at } = cfg(); await turn("New"); library.setSync({ relay: at, code }); await go("New"); await go("Mac"); }
  const done = () => vi.waitFor(async () => { if (button === "Approve") expect(await asks(cfg())).toEqual([]); else expect(now()[{ "These are all mine": "all", "Send the removal": "late", "Yes, that was me": "questions" }[button]!]).toEqual([]); }, 5000);
  it_.has = false; const p = screen(); if (button === "Approve") await p.tap("Check for new devices");
  await p.tap(button); await p.type("Recovery key", key); await p.tap(button); await done();
});
it("tapped without an unlock: Sync now with a new code in Storage asks for the recovery key and takes it", async () => {
  await family("Mac", "Tablet"); await turn("Mac"); const key = await only("recovery"); await only("confirm", { text: key }); await turn("Mac"); const old = cfg().code;
  it_.has = false;
  const app = parsePackage(JSON.parse(readFileSync("apps/system/storage.utopia.json", "utf8")), true), rt: InstanceType<typeof AppRuntime> = new AppRuntime(app, undefined, { sys: () => s2.state({ only: "relay" }) as never, native: async (k: string, a?: object) => { try { return (await s2.run(k.slice(4), (a ?? {}) as never)) as never; } finally { queueMicrotask(() => rt.relink()); } } });
  const seen = render(createElement(AppView, { runtime: rt })), tap = (name: string) => act(async () => { seen.getByRole("button", { name }).click(); await new Promise((r) => setTimeout(r, 200)); }), type = (name: string, value: string) => act(async () => { fireEvent.change(seen.getByLabelText(name), { target: { value } }); });
  await tap("More"); await type("Relay URL", relay); await tap("New"); await tap("Sync now"); expect(seen.baseElement.textContent).toContain("Type your recovery key"); expect(cfg().code).toBe(old);
  await type("Recovery key", key); await tap("Sync now"); await vi.waitFor(() => expect(cfg().code).not.toBe(old), 5000);
});
it("a device whose keys are off finds out when its Devices page opens that another one turned them on, not up to ten minutes later", async () => {
  const code = `removal-test-code-${++n}`;
  await turn("Mac"); library.setSync({ relay, code }); await library.sync();
  await turn("Phone"); library.setSync({ relay, code }); await library.sync(); // asked: they were off
  await turn("Mac"); await turnOn(cfg(), "Mac", () => library.syncRelay());
  await turn("Phone");
  const page = () => s.state().devices as { off: unknown[]; waiting: unknown[] };
  expect(page().off).toHaveLength(1);
  await s.warm();
  expect(page()).toMatchObject({ off: [], waiting: [{}] });
});
it("while it starts over by itself the page says that it is working and offers nothing to tap", async () => {
  const ids = await family("Mac", "Phone");
  await turn("Mac"); await run("ask", { id: ids.Phone }).catch(() => undefined);
  await s.run("devices.remove", { id: ids.Phone }); s.run("removal.had", { answer: "yes" });
  const seen: { text: string; next: unknown[]; more: unknown[] }[] = [], look = () => { const o = (s.state().over as { on: typeof seen }).on[0]; if (o) seen.push(o); };
  const { listen } = await import("@utopia/util/changes"), off = listen(look), end = library.onChange(look);
  const said = String(await s.run("over.begin", {}));
  off(); end();
  expect(said).not.toMatch(/^✗/);
  expect(seen.length).toBeGreaterThan(0);
  for (const o of seen) expect(o).toMatchObject({ text: expect.stringMatching(/^Working on it/), next: [], more: [] });
  look();
  expect(seen.at(-1)!.text).not.toMatch(/^Working/);
});
