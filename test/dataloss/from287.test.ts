// Updating from 2.8.7 with everything on the device (ADR 0173): two devices run the released 2.8.7 library, each has edits it hasn't sent, and they are updated one after the other,
// with days between in which the second goes on being used. Nothing is lost: rows, deletions, a locked app, an app of the person's own, settings, a backup.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { library287 } from "../support/library287";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));

type Dev = { disk: Map<string, string>; keys: Map<string, string>; lib: any };
let cur: Dev;
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async () => "" };
let folderOn = false;
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => (folderOn ? folder : null) }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.disk.get(k) ?? null, setItem: (k: string, v: string) => void cur.disk.set(k, String(v)), removeItem: (k: string) => void cur.disk.delete(k), key: (i: number) => [...cur.disk.keys()][i] ?? null, get length() { return cur.disk.size; } } });

let old: Awaited<ReturnType<typeof library287>>, relay = "", server: { close(): void } | undefined, now: any;
const boot: Dev = { disk: new Map(), keys: new Map(), lib: null };
beforeAll(async () => {
  cur = boot;
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-287-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  old = await library287("a", "b");
  now = { ...(await import("@utopia/device/device")), applock: await import("@utopia/sync/applock"), backup: await import("@utopia/device/backup") };
  for (const l of [...old.libs, now]) l.library.syncSoon = () => undefined;
}, 120_000);
afterAll(() => { server?.close(); old?.done(); });

