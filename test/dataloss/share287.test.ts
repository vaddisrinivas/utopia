// A share made on 2.8.7 after the update (ADR 0167, 0173): both devices ran the released 2.8.7 library and have edits they never sent. Nothing of them is lost.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { library287 } from "../support/library287";
import * as v287 from "../fixtures/v287/sync.mjs";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));

type Dev = { disk: Map<string, string>; keys: Map<string, string>; lib: any };
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage, never the next device's.
const turn = new AsyncLocalStorage<Dev>(), boot: Dev = { disk: new Map(), keys: new Map(), lib: null }, cur = () => turn.getStore() ?? boot;
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur().keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur().keys.set(n, v) : cur().keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async () => "" };
let folderOn = false;
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => (folderOn ? folder : null) }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur().disk.get(k) ?? null, setItem: (k: string, v: string) => void cur().disk.set(k, String(v)), removeItem: (k: string) => void cur().disk.delete(k), key: (i: number) => [...cur().disk.keys()][i] ?? null, get length() { return cur().disk.size; } } });

let old: Awaited<ReturnType<typeof library287>>, relay = "", server: { close(): void } | undefined, now: any;
beforeAll(async () => {
  turn.enterWith(boot);
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-287-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  old = await library287("a", "b");
  now = { ...(await import("@utopia/device/device")), ...(await import("@utopia/device/shareDoor")), rounds: await import("@utopia/device/shareRounds"), move: await import("@utopia/device/shareMove"), applock: await import("@utopia/sync/applock"), backup: await import("@utopia/device/backup") };
  for (const l of [...old.libs, now]) l.library.syncSoon = () => undefined;
}, 120_000);
afterAll(() => { server?.close(); old?.done(); });

const on = (d: Dev) => { turn.enterWith(d); d.lib.applock.relock(); return d.lib.library; };
const rows = (d: Dev) => ((on(d).data("habits")?.habits ?? []) as { id: string }[]).map((r) => r.id).sort();
const put = (d: Dev, ...ids: string[]) => void on(d).save("habits", { habits: ids.map((id) => ({ id, name: id })) });
const go = async (d: Dev) => { on(d); if (d.lib.rounds) await d.lib.rounds.everyShare(); else await d.lib.library.syncShared("habits").catch(() => undefined); };

