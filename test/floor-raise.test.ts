// Only 2.8.10 and later sync with each other (ADR 0198): 2.8.8 and 2.8.9 from git meet this version's code. They must stop before they write, keep what they have, and lose nothing once
// updated. What a version before 2.8.8 left is not read any more and stays exactly as it is. The device list has no such stop: that is held here too.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { engine, V289 } from "./support/released";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));

const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const RELEASED = { "2.8.7": "v2.8.7", "2.8.8": "v2.8.8", "2.8.9": V289 }, VS = Object.keys(RELEASED) as (keyof typeof RELEASED)[];
const OLD: Record<string, any> = {};
let next: any, relay = "", server: { close(): void } | undefined;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-floor-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  for (const v of VS) OLD[v] = await engine(RELEASED[v]);
  const [folder, nearby, sync, crdt, shared, sealed, drive] = await Promise.all([import("@utopia/sync/folder"), import("@utopia/sync/nearby"), import("@utopia/runtime/session/sync"), import("@utopia/runtime/session/crdt"), import("@utopia/runtime/session/shared"), import("@utopia/sync/sealed"), import("@utopia/runtime/session/drive")]);
  next = { folder, nearby, sync, crdt, shared, sealed, drive };
}, 300_000);
afterAll(() => server?.close());

type S = Record<string, any>;
const UPDATE = /newer Utopia. Update this device/, PAST = /made by an older Utopia, before 2.8.8/, WRONG_WAY = /older Utopia/; // what 2.8.8 and 2.8.9 say nearby: they stop, but name the other side
const lib = (...ids: string[]): S => ({ order: ["notes"], apps: {}, grants: {}, data: { notes: { items: ids.map((id) => ({ id, text: id })) } } });
const rows = (s: S) => ((s.data?.notes?.items ?? []) as { id: string }[]).map((r) => r.id).sort();
const plain = (files: Map<string, string>) => ({ name: "mem", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void files.delete(n), url: async () => "" });
/** A device: its store and its edits, by a version's own merge. */
const device = (e: any, id: string) => { let base: S = {}; const me = () => e.crdt.identify(id, id), s = (me(), e.crdt.seed(base)); return { get s() { me(); return s; }, edit(...ids: string[]) { me(); e.crdt.edit(s, base, lib(...ids)); base = lib(...ids); return s; }, rows: () => rows(e.crdt.snapshot(s)), all: () => JSON.stringify(s.getMergeableContent()) }; };
const seen = (m: S) => ({ get: () => m.rev ?? 0, set: (n: number) => void (m.rev = Math.max(n, m.rev ?? 0)), had: () => true });
type Place = { round(e: any, s: unknown, m: S): Promise<unknown>; bytes(): Promise<string> };
const inFiles = (round: (e: any, files: Map<string, string>, s: unknown, m: S) => Promise<unknown>): Place => { const files = new Map<string, string>(); return { round: (e, s, m) => round(e, files, s, m), bytes: async () => JSON.stringify([...files]) }; };
const PLACES: Record<string, () => Place> = {
  "a relay": () => { const code = next.sync.newCode(), { id } = next.sync.space2(code); return { round: (e, s, m) => e.sync.syncCrdt(relay, e.sync.space2(code), s, seen(m)), bytes: async () => (await fetch(`${relay}/s/${id}`)).text() }; },
  "one file, as Nostr and a Google account hold it": () => { const code = next.sync.newCode(); return inFiles((e, f, s, m) => e.sync.syncCrdt(e.drive.storeIo(plain(f), "utopia-sync.json"), e.sync.space2(code), s, seen(m))); },
  "a readable folder": () => inFiles((e, f, s) => e.folder.syncFolder(plain(f), s, undefined)),
  "a sealed folder": () => inFiles((e, f, s) => e.folder.syncFolder(e.sealed.sealedStore(plain(f), new Uint8Array(32).fill(7)), s, undefined)),
};

