// @no-shell
// A question that was already open on 2.8.9 ("two devices changed this"), after the update: asked once, and answerable each way.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import * as crdt from "@utopia/runtime/session/crdt";
import { shareText } from "@utopia/runtime/session/shared";
import { library289 } from "./support/released";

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

let old: Awaited<ReturnType<typeof library289>>, relay = "", server: { close(): void } | undefined, now: any;
beforeAll(async () => {
  turn.enterWith(boot);
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-289-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  old = await library289("a", "b");
  now = { ...(await import("@utopia/device/device")), ...(await import("@utopia/device/shareDoor")), rounds: await import("@utopia/device/shareRounds"), applock: await import("@utopia/sync/applock"), backup: await import("@utopia/device/backup") };
  for (const l of [...old.libs, now]) l.library.syncSoon = () => undefined;
}, 120_000);
afterAll(() => { server?.close(); old?.done(); });

const on = (d: Dev) => { turn.enterWith(d); d.lib.applock.relock(); return d.lib.library; };
const go = async (d: Dev) => { on(d); if (d.lib.rounds) await d.lib.rounds.everyShare(); else await d.lib.library.syncShared("habits").catch(() => undefined); };


type Row = { id: string; name: string }; type Q = { id: string; app: string; path: string; keep?: unknown; other?: unknown; keepGone?: boolean; gone?: boolean; done?: unknown };
const rows = (d: Dev): Row[] => (on(d).data("habits")?.habits ?? []) as Row[], wait = () => new Promise((ok) => setTimeout(ok, 20));
const change = (d: Dev, f: (r: Row[]) => Row[]) => { const l = on(d), was = l.data("habits"); l.save("habits", { ...was, habits: f(was?.habits ?? []) }); };
const name = (d: Dev) => rows(d).find((r) => r.id === "one")?.name ?? "(gone)", edit = (to: string) => (r: Row[]) => r.map((x) => (x.id === "one" ? { ...x, name: to } : x)), drop = (r: Row[]) => r.filter((x) => x.id !== "one");
const open = (d: Dev): Q[] => (on(d).conflicts() as Q[]).filter((c) => c.app === "habits" && !c.done);
/** What a person is asked: the field and its two texts, whichever way round. */
const said = (q: Q) => `${q.path.split("/").pop()} ${[q.keepGone ? "(gone)" : JSON.stringify(q.keep), q.gone ? "(gone)" : JSON.stringify(q.other)].sort().join(" | ")}`;
const app = async () => (await import("@utopia/runtime/package")).parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const dev = (lib: any): Dev => ({ disk: new Map(), keys: new Map(), lib });
const first: Row[] = ["one", "two"].map((id) => ({ id, name: id }));
const another = async () => { vi.resetModules(); turn.enterWith(boot); const l: any = { ...(await import("@utopia/device/device")), rounds: await import("@utopia/device/shareRounds"), applock: await import("@utopia/sync/applock") }; l.library.syncSoon = () => undefined; return l; };

const WAYS = [["both changed the name", edit("by A"), edit("by B")], ["A deleted it, B changed it", drop, edit("by B")], ["A changed it, B deleted it", edit("by A"), drop]] as const;
type World = { A: Dev; B: Dev; sync: (...d: Dev[]) => Promise<void>; update: () => Promise<void> };
const worlds: Record<string, () => Promise<World>> = {
  "one person's two devices": async () => {
    const [A, B] = old.libs.map(dev) as [Dev, Dev], code = `ask-${Math.random().toString(36).slice(2, 8)}-abcd-efgh-ijkl-mnop`;
    for (const d of [A, B]) on(d).setSync({ relay, code }); on(A).install(await app()); change(A, () => first);
    const sync = async (...ds: Dev[]) => { for (const d of ds) { await on(d).sync(); await wait(); } };
    await sync(A, B, A, B); return { A, B, sync, update: async () => { A.lib = await another(); B.lib = await another(); } };
  },
  "two people in a share": async () => {
    const [A, B] = old.libs.map(dev) as [Dev, Dev]; on(A).install(await app()); change(A, () => first);
    await on(A).share("habits", relay, "Asha"); const text = shareText(on(A).shareOf("habits")); await on(B).join(text, "Ben"); const m = on(B).shareOf("habits").me;
    const sync = async (...ds: Dev[]) => { for (const d of ds) { await go(d); await wait(); } };
    await sync(A); await on(A).admit("habits", m, "editor"); await sync(B, B, A, B);
    return { A, B, sync, update: async () => { A.lib = await another(); B.lib = await another(); await sync(A); } };
  },
};
for (const [who, make] of Object.entries(worlds)) for (const [what, a, b] of WAYS) describe(`${who}: ${what}, asked on 2.8.9`, () => {
  const asked = async () => {
    const w = await make(), { A, B, sync } = w; expect([name(A), name(B)]).toEqual(["one", "one"]);
    change(A, a); await wait(); change(B, b); await sync(A, B, A, B); expect(open(A).length + open(B).length, "control: 2.8.9 asks").toBeGreaterThan(0);
    const was = [...new Set([...open(A), ...open(B)].map(said))].sort(); await w.update(); return { ...w, was };
  };
  it("after the update and more rounds it is asked once", async () => {
    const { A, B, sync, was } = await asked(); for (let i = 0; i < 4; i++) await sync(B, A);
    expect(was.filter((q) => q.startsWith("name "))).toHaveLength(1); // a deleted entry's other fields go with it: one answer settles them all
    for (const [i, d] of [A, B].entries()) expect.soft(open(d).map(said).sort(), `device ${i}`).toEqual(was);
    expect(name(A)).toBe(name(B));
  });
  for (const pick of ["keep", "other"] as const) it(`it can be answered ("${pick}"), both devices then have that and nothing is asked again`, async () => {
    const { A, B, sync } = await asked(); for (let i = 0; i < 3; i++) await sync(B, A);
    const by = open(A).length ? A : B, q = open(by)[0], gone = pick === "keep" ? q.keepGone : q.gone, text = pick === "keep" ? q.keep : q.other;
    on(by).settle(q.id, pick); await wait(); expect.soft(open(by).map(said), "right after").toEqual([]);
    if (q.path.endsWith("name")) expect.soft(name(by)).toBe(gone ? "(gone)" : text); const stands = name(by);
    for (let i = 0; i < 3; i++) await sync(A, B);
    expect.soft([name(A), name(B)]).toEqual([stands, stands]); expect.soft([open(A), open(B)].map((x) => x.map(said))).toEqual([[], []]);
  });
});
it("a question 2.8.7 wrote by its path alone, that 2.8.9 then noted again with its line, is one question, and an answer given to either stands", () => {
  const twice = (answered: boolean) => {
    const s = crdt.load(), side = { app: "habits", path: "habits/habits/one/name", other: "by A", at: Date.now() - 1000 };
    crdt.record(s, [{ ...side, row: '["data","habits","habits",["one"]]', cell: "name", keep: "by B", keepAt: Date.now() - 900 } as never]);
    s.setRow("k", "of287", { a: side.app, p: side.path, o: JSON.stringify(side.other), t: side.at, ...(answered && { rs: JSON.stringify({ pick: "keep", at: Date.now(), by: "x" }) }) }); // as it lies in the store
    expect(s.getRowIds("k")).toHaveLength(2);
    crdt.compact(s); return s;
  };
  expect(crdt.open(twice(false)).map((c) => [c.keep, c.other])).toEqual([["by B", "by A"]]);
  const s = twice(true); expect(s.getRowIds("k")).toHaveLength(1); expect(crdt.open(s)).toEqual([]);
});