/** Asha shares an app on 2.8.7; Ben may edit; each has edits that were never sent. */
async function start() {
  const dev = (lib: any): Dev => ({ disk: new Map(), keys: new Map(), lib }), [A, B] = old.libs.map(dev) as [Dev, Dev];
  on(A).install((await import("@utopia/runtime/package")).parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  put(A, "one", "two", "three");
  await on(A).share("habits", relay, "Asha"); const text = v287.shared.shareText(on(A).shareOf("habits"));
  await on(B).join(text, "Ben"); const m = on(B).shareOf("habits").me;
  await go(A); await on(A).admit("habits", m, "editor"); await go(B); await go(B);
  expect(rows(B)).toEqual(["one", "three", "two"]);
  put(A, "one", "two", "three", "a unsent"); put(B, "one", "three", "b unsent"); // Ben also deleted "two"
  return { A, B, m, code: on(A).shareOf("habits").code as string };
}

describe("a share made on 2.8.7", () => {
  it("rests until its owner says Move now; then the member's unsent 2.8.7 edits and deletion arrive, without a new link", async () => {
    const { A, B, code } = await start();
    A.lib = now; await go(A);
    expect(on(A).shareOf("habits").code).toBe(code); expect(on(A).inbox().map((x: { title: string }) => x.title)).toContain("Your shares are paused");
    const [card] = now.move.moveCard(); expect(card.rows[0].text).toMatch(/Ben \(editor: can change it\)/);
    now.move.moveLater(); expect(now.move.moveCard()[0].rows).toEqual([]); await go(A); expect(on(A).shareOf("habits").code).toBe(code);
    expect(await now.move.moveNow()).toBe(0); expect(now.move.moveCard()).toEqual([]); expect(on(A).shareOf("habits").code).not.toBe(code);
    B.lib = now; await go(B); await go(B); await go(A); await go(B);
    for (const d of [A, B]) expect(rows(d)).toEqual(["a unsent", "b unsent", "one", "three"]);
    expect(on(B).inbox().filter((x: { body: string }) => /the others don't have/.test(x.body))).toEqual([]);
  }, 60_000);
  /** The app as this device reads it when it starts again: from its storage alone, with nothing in memory. */
  const again = async (d: Dev) => { vi.resetModules(); const { library } = await import("@utopia/device/device"); turn.enterWith(d); return ((library.data("habits") as { habits: { id: string }[] }).habits).map((r) => r.id).sort(); };
  it("the member updates first and leaves: everything typed since stays in their own copy, what they deleted stays deleted, also after a restart", async () => {
    const { B } = await start();
    B.lib = now; await go(B); put(B, "one", "b unsent", "typed after"); await on(B).leave("habits"); // "two" was deleted on 2.8.7, "three" on this version
    expect(on(B).shareOf("habits")).toBeNull(); expect(rows(B)).toEqual(["b unsent", "one", "typed after"]); await go(B); expect(rows(B)).toEqual(["b unsent", "one", "typed after"]);
    expect(await again(B)).toEqual(["b unsent", "one", "typed after"]);
  }, 60_000);
  it("both on this version: leaving keeps the edits, and with no connection it says so, and nothing is gone", async () => {
    const { A, B } = await start(); A.lib = now; on(A); await now.move.moveNow(); B.lib = now; for (const d of [B, B, A, B]) await go(d);
    const mine = rows(B).filter((x) => x !== "three"); put(B, ...mine, "typed after"); const own = [...mine, "typed after"].sort(), real = globalThis.fetch;
    globalThis.fetch = (async () => { throw new TypeError("offline"); }) as typeof fetch;
    try { await expect(on(B).leave("habits")).rejects.toThrow(); } finally { globalThis.fetch = real; }
    expect(rows(B)).toEqual(own); expect(on(B).shareOf("habits")).not.toBeNull();
    await on(B).leave("habits"); expect(on(B).shareOf("habits")).toBeNull(); expect(rows(B)).toEqual(own); await go(A); expect(rows(A)).toEqual(own); await go(B); expect(rows(B)).toEqual(own); expect(await again(B)).toEqual(own);
  }, 60_000);
  it("the member updates first: nothing is lost while they wait, and they are told why", async () => {
    const { A, B } = await start();
    B.lib = now; await go(B); await go(B);
    expect(rows(B)).toEqual(["b unsent", "one", "three"]); on(B); expect(now.door.standing("habits").stuck).toBe("update");
    A.lib = now; on(A); await now.move.moveNow(); await go(B); await go(B); await go(A);
    for (const d of [A, B]) expect(rows(d)).toEqual(["a unsent", "b unsent", "one", "three"]);
    on(B); expect(now.door.standing("habits").stuck).toBeUndefined();
  }, 60_000);
  type Row = { id: string; name: string };
  /** Changes the list as it is on `d` (an open locked app too). */
  const change = (l: any, f: (r: Row[]) => Row[]) => { const was = l.data("habits"); l.save("habits", { ...was, habits: f(was.habits) }); };
  const named = (l: any) => (l.data("habits").habits as Row[]).map((r) => r.name).sort(), add = (...ids: string[]) => (r: Row[]) => [...r, ...ids.map((id) => ({ id, name: id }))], edit = (id: string, name: string) => (r: Row[]) => r.map((x) => (x.id === id ? { ...x, name } : x)), drop = (id: string) => (r: Row[]) => r.filter((x) => x.id !== id);
  const asked = (l: any) => (l.conflicts() as { app: string; done?: unknown }[]).filter((c) => c.app === "habits" && !c.done);
  it("moved by its owner while the member stays on 2.8.7 for days: once the member is updated both have one list, nothing asked", async () => {
    const { A, B } = await start(); A.lib = now; on(A); expect(await now.move.moveNow()).toBe(0); change(on(A), add("a day")); change(on(A), edit("one", "one by A")); await go(A);
    await go(B); change(on(B), add("b day 1")); change(on(B), edit("three", "three by B")); await go(B); await go(A);
    await go(B); change(on(B), add("b day 2", "b gone")); await go(B); change(on(B), drop("b gone")); await go(B); await go(A);
    expect(named(on(A))).toEqual(["a day", "a unsent", "one by A", "three", "two"]); expect(named(on(B))).toEqual(["b day 1", "b day 2", "b unsent", "one", "three by B"]);
    B.lib = now; for (const d of [B, B, A, B, A]) await go(d);
    for (const d of [A, B]) expect([named(on(d)), asked(on(d))]).toEqual([["a day", "a unsent", "b day 1", "b day 2", "b unsent", "one by A", "three by B"], []]); // "two" was deleted by Ben
  }, 60_000);
  for (const moved of [true, false]) it(`locked by its owner ${moved ? "after" : "before"} the move, the member still on 2.8.7: what is typed under the lock never reaches the member, and once the lock is off both have one list, nothing asked`, async () => {
    const { A, B } = await start(), open = async () => { const l = on(A); expect(await now.applock.unlock("habits", "Habits")).toBe(true); return l; };
    const theirs = () => [...B.disk].filter(([, t]) => t.includes("zebra")).map(([k]) => k);
    A.lib = now; on(A); if (moved) expect(await now.move.moveNow()).toBe(0); await go(A);
    expect(await on(A).setLock("habits", true)).toBe(true);
    const l = await open(); change(l, add("zebra new")); change(l, edit("one", "zebra one")); await go(A);
    await go(B); change(on(B), add("b day")); change(on(B), edit("three", "three by B")); await go(B); await go(A); expect(theirs()).toEqual([]);
    B.lib = now; for (const d of [B, B, A, B]) await go(d);
    expect(theirs()).toEqual([]); expect(named(on(B))).toEqual(expect.arrayContaining(["b day", "b unsent", "three by B"]));
    expect(await (await open()).setLock("habits", false)).toBe(true); on(A); if (!moved) expect(await now.move.moveNow()).toBe(0);
    for (const d of [A, B, B, A, B, A]) await go(d);
    expect(theirs().length).toBeGreaterThan(0); // that search finds it once it isn't locked
    for (const d of [A, B]) expect([named(on(d)), asked(on(d))]).toEqual([["a unsent", "b day", "b unsent", "three by B", "zebra new", "zebra one"], []]); // "two" was deleted by Ben
  }, 60_000);
  /** Another device on this version: a copy of the library with a memory of its own. */
  const another = async () => { vi.resetModules(); turn.enterWith(boot); const l: any = { ...(await import("@utopia/device/device")), rounds: await import("@utopia/device/shareRounds"), applock: await import("@utopia/sync/applock") }; l.library.syncSoon = () => undefined; return l; };
  // An edit from 2.8.7 has only the time its app was last changed at. One made before somebody's answer and sent after it must not undo that answer in silence (411).
  it.each(["nothing else", "another line, after the answer"])("typed on 2.8.7 between a question and its answer, the words that lost, then %s: once updated, the choice stands or it is asked", async (then) => {
    const { A, B } = await start(), C: Dev = { disk: new Map(), keys: new Map(), lib: await another() }; await go(B); await go(A); await go(B);
    A.lib = now; on(A); expect(await now.move.moveNow()).toBe(0); const text = (await import("@utopia/runtime/session/shared")).shareText(on(A).shareOf("habits")); await on(C).join(text, "Cem"); const c = on(C).shareOf("habits").me;
    await go(A); await on(A).admit("habits", c, "editor"); for (const d of [C, C, A, C]) await go(d);
    const line = (d: Dev) => (on(d).data("habits").habits as Row[]).find((r) => r.id === "one")!.name, wait = () => new Promise((ok) => setTimeout(ok, 20));
    change(on(A), edit("one", "hers")); await wait(); change(on(C), edit("one", "cem's")); for (const d of [A, C, A, C]) await go(d);
    const stood = line(C), lost = stood === "hers" ? "cem's" : "hers"; expect(asked(on(C))).toHaveLength(1);
    change(on(B), edit("one", lost)); await wait(); on(C).settle((asked(on(C))[0] as any).id, "keep"); await wait(); await go(C); await go(A);
    expect(asked(on(A))).toEqual([]); if (then !== "nothing else") change(on(B), edit("three", "b later"));
    B.lib = await another(); for (const d of [B, B, A, C, B, A, C]) await go(d);
    const shown = [A, B, C].map(line); expect(new Set(shown).size).toBe(1);
    if (shown[0] !== stood) for (const d of [A, C]) expect(JSON.stringify(asked(on(d)))).toContain(stood);
    if (then !== "nothing else") for (const d of [A, B, C]) expect(named(on(d))).toContain("b later");
  }, 60_000);
  it("handed over on 2.8.7, and the new owner didn't sync since: they can move it, and nobody is out", async () => {
    const { A, B, m } = await start(), a = on(A).shareOf("habits").me;
    await go(A); await go(B); await go(A); // what each had not sent is in the share
    await on(A).handOver("habits", m);
    A.lib = now; B.lib = now; await go(B); await go(B);
    const [card] = now.move.moveCard(); expect(card?.rows[0].text).toMatch(/Asha \(editor: can change it\)/);
    expect(await now.move.moveNow()).toBe(0); await go(A); await go(A); await go(B);
    expect(on(B).shareOf("habits")).toMatchObject({ role: "owner", v: 2 }); expect(on(A).shareOf("habits")).toMatchObject({ role: "editor", code: on(B).shareOf("habits").code });
    expect(Object.keys(on(B).sharedBase("habits").members).sort()).toEqual([a, m].sort());
    for (const d of [A, B]) expect(rows(d)).toEqual(["a unsent", "b unsent", "one", "three"]);
  }, 60_000);
  it("Move now cut off halfway goes on by itself, on one code", async () => {
    const { A, B } = await start();
    A.lib = now; on(A); const l = now.library, was = l.setShare, real = globalThis.fetch; let left = 4;
    globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { if (left-- <= 0) throw new TypeError("offline"); return real(...a); }) as typeof fetch;
    expect(await now.move.moveNow()).toBe(1); globalThis.fetch = real; l.setShare = was;
    expect(now.move.moveCard()[0].now).toBe("Go on moving");
    await go(A); expect(now.move.moveCard()).toEqual([]);
    B.lib = now; await go(B); await go(B); await go(A);
    for (const d of [A, B]) expect(rows(d)).toEqual(["a unsent", "b unsent", "one", "three"]);
  }, 60_000);
});