describe.each(["2.8.8", "2.8.9"] as const)("%s and this version", (v) => {
  it.each(Object.keys(PLACES))("over %s: it says to update, writes nothing, keeps its edits, and they come in once it is updated", async (name) => {
    const at = PLACES[name]!(), old = OLD[v], a = device(next, "aaa"), b = device(old, "bbb"), [ma, mb] = [{}, {}] as S[];
    b.edit("old");
    await at.round(old, b.s, mb); await at.round(old, b.s, mb);
    a.edit("mine");
    await at.round(next, a.s, ma);
    expect(a.rows()).toEqual(["mine", "old"]);
    const left = await at.bytes();
    for (const ids of [["old", "unsent"], ["old", "unsent", "later"]]) {
      b.edit(...ids);
      const own = b.all();
      await expect(at.round(old, b.s, mb)).rejects.toThrow(UPDATE);
      expect(b.all()).toBe(own);
      expect(await at.bytes()).toBe(left);
    }
    await expect(at.round(old, device(old, "ccc").s, {})).rejects.toThrow(UPDATE); // a device new to that place
    expect(await at.bytes()).toBe(left);
    a.edit("mine", "old", "meanwhile");
    await at.round(next, a.s, ma);
    await expect(at.round(old, b.s, mb)).rejects.toThrow(UPDATE); // also where only what changed was sent
    const updated = (next.crdt.identify("bbb", "bbb"), next.crdt.load(b.s.getMergeableContent()));
    await at.round(next, updated, mb);
    await at.round(next, a.s, ma);
    for (const s of [a.rows(), rows(next.crdt.snapshot(updated))]) expect(s).toEqual(["later", "meanwhile", "mine", "old", "unsent"]);
  }, 60_000);

  it("nearby: whoever calls, nothing is given or taken", async () => {
    const old = OLD[v], space = next.sync.space(next.sync.newCode());
    const wire = (e: any, f: any) => { let x: any, y: any; x = e.nearby.lines((l: string) => queueMicrotask(() => y.push(l)), () => y.end()); y = f.nearby.lines((l: string) => queueMicrotask(() => x.push(l)), () => x.end()); return [x, y]; };
    for (const [from, to] of [[old, next], [next, old]]) {
      const [x, y] = wire(from, to), took: unknown[] = [], caller = device(from, "aaa"), called = device(to, "bbb");
      caller.edit("one"); called.edit("two");
      void to.nearby.serve(y, space, { me: "bbb", wire: () => to.crdt.wire(called.s), take: (t: unknown) => void took.push(t) });
      const { io } = await from.nearby.lanIo(x, space, "aaa");
      await expect(from.sync.syncCrdt(io, space, caller.s)).rejects.toThrow(WRONG_WAY);
      expect([took, caller.rows(), called.rows()]).toEqual([[], ["one"], ["two"]]);
      x.close();
    }
  }, 60_000);

  const slice = (...ids: string[]): S => ({ order: ["notes"], apps: { notes: { utopia: { id: "notes", name: "Notes" }, root: "x", components: {} } }, data: lib(...ids).data });
  it.each(["owner", "member"] as const)("a shared app, the %s updated first", async (first) => {
    const old = OLD[v].shared, now = next.shared, o = { ...old.newShare(relay, "notes"), name: "Olga" };
    let ob: S = await old.syncShare(o, {}, slice("one"));
    const m = { ...old.joinShare(old.shareText(o)), name: "Max" }, { code } = o, bytes = async () => (await fetch(`${relay}/s/${next.sync.space(code).id}`)).text();
    let mb: S = await old.syncShare(m, {}, {});
    ob = await old.syncShare(o, ob, slice("one"));
    ob = await old.syncShare(o, ob, { ...slice("one"), members: { ...ob.members, [m.me]: { role: "editor", key: ob.asks[m.me].key, name: "Max" } } });
    mb = await old.syncShare(m, mb, { ...mb });
    expect(rows(mb)).toEqual(["one"]);
    const [x, xb, y, yb] = first === "owner" ? [o, ob, m, mb] : [m, mb, o, ob], typed = (b: S, id: string) => ({ ...b, data: slice("one", id).data }), before = await bytes();
    expect(rows(await now.syncShare(x, xb, typed(xb, "new")))).toEqual(["new", "one"]);
    const left = await bytes(), record = JSON.stringify(y);
    expect(left).not.toBe(before);
    for (let i = 0; i < 2; i++) await expect(old.syncShare(y, yb, typed(yb, "old"))).rejects.toThrow(UPDATE);
    expect([await bytes(), JSON.stringify(y)]).toEqual([left, record]);
    expect(rows(await now.syncShare(y, yb, typed(yb, "old")))).toEqual(["new", "old", "one"]);
  }, 60_000);
});