const on = (d: Dev) => { cur = d; d.lib.applock.relock(); return d.lib.library; };
const tick = () => new Promise((r) => setTimeout(r, 4));
const opened = async (d: Dev, id: string) => { const l = on(d); if (d.lib.applock.isLocked(id)) expect(await d.lib.applock.unlock(id, id)).toBe(true); return l; };
const LIST: Record<string, string> = { habits: "habits", mine: "rows" };
const rows = async (d: Dev, id: string) => ((await opened(d, id)).data(id)[LIST[id]] as { id: string }[]).map((r) => r.id).sort();
const change = async (d: Dev, id: string, f: (r: any[]) => any[]) => { const l = await opened(d, id), was = l.data(id); l.save(id, { ...was, [LIST[id]]: f(was[LIST[id]]) }); await tick(); };
const add = (d: Dev, id: string, row: string) => change(d, id, (r) => [...r, { id: row, name: row }]);
const sync = async (d: Dev) => { const l = on(d); await l.sync(); await tick(); };
const UPDATE = /newer Utopia. Update this device/;
const own = { ...JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")) };
own.name = "My own app";
own.utopia = { ...own.utopia, id: "mine" };

/** Two devices on 2.8.7 in step, each with edits it hasn't sent: rows, and a row deleted on each. */
async function start(via: "relay" | "sealed" | "readable") {
  files.clear();
  folderOn = via !== "relay";
  const code = `from-${Math.random().toString(36).slice(2)}-287`, dev = (lib: any): Dev => ({ disk: new Map(), keys: new Map(), lib }), [A, B] = old.libs.map(dev) as [Dev, Dev];
  for (const d of [A, B]) {
    const l = on(d);
    l.setSync({ relay: via === "relay" ? relay : "", code });
    if (via === "readable") d.disk.set("utopia:storePlain", "1");
  }
  const l = on(A);
  l.install(old.libs[0] && (await import("@utopia/runtime/package")).parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  l.install((await import("@utopia/runtime/package")).parsePackage(own));
  l.save("habits", { habits: ["one", "two", "three"].map((id) => ({ id, name: id })) });
  l.save("mine", { rows: ["one", "two", "three"].map((id) => ({ id, name: id })) });
  A.disk.set("utopia:lang", "de");
  await tick();
  await sync(A); await sync(B);
  await (await opened(A, "habits")).setLock("habits", true);
  await sync(A); await sync(B); await sync(A);
  expect(await rows(B, "habits")).toEqual(["one", "three", "two"]);
  for (const id of ["habits", "mine"]) {
    await add(A, id, "a unsent");
    await change(A, id, (r) => r.filter((x) => x.id !== "two"));
    await add(B, id, "b unsent");
    await change(B, id, (r) => r.filter((x) => x.id !== "three"));
  }
  return [A, B] as const;
}

describe.each(["relay", "sealed", "readable"] as const)("updated one after the other, over a %s", (via) => {
  it("every unsent edit and deletion of both arrives, also what was done on the one left behind for days", async () => {
    const [A, B] = await start(via);
    A.lib = now; // A is updated
    await sync(A);
    const alone = { habits: await rows(A, "habits"), mine: await rows(A, "mine") };
    expect(alone.mine).toEqual(["a unsent", "one", "three"]);
    expect(alone.habits).toEqual(["a unsent", "one", "three"]);
    for (const day of ["b day 1", "b day 2"]) {
      await expect(sync(B)).rejects.toThrow(UPDATE); // it says so, and keeps going on its own
      for (const id of ["habits", "mine"]) await add(B, id, day);
      for (const id of ["habits", "mine"]) await add(A, id, day.replace("b", "a"));
      await sync(A);
    }
    expect(on(A).inbox().some((n: { title: string }) => n.title.startsWith("Update Utopia on"))).toBe(true);
    B.lib = now; // B is updated
    await sync(B); await sync(A); await sync(B);
    const all = ["a day 1", "a day 2", "a unsent", "b day 1", "b day 2", "b unsent", "one"];
    for (const d of [A, B]) expect(await rows(d, "mine")).toEqual(all);
    for (const d of [A, B]) {
      const l = on(d);
      expect(d.lib.applock.isLocked("habits")).toBe(true);
      expect(l.get("mine")?.name).toBe("My own app");
      expect(d.disk.get("utopia:lang")).toBe("de");
      const asked = l.conflicts() as { app: string; other: unknown; keep: unknown }[];
      expect([...new Set(asked.map((c) => c.app))]).toEqual(["habits"]); // no question where nobody clashed; a locked app is one sealed piece, so both copies are kept and the person picks
      const has = [await rows(d, "habits"), ...asked.flatMap((c) => [c.other, c.keep]).map((x) => ((d.lib.applock.unseal("habits", x) as any)?.habits ?? []).map((r: { id: string }) => r.id))];
      expect([...new Set(has.flat())].filter((x) => all.includes(x)).sort()).toEqual(all);
    }
  }, 60_000);
});

type Row = { id: string; name: string };
/** Two devices on 2.8.7 with Habits in step and nothing unsent. */
async function pair(via: "relay" | "readable") {
  files.clear();
  folderOn = via !== "relay";
  const code = `lock-${Math.random().toString(36).slice(2)}-287`, [A, B] = old.libs.map((lib): Dev => ({ disk: new Map(), keys: new Map(), lib })) as [Dev, Dev];
  for (const d of [A, B]) { on(d).setSync({ relay: via === "relay" ? relay : "", code }); if (via === "readable") d.disk.set("utopia:storePlain", "1"); }
  on(A).install((await import("@utopia/runtime/package")).parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  on(A).save("habits", { habits: ["one", "two", "three", "four", "five"].map((id) => ({ id, name: id })) });
  await tick();
  for (const d of [A, B, A]) await sync(d);
  expect((await names(B)).length).toBe(5);
  return [A, B] as const;
}
const named = (x: unknown) => ((x as { habits?: Row[] } | undefined)?.habits ?? []).map((r) => r.name).sort();
const names = async (d: Dev) => named((await opened(d, "habits")).data("habits"));
const lock = async (d: Dev, to: boolean) => { expect(await (await opened(d, "habits")).setLock("habits", to)).toBe(true); await tick(); };
const edit = (d: Dev, id: string, name: string) => change(d, "habits", (r) => r.map((x) => (x.id === id ? { ...x, name } : x)));
const drop = (d: Dev, id: string) => change(d, "habits", (r) => r.filter((x) => x.id !== id));
/** The open questions about the app, each as the lists of names its two sides hold. */
const asks = (d: Dev): string[][][] => (d.lib.library.conflicts() as { app: string; done?: unknown; other: unknown; keep: unknown }[]).filter((c) => c.app === "habits" && !c.done).map((c) => [c.other, c.keep].map((x) => named(d.lib.applock.unseal("habits", x))));
/** Every device is opened, and what that put together goes round. */
const settleIn = async (D: readonly Dev[]) => { for (let i = 0; i < 2; i++) for (const d of [...D].reverse()) await sync(d); for (const d of D) await names(d); for (const d of [...D, ...D]) await sync(d); };
/** Expected: the same list on both, and nothing left to ask. */
const same = async (D: readonly Dev[], list: string[]) => { for (const d of D) expect([await names(d), asks(d)]).toEqual([[...list].sort(), []]); };
/** Expected: one open question on both, in which each version stands whole: all of `has` in one list, with none of `not`. */
const both = async (D: readonly Dev[], ...versions: { has: string[]; not: string[] }[]) => {
  const shown: string[][] = [];
  for (const d of D) {
    shown.push(await names(d));
    const q = asks(d);
    expect(q.length).toBe(1);
    expect(q[0]).toContainEqual(shown.at(-1)); // what the app shows is one of the two
    for (const v of versions) expect(q[0]!.map((l) => ({ missing: v.has.filter((n) => !l.includes(n)), back: v.not.filter((n) => l.includes(n)) }))).toContainEqual({ missing: [], back: [] });
  }
  expect(shown[1]).toEqual(shown[0]);
};
/** Where "zebra" can be read without opening the lock: the folder, the relay's own files, both devices, and a new device that takes in all that lies there (what is sent is sealed with the sync code, so the relay's files alone say little). */
const zebra = async (D: readonly Dev[]) => {
  const C: Dev = { disk: new Map(D[0]!.disk.has("utopia:storePlain") ? [["utopia:storePlain", "1"]] : []), keys: new Map([["sync", D[0]!.keys.get("sync")!]]), lib: now };
  await sync(C);
  expect(on(C).get("habits")).toBeTruthy(); // it did take something in
  const dir = process.env.RELAY_DIR!, lies = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => ["relay", readFileSync(join(f.parentPath, f.name), "latin1")]);
  const all = [...[...files.values()].map((x) => ["folder", x]), ...lies, ...[...D, C].flatMap((d, i) => [...d.disk.values()].map((x) => [["first", "second", "new"][i]!, x]))];
  return [...new Set(all.filter(([, x]) => x!.includes("zebra")).map(([n]) => n!))];
};

// The two versions aren't used side by side (ADR 0173): only that nothing is lost and nothing locked is readable.
// KNOWN LOSS, from 2.8.7: under a lock it seals neither times nor deletions. Where both devices changed the app under such a lock, an entry one of them deleted there looks the same as one the other added, so it can
// stand again in the version of the question that isn't this app's own (where `not` leaves "two" or "three" out). Edits and new entries must hold in every case, and so must a deletion made after the update.
describe.each(["relay", "readable"] as const)("an app's own lock with one device still on 2.8.7, over a %s", (via) => {
  for (const heard of [true, false]) for (const first of [0, 1] as const) it(`turned on and off on 2.8.7, the other ${heard ? "heard of the lock: one question with both versions" : "heard of neither: one list, nothing asked"}, the ${first ? "other" : "locking"} device updated first`, async () => {
    const D = await pair(via), [A, B] = D, X = D[first], Y = D[first ? 0 : 1];
    await lock(A, true);
    if (heard) { await sync(A); await sync(B); }
    await add(A, "habits", "a under"); await edit(A, "four", "four by A"); if (!heard) await drop(A, "two");
    await lock(A, false); await add(A, "habits", "a after");
    await add(B, "habits", "b unsent"); await edit(B, "five", "five by B"); await drop(B, "three");
    X.lib = now; await sync(X); await add(X, "habits", first ? "b day" : "a day");
    await sync(X); await expect(sync(Y)).rejects.toThrow(UPDATE); await add(Y, "habits", first ? "a day" : "b day");
    Y.lib = now;
    await settleIn([X, Y]);
    const a = ["a under", "a after", "a day", "four by A"], b = ["b unsent", "b day", "five by B"];
    if (heard) await both(D, { has: ["one", "two", "three", ...a], not: ["four"] }, { has: ["one", "two", ...b], not: ["three", "five"] });
    else await same(D, ["one", ...a, ...b]);
  }, 60_000);
  it("turned on on 2.8.7 and off after the update, the other still on 2.8.7 with the lock: one question with both versions", async () => {
    const D = await pair(via), [A, B] = D;
    await lock(A, true);
    for (const d of [A, B, A]) await sync(d);
    await add(A, "habits", "a unsent"); await edit(A, "four", "four by A");
    await add(B, "habits", "b unsent"); await edit(B, "five", "five by B"); await drop(B, "three");
    A.lib = now; await sync(A); await lock(A, false); await sync(A); await drop(A, "two"); await add(A, "habits", "a after"); await sync(A); // this deletion has its time: it holds
    await expect(sync(B)).rejects.toThrow(UPDATE); await add(B, "habits", "b day");
    B.lib = now;
    await settleIn(D);
    await both(D, { has: ["one", "three", "a unsent", "a after", "four by A"], not: ["two", "four"] }, { has: ["one", "two", "b unsent", "b day", "five by B"], not: ["three", "five"] });
  }, 60_000);
  for (const by of ["2.8.7", "this version"]) it(`locked on ${by}: what is typed under the lock is readable nowhere, before and after the other device is updated, and ${by === "2.8.7" ? "one question holds both versions" : "there is one list, nothing asked"}`, async () => {
    const D = await pair(via), [A, B] = D, under = async () => { await add(A, "habits", "zebra new"); await edit(A, "four", "zebra four"); await drop(A, "two"); };
    if (by === "2.8.7") { await lock(A, true); await sync(A); await sync(B); await under(); }
    A.lib = now; await sync(A);
    if (by !== "2.8.7") { await lock(A, true); await under(); }
    await sync(A);
    await expect(sync(B)).rejects.toThrow(UPDATE); await add(B, "habits", "b day"); await edit(B, "five", "five by B"); await drop(B, "three"); await expect(sync(B)).rejects.toThrow(UPDATE);
    expect(await zebra(D)).toEqual([]);
    B.lib = now;
    await settleIn(D);
    expect(await zebra(D)).toEqual([]);
    if (by === "2.8.7") await both(D, { has: ["one", "zebra new", "zebra four"], not: ["four"] }, { has: ["one", "b day", "five by B"], not: ["five"] });
    else await same(D, ["one", "zebra new", "zebra four", "b day", "five by B"]);
    expect(await zebra(D)).toEqual([]);
    if (by !== "2.8.7") return;
    // exactly: the app's own version, its own deletion in it, beside that version with all the other one says otherwise put in
    const a = ["one", "three", "zebra four", "five", "zebra new"], b = ["one", "two", "four", "five by B", "b day"];
    const pairs = [[[...b, "three", "zebra new"], a], [["one", "two", "three", "zebra four", "five", "zebra new", "b day"], b]].map((p) => p.map((l) => [...l].sort()));
    for (const d of D) { await names(d); expect(pairs).toContainEqual(asks(d)[0]); }
  }, 60_000);
  const twice = async () => {
    const [A, B] = await pair(via), C: Dev = { disk: new Map(), keys: new Map([["sync", A.keys.get("sync")!]]), lib: now };
    if (via === "readable") C.disk.set("utopia:storePlain", "1");
    await change(A, "habits", (r) => r); on(A).install((await import("@utopia/runtime/package")).parsePackage(own)); on(A).save("mine", { rows: [{ id: "one", name: "one" }] }); await tick();
    await lock(A, true);
    for (const d of [A, B, A]) await sync(d);
    A.lib = now;
    for (const d of [A, C, A]) await sync(d);
    await add(C, "habits", "by C"); await sync(C); // and it is never seen again
    await lock(A, false); await sync(A);
    expect(A.lib.applock.isLocked("habits")).toBe(true);
    await add(B, "mine", "b one"); await expect(sync(B)).rejects.toThrow(UPDATE);
    await lock(A, false); await sync(A);
    await add(B, "mine", "b two"); await expect(sync(B)).rejects.toThrow(UPDATE);
    expect(await rows(B, "mine")).toEqual(["b one", "b two", "one"]);
    await sync(A);
    B.lib = now;
    for (const d of [B, A, B, A]) await sync(d);
    return [A, B] as const;
  }, all = ["by C", "five", "four", "one", "three", "two"], open = (d: Dev) => on(d).conflicts().filter((c: { done?: unknown }) => !c.done), said = (x: any) => ((x?.habits ?? []) as { id: string }[]).map((r) => r.id).sort();
  it("turned off on this version, back once for what a third device left under it, and off again, all while the other is still on 2.8.7 and goes on: it is refused, keeps its edits, and once updated nothing is lost, the lock is off, and at most one question shows the app with the third device's entry beside the app without it", async () => {
    for (const d of await twice()) {
      expect([await names(d), await rows(d, "mine"), d.lib.applock.isLocked("habits")]).toEqual([all, ["b one", "b two", "one"], false]);
      expect(open(d).length).toBeLessThanOrEqual(1);
      for (const c of open(d)) expect([said(c.keep), said(c.other)].map((x) => x.join()).sort()).toEqual([all.join(), all.slice(1).join()].sort());
    }
  }, 120_000);
  // quarantine: srinivas until 2027-03-31: known limit of data a 2.8.7 device locked, it sealed no deletions
  it.fails("KNOWN LIMIT: 2.8.7 seals no deletions, so what each device deleted under its lock stands again in the version that is put together: seen, it can be deleted once more (a version left as it was would hide new entries in History)", async () => {
    const D = await pair(via), [A, B] = D;
    await lock(A, true); await sync(A); await sync(B);
    await drop(A, "two"); await drop(B, "three");
    for (const d of D) { await add(d, "habits", d === A ? "a new" : "b new"); await edit(d, "four", d === A ? "four by A" : "four by B"); }
    A.lib = now; await sync(A); B.lib = now;
    await settleIn(D);
    for (const d of D) { await names(d); for (const gone of ["two", "three"]) expect(asks(d)[0]!.some((l) => !l.includes(gone)), `"${gone}" is deleted in one of the two versions`).toBe(true); }
  }, 60_000);
  it("that search finds what isn't locked: without the lock the same words are found on the device, on a new one and in a readable folder", async () => {
    const D = await pair(via), [A] = D;
    A.lib = now; await sync(A); await add(A, "habits", "zebra new"); await sync(A);
    expect((await zebra(D)).sort()).toEqual(via === "relay" ? ["first", "new"] : ["first", "folder", "new"]);
  }, 60_000);
});

describe.each(["relay", "sealed", "readable"] as const)("Money, its data one number further on 2.8.8, over a %s", (via) => {
  it("the device still on 2.8.7 starts and syncs three times: neither undoes the other's file, both keep every row, and both agree once it is updated", async () => {
    files.clear();
    folderOn = via !== "relay";
    const { parsePackage, dataVersionOf } = await import("@utopia/runtime/package"), { AppRuntime } = await import("@utopia/runtime/runtime"), { ownData } = await import("@utopia/runtime/package"), { rev } = await import("@utopia/spec/sign");
    const { asKept, noteKept } = await import("@utopia/runtime/startersKept");
    const older = parsePackage(JSON.parse(execFileSync("git", ["show", "v2.8.7:apps/money.utopia.json"], { encoding: "utf8", maxBuffer: 1 << 26 }))), newer = parsePackage(JSON.parse(readFileSync("apps/money.utopia.json", "utf8")));
    expect([dataVersionOf(older), dataVersionOf(newer)]).toEqual([2, 3]);
    const code = `money-${via}-${Math.random().toString(36).slice(2)}-287`, [A, B] = old.libs.map((lib): Dev => ({ disk: new Map(), keys: new Map(), lib })) as [Dev, Dev];
    for (const d of [A, B]) { on(d).setSync({ relay: via === "relay" ? relay : "", code }); if (via === "readable") d.disk.set("utopia:storePlain", "1"); }
    /** The start-up loop of each version (src/app/_layout.tsx). */
    const starts = (d: Dev) => {
      const l = on(d), is = d.lib === now, have = l.get("money"), [p] = is ? asKept([newer]) : [older];
      if (have && rev(have) !== rev(p!)) l.install(p);
      if (is) { l.hold("money", [newer]); noteKept([newer]); }
    };
    const spent = (d: Dev) => (on(d).data("money").expenses as { id: string }[]).map((x) => x.id).sort(), spend = async (d: Dev, id: string) => { const l = on(d), was = l.data("money"); l.save("money", { ...was, expenses: [...was.expenses, { id, name: id, amount: 5, cat: "Food", date: "2026-12-20", account: "Checking" }] }); await tick(); };
    const opens = (d: Dev, p: typeof newer) => { const l = on(d); l.save("money", ownData(AppRuntime.values(p, l.data("money")))); return l.data("money"); };
    on(A).install(older); on(A).grant("money");
    on(A).save("money", { $version: 2, accounts: [{ id: "a1", name: "Checking", kind: "Asset", balance: 100, base: 100, cur: "USD" }], expenses: [], deposits: [], settings: { currency: "USD" } });
    await spend(A, "first"); await sync(A); await sync(B); on(B).grant("money"); await sync(A);
    A.lib = now; starts(A); // A is updated and opened
    expect(opens(A, newer).$version).toBe(3);
    await sync(A);
    for (const n of [1, 2, 3]) {
      starts(B); await spend(B, `b${n}`);
      await expect(sync(B)).rejects.toThrow(UPDATE);
      expect([rev(on(B).get("money")) === rev(older), on(B).data("money").$version, spent(B)]).toEqual([true, 2, [...Array(n)].map((_, i) => `b${i + 1}`).concat("first")]);
      starts(A); await spend(A, `a${n}`); await sync(A);
      expect([rev(on(A).get("money")) === rev(newer), on(A).data("money").$version, on(A).granted("money")]).toEqual([true, 3, true]);
    }
    B.lib = now; starts(B); opens(B, newer);
    await sync(B); await sync(A); await sync(B);
    for (const d of [A, B]) {
      const data = opens(d, newer);
      expect([rev(on(d).get("money")) === rev(newer), data.$version, spent(d)]).toEqual([true, 3, ["a1", "a2", "a3", "b1", "b2", "b3", "first"]]);
      expect(new Set((data.expenses as { account: string }[]).map((x) => x.account)).size).toBe(1); // every row names its account the same way
    }
    expect(on(A).conflicts()).toEqual([]);
  }, 60_000);
});

it("a backup 2.8.7 itself wrote brings its built-in apps in a form Utopia knows as its own, and one the person changed in another", async () => {
  const { parsePackage } = await import("@utopia/runtime/package"), { rev } = await import("@utopia/spec/sign"), known = (await import("../../packages/runtime/shippedBefore.json")).default as Record<string, string[]>;
  const A: Dev = { disk: new Map(), keys: new Map(), lib: old.libs[0] }, l = on(A), ids = Object.keys(known);
  for (const id of ids) l.install(parsePackage(JSON.parse(execFileSync("git", ["show", `v2.8.7:apps/${id}.utopia.json`], { encoding: "utf8", maxBuffer: 1 << 26 }))));
  l.install({ ...l.get("habits"), name: "My own" });
  const { apps } = now.backup.parseBackup(A.lib.backup.backupText(false));
  expect(ids.filter((id) => known[id]!.includes(rev(apps[id])))).toEqual(ids.filter((id) => id !== "habits"));
}, 60_000);
it("a backup made on 2.8.7, plain or sealed, opens here with its locked app and the app of the person's own", async () => {
  const [A] = await start("sealed"), plain = (on(A), A.lib.backup.backupText(false)), sealed = A.lib.backup.backupText(true), code = JSON.parse(A.keys.get("sync")!).code;
  for (const text of [plain, sealed]) {
    const N: Dev = { disk: new Map(), keys: new Map(), lib: now }, l = on(N);
    l.setSync({ relay: "", code });
    now.backup.restoreBackup(now.backup.parseBackup(text), "replace");
    expect(await rows(N, "mine")).toEqual(["a unsent", "one", "three"]);
    expect(await rows(N, "habits")).toEqual(["a unsent", "one", "three"]);
  }
}, 60_000);