describe("what 2.8.7 left", () => {
  it.each(Object.keys(PLACES))("in %s: this version says so, takes nothing in and leaves it exactly as it is; 2.8.7 goes on there", async (name) => {
    const at = PLACES[name]!(), old = OLD["2.8.7"], a = device(next, "aaa"), b = device(old, "bbb"), mb: S = {};
    b.edit("old");
    await at.round(old, b.s, mb); await at.round(old, b.s, mb);
    a.edit("mine");
    const left = await at.bytes(), own = a.all();
    for (const s of [a.s, a.s, device(next, "ccc").s]) await expect(at.round(next, s, {})).rejects.toThrow(PAST);
    expect([await at.bytes(), a.all()]).toEqual([left, own]);
    b.edit("old", "more");
    await at.round(old, b.s, mb);
    expect(b.rows()).toEqual(["more", "old"]);
  }, 60_000);

  it("a shared app rests for its owner and for a member: nothing is written, both keep their copy, and the member can leave", async () => {
    const old = OLD["2.8.7"].shared, now = next.shared, one = { order: ["notes"], apps: { notes: { utopia: { id: "notes", name: "Notes" }, root: "x", components: {} } }, data: lib("one").data };
    const o = { ...old.newShare(relay, "notes"), name: "Olga" };
    let ob: S = await old.syncShare(o, {}, one);
    const m = { ...old.joinShare(old.shareText(o)), name: "Max" }, bytes = async () => (await fetch(`${relay}/s/${next.sync.space(o.code).id}`)).text();
    let mb: S = await old.syncShare(m, {}, {});
    ob = await old.syncShare(o, ob, one);
    ob = await old.syncShare(o, ob, { ...one, members: { ...ob.members, [m.me]: { role: "editor", key: ob.asks[m.me].key, name: "Max" } } });
    mb = await old.syncShare(m, mb, { ...mb });
    const left = await bytes(), records = JSON.stringify([o, m]);
    for (const [c, b] of [[o, ob], [m, mb]]) for (let i = 0; i < 2; i++) await expect(now.syncShare(c, b, { ...b, data: lib("one", "new").data })).rejects.toThrow(/This share was made by an older Utopia, before 2.8.8/);
    expect([await bytes(), JSON.stringify([o, m])]).toEqual([left, records]);
    expect((await now.syncShare(m, mb, mb, undefined, undefined, true)).waits).toBe(true);
    expect(await bytes()).toBe(left);
  }, 60_000);
});

// Why the device list, and the orders to managed devices in it, can't be raised the same way (2.8.7's list has an address of its own).
it.each(["2.8.8", "2.8.9"] as const)("%s takes a device list with a newer tag for none and writes over it", async (v) => {
  const { keybox, sync } = OLD[v], s = sync.space("a-code"), newer = "75743700" + "00".repeat(60);
  let rev = 1, blob = newer;
  const io = { get: async () => ({ rev, blob }), put: async (_: number, b: string) => { rev++; blob = b; return true; } };
  expect((await keybox.read(io, s)).v).toBeUndefined();
  await keybox.edit(io, s, () => ({ mine: 1 }));
  expect(blob).not.toBe(newer);
});
