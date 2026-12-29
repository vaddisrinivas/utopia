// Starting over (ADR 0168): the phone was stolen open. It keeps its place on the old list, every old key, the old sync code, the old printout and write access to the old place. The person takes a new
// sync code on the devices they keep. The whole library runs here, a disk and secrets for each device, in every place a library can meet: the real relay, Nostr (fake relays), a Google account (a fake Drive) and a folder,
// with device keys and without. Without them, and in Google or a folder, there is no list: nobody is removed or approved, and the person ticks the devices off.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getHlcFunctions } from "tinybase";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { sum, type Store } from "@utopia/sync/folder";
import { drive } from "./fakes";
import { fakeRelays } from "./fakeNostr";
import { alive } from "./setup/caseStop";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 }); // in-memory, but slow on a busy Mac: every restart loads the app again

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: person.yes }) }));
const person = vi.hoisted(() => ({ yes: true }));
type Files = Map<string, string | Uint8Array>;
type Dev = { name: string; disk: Map<string, string>; keys: Map<string, string>; files?: Files; media: Map<string, Uint8Array> };
const dev = (name: string): Dev => ({ name, disk: new Map(), keys: new Map(), media: new Map() });
let cur = dev("boot");
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const str = (v?: string | Uint8Array) => (typeof v === "string" ? v : null);
const folder = (files: Files): Store => ({ name: "test", list: async () => [...files.keys()], read: async (n) => str(files.get(n)), write: async (n, t) => void files.set(n, t), readBytes: async (n) => { const b = files.get(n); return b instanceof Uint8Array ? b : null; }, writeBytes: async (n, b) => void files.set(n, b), remove: async (n) => void files.delete(n), url: async () => "" });
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => (cur.files ? folder(cur.files) : null) }));
const G = drive(), google = { name: "Google", at: "google", keys: false }, NET = fakeRelays(2), OLD = fakeRelays(2); // `OLD`: what the relays held at some moment, for whoever shows it on
type Place = { name: string; at: string; keys: boolean };
const PLACES: Place[] = [{ name: "a relay, device keys on", at: "relay", keys: true }, { name: "a relay, device keys off", at: "relay", keys: false }, google, { name: "a folder", at: "folder", keys: false }, { name: "Nostr, device keys on", at: "nostr", keys: true }, { name: "Nostr, device keys off", at: "nostr", keys: false }];
let P = PLACES[0]!, offline = false, stale: null | ((f: { authors?: string[] }) => boolean) = null;
const wire = globalThis.fetch;
const online = async (u: string | URL | Request, init?: RequestInit) => { alive(); if (offline) throw new TypeError("offline"); return String(u).includes("googleapis.com") ? G.fetch(String(u), init) : wire(u, init); };
globalThis.fetch = online;
vi.doMock("@utopia/sync/nostr", async (orig) => {
  const m = await orig<typeof import("@utopia/sync/nostr")>(), sub = async (net: typeof NET, url: string, f: never, o: never) => (await net.pool.ensureRelay(url)).subscribe(f, o);
  const pool = { ...NET.pool, ensureRelay: async (url: string) => { if (offline) throw new Error("connection failed"); return { subscribe: (f: [{ authors?: string[] }], o: never) => (void sub(stale?.(f[0]) ? OLD : NET, url, f as never, o), { close: () => undefined }) }; } };
  return { ...m, nostrIo: (r: string, x: { id: string; key: Uint8Array }) => m.nostrIo(r, x, pool as never, 0, 2000) };
});
vi.doMock("@utopia/runtime/session/drive", async (orig) => { const m = await orig<typeof import("@utopia/runtime/session/drive")>(); return { ...m, storeIo: (x: Store, name: string) => m.storeIo(x, name, 0), appData: async () => m.driveStore("tok", { folder: "appDataFolder" }) }; });
vi.doMock("@utopia/sync/webPasskey", () => ({ passkeyPrf: async () => ({ id: "pk", key: new Uint8Array(32).fill(7) }) })); // the same on every device: synced passkeys
const cloud = new Map<string, Uint8Array>(); // the storage for pictures: the phone is signed in to it too
const home = { name: "cloud", list: async () => [...cloud.keys()], readBytes: async (n: string) => cloud.get(n) ?? null, writeBytes: async (n: string, b: Uint8Array) => void cloud.set(n, b), remove: async (n: string) => void cloud.delete(n) } as unknown as Store;
const pictures = async () => (P.at === "google" ? (await import("@utopia/runtime/session/drive")).appData() : P.at === "folder" ? null : home);
vi.doMock("@utopia/device/mediaStore", async (orig) => ({ ...(await orig<object>()), blobHome: pictures, kept: { get: async (n: string) => (cur.media.has(n) ? { bytes: cur.media.get(n)! } : null), put: async (n: string, b: Uint8Array) => void cur.media.set(n, b) }, sweep: async (n: string[]) => n }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.disk.get(k) ?? null, setItem: (k: string, v: string) => void cur.disk.set(k, String(v)), removeItem: (k: string) => void cur.disk.delete(k), key: (i: number) => [...cur.disk.keys()][i] ?? null, get length() { return cur.disk.size; } } });

let relay = "", server: { close(): void } | undefined, L: typeof import("@utopia/device/device"), K: typeof import("@utopia/sync/devicesync"), S: typeof import("@utopia/runtime/session/sync"), O: typeof import("@utopia/device/startOver"), H: typeof import("@utopia/sync/hold"), D: typeof import("@utopia/runtime/session/deltas"), B: typeof import("@utopia/sync/blobs"), W: typeof import("@utopia/sync/google"), Z: typeof import("@utopia/sync/sealed"), lock: typeof import("@utopia/sync/applock"), parse: typeof import("@utopia/runtime/package").parsePackage;
beforeAll(async () => {
  Object.assign(process.env, { RELAY_DIR: mkdtempSync(join(tmpdir(), "relay-over-")), RELAY_RATE: "100000" });
  const { relay: r } = await import("../scripts/relay.mts" as string);
  r.keepAliveTimeout = 0; // on a loaded Mac an idle connection closes just as the next request goes out on it, and tests make each request only once (test/setup/app.ts)
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  [L, K, S, O, H, D, B, lock, { parsePackage: parse }] = await Promise.all([import("@utopia/device/device"), import("@utopia/sync/devicesync"), import("@utopia/runtime/session/sync"), import("@utopia/device/startOver"), import("@utopia/sync/hold"), import("@utopia/runtime/session/deltas"), import("@utopia/sync/blobs"), import("@utopia/sync/applock"), import("@utopia/runtime/package")]);
  [W, Z] = await Promise.all([import("@utopia/sync/google"), import("@utopia/sync/sealed")]);
  L.library.syncSoon = (() => undefined) as never;
}, 120_000);
afterAll(() => server?.close());

const on = (d: Dev) => { alive(); cur = d; lock.relock(); return L.library; }, cfg = () => L.library.syncConfig(), tick = () => (alive(), new Promise((r) => setTimeout(r, 4)));
const opened = async (d: Dev) => { const l = on(d); if (lock.isLocked("habits")) expect(await lock.unlock("habits", "habits")).toBe(true); return l; };
const list = async (d: Dev) => (((await opened(d)).data("habits")?.habits ?? []) as { id: string; name: string }[]), rows = async (d: Dev) => (await list(d)).map((r) => r.id).sort();
const change = async (d: Dev, f: (r: any[]) => any[]) => { const now = f(await list(d)); L.library.save("habits", { ...L.library.data("habits"), habits: now }); await tick(); };
const add = (d: Dev, id: string) => change(d, (r) => [...r, { id, name: id }]), drop = (d: Dev, id: string) => change(d, (r) => r.filter((x) => x.id !== id));
const sync = async (d: Dev) => { await on(d).sync(); await tick(); };
const code = (d: Dev) => (on(d), L.library.vaultCode());
const approved = async (by: Dev, d: Dev, was?: string) => {
  on(by);
  const all = await K.asks(cfg());
  expect(all).toHaveLength(1);
  await (was ? O.letOver(was, all[0]!.id) : K.approveDevice(cfg(), all[0]!.id));
  await expect(sync(d)).rejects.toThrow(/compare the number/);
  on(d);
  await K.answerMatch(cfg(), "yes", () => O.bringOver());
  await sync(by); await sync(d);
};
/** `d` joins what `by` has, as a new device does. */
async function letIn(by: Dev, d: Dev) {
  const c = code(by);
  on(d).setSync({ relay: where(), code: c });
  if (by.files) d.files = by.files;
  if (!P.keys) return sync(d);
  await expect(sync(d)).rejects.toThrow(/approve this one/); await approved(by, d);
}
const where = () => ({ relay, google: "google", folder: "", nostr: NET.address })[P.at]!;
const printout = async (d: Dev) => { on(d); const text = await K.recovery(cfg()); await K.recoveryBack(cfg(), text); return text; };
const listed = (d: Dev) => (on(d), K.info(cfg()).devices);
const removePhone = async (d: Dev, phone: Dev) => { on(d); await K.removeDevice(cfg(), idOf(phone)); };
const idOf = (d: Dev) => JSON.parse(d.keys.get("devices")!).id as string;
let n = 0;
const FIRST = ["four", "one", "three", "two"];
/** Mac, phone and the others under one code with device keys and a printed recovery key, all in step. */
async function start(...more: string[]) {
  const old = `old-${++n}-aaaa-bbbb-cccc-dddd`, [mac, phone, ...rest] = ["Mac", "Phone", ...more].map(dev) as [Dev, Dev, ...Dev[]];
  const l = on(mac);
  l.setSync({ relay: where(), code: old });
  if (P.at === "folder") mac.files = new Map();
  l.install(parse(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  l.save("habits", { habits: FIRST.map((id) => ({ id, name: id })) });
  await tick();
  if (P.keys) await K.turnOn(cfg(), "Mac", () => L.library.sync()); else await sync(mac);
  const paper = P.keys ? await printout(mac) : "";
  for (const d of [phone, ...rest]) await letIn(mac, d);
  for (const d of [mac, phone, ...rest]) expect(await rows(d)).toEqual(FIRST);
  return { old, mac, phone, rest, paper };
}
/** What the person does on the first device, as far as the new code; in a folder also the new, empty one. */
async function over(mac: Dev, phone: Dev, rest: Dev[], remove = true) {
  on(mac);
  expect(O.canRemove()).toBe(P.keys);
  O.startOver(rest.map((d) => (P.keys ? idOf(d) : d.name)));
  if (remove && P.keys) await removePhone(mac, phone);
  on(mac);
  expect(O.startingOver()!.step).toBe("code");
  expect(await O.takeNewCode()).toBe(true);
  if (P.at === "folder") await newFolder(mac, new Map());
}
async function newFolder(d: Dev, files: Files) {
  on(d);
  expect(O.startingOver()!.step).toBe("folder");
  d.files = files;
  await O.bringOver();
}
/** And on each other one: its copy, the new code, the approval and the number, or the new folder. */
async function follow(mac: Dev, d: Dev, meanwhile?: () => Promise<unknown>) {
  const was = P.keys ? idOf(d) : d.name, c = code(mac);
  on(d);
  if (P.keys || P.at === "folder") {
    expect(await O.comeOver({ relay: where(), code: c })).toBe(true);
    expect(O.startingOver()).toMatchObject({ first: false, step: P.keys ? "join" : "folder" });
    await meanwhile?.();
    await (P.keys ? approved(mac, d, was) : newFolder(d, mac.files!));
  } else if (meanwhile) { // the code is typed without a connection, and it starts from the new place later
    offline = true;
    await expect(O.comeOver({ relay: where(), code: c })).rejects.toThrow();
    offline = false;
    await expect(sync(d)).rejects.toThrow(/hasn't started from the new place/);
    await meanwhile();
    on(d);
    await O.bringOver();
  } else expect(await O.comeOver({ relay: where(), code: c })).toBe(true);
  if (!P.keys) { await tick(); on(mac); O.cameOver(was); }
  on(d);
  expect(O.startingOver()).toMatchObject({ step: "done" });
}
/** What waits in Devices, with what "Look inside" says, and taking the one that names `what`. */
const held = async (d: Dev) => { await opened(d); const ops = H.heldOps(L.library as never); return H.heldView().flatMap((g) => g.groups).map((g) => ({ id: g.id, text: `${g.line} ${ops.inside(g.id).map((x) => x.line).join(" ")}` })); };
const take = async (d: Dev, what: string) => { const g = (await held(d)).find((x) => x.text.includes(what)); expect(g).toBeTruthy(); H.heldOps(L.library as never).take(g!.id); };
/** What lies at the place of the code in use: each piece as a function that says whether a key opens it. The folder's and Nostr's lie where only their own address leads. */
async function lies(d: Dev): Promise<((k: Uint8Array) => unknown)[]> {
  on(d); K.apply(L.library.vaultCode());
  const s = S.space2(L.library.vaultCode());
  if (P.at === "folder") return [...d.files!].filter(([f]) => f !== "utopia-recovery.json").map(([f, t]) => (k) => Z.unpack([k], f, t)); // plain text comes back as null
  if (P.at === "relay") { const got = await S.httpIo(relay, s.id).pull!(0); return [...(got.snap ? [got.snap] : []), ...(got.deltas ?? [])].map((b) => (k) => (b.blob.startsWith(D.TAGD) ? D.openDelta(k, b.blob, s.id, b.rev) : S.open(k, b.blob, s.id, b.rev))); }
  const got = P.at === "google" ? await (await W.googleFile(true, L.library.vaultCode()))!.get() : await K.rooms(where())!(s).get();
  return got.blob ? [(k) => S.open(k, got.blob!, s.id, got.rev)] : [];
}
/** Every key the phone holds, tried on what lies at the new place now. */
async function readsNothing(phone: Dev, mac: Dev, old: string) {
  const all = await lies(mac), opens = (k: Uint8Array) => all.filter((f) => { try { return f(k) !== undefined; } catch { return false; } }).length;
  expect(all.length).toBeGreaterThan(0);
  expect(opens(P.at === "folder" ? Z.storeKeys(code(mac))[0]! : S.space2(code(mac)).key), "the Mac opens everything").toBe(all.length);
  on(phone);
  const keys = [...K.fileSpaces(old), S.space(old).key, S.space2(old).key, ...Z.storeKeys(old)];
  expect(keys.length).toBeGreaterThan(3);
  expect(keys.map(opens)).toEqual(keys.map(() => 0));
}

describe.each(PLACES)("$name", (place) => {
beforeAll(() => { P = place; offline = false; stale = null; G.files.splice(0); cloud.clear(); });
describe.each([[["Tablet"]], [["Tablet", "Laptop"]]])("starting over with a Mac and %j", (more) => {
  it("the phone reads nothing new, brings nothing in, is not listed; every change of the person's arrives", async () => {
    const { old, mac, phone, rest, paper } = await start(...more), away = rest[0]!;
    await add(away, "away unsent"); await drop(away, "two"); // offline from here on
    await add(mac, "mac unsent"); await drop(mac, "three");
    await over(mac, phone, rest);
    on(mac);
    expect(O.startingOver()).toMatchObject({ first: true, step: "devices", missing: more.map((name) => ({ name: expect.any(String) })) });
    await add(mac, "mac later"); await sync(mac);
    await add(phone, "thief"); await sync(phone).catch(() => undefined); // it goes on at the old place
    for (const d of rest) await follow(mac, d); // the code is entered before the device is online again
    on(mac);
    expect(O.startingOver()).toMatchObject({ step: P.keys ? "paper" : "done", missing: [] });
    if (P.keys) { expect(O.finishOver()).toBe(false); await printout(mac); }
    await add(away, "away later");
    for (const d of [...rest, mac, ...rest, mac]) await sync(d);
    for (const d of [mac, ...rest]) {
      expect(await rows(d)).toEqual(["away later", "away unsent", "four", "mac later", "mac unsent", "one"]);
      if (P.keys) { expect(listed(d)).toHaveLength(1 + rest.length); expect(listed(d).map((x) => x.id)).not.toContain(idOf(phone)); }
      on(d);
      expect((O.overCopy()!.data.habits as { habits: unknown[] }).habits.length).toBeGreaterThan(2); // the old library, readable until the end
      expect(O.finishOver()).toBe(true);
      expect([O.startingOver(), O.overCopy()]).toEqual([null, null]);
    }
    await sync(phone).catch(() => undefined);
    expect((await rows(phone)).filter((r) => /later|unsent/.test(r))).toEqual([]);
    await readsNothing(phone, mac, old);
    const finder = dev("Finder"); // the old printout leads to the old place only
    on(finder);
    if (P.keys) expect(await K.recoverWith(where(), paper, "Finder", true).catch(() => old)).toBe(old);
    on(finder).setSync({ relay: where(), code: old }); finder.files = phone.files; await sync(finder).catch(() => undefined);
    expect((await rows(finder)).filter((r) => /later|unsent/.test(r))).toEqual([]);
    for (const d of [mac, ...rest]) { await sync(d); expect(await rows(d)).not.toContain("thief"); }
  });
});

it.skipIf(!place.keys)("a device the phone took off the list, or whose sync it stopped with a question, comes along", async () => {
  const { old, mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  await add(mac, "mac unsent"); await add(tablet, "tablet unsent");
  await removePhone(phone, tablet);
  for (const d of [mac, tablet]) await expect(sync(d)).rejects.toThrow(/Settings › Devices|removed/);
  await over(mac, phone, rest, false);
  await follow(mac, tablet);
  for (const d of [tablet, mac, tablet]) await sync(d);
  for (const d of [mac, tablet]) expect(await rows(d)).toEqual(["four", "mac unsent", "one", "tablet unsent", "three", "two"]);
  await readsNothing(phone, mac, old);
});

it.skipIf(!place.keys).each(["leaves the question", "says yes to the removal"])("a device that goes online under the old code first, and %s", async (how) => {
  const { old, mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  await over(mac, phone, rest);
  await add(phone, "thief"); await sync(phone).catch(() => undefined);
  await add(tablet, "tablet late"); await expect(sync(tablet)).rejects.toThrow(/removed another/);
  if (how.startsWith("says yes")) { on(tablet); for (const q of K.joining(cfg()).held) await K.answerRemoval(cfg(), q.id, true, q.outs, () => L.library.sync()); await sync(tablet); }
  await sync(phone).catch(() => undefined);
  expect(await rows(phone)).not.toContain("tablet late");
  await follow(mac, tablet);
  if (how.startsWith("says yes")) { expect(await held(tablet)).toHaveLength(1); await take(tablet, "tablet late"); } // sent to the old place already, so it is asked about
  await sync(tablet); await sync(mac);
  for (const d of [mac, tablet]) expect(await rows(d)).toEqual(["four", "one", "tablet late", "three", "two"]);
  await readsNothing(phone, mac, old);
});

it.skipIf(!place.keys)("a device kept from hearing of the removal: once it has the new code, the phone reads nothing it sends", async () => {
  const { old, mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  on(phone); // whoever has the phone also has the relay: it goes on showing both of them the list as it was before the removal
  K.apply(old);
  const content = S.space2(old).id, net = globalThis.fetch, was = new Map<string, string>();
  let frozen = false;
  globalThis.fetch = async (u, init) => {
    const url = String(u), other = url.includes("/s/") && !url.includes(content) && (init?.method ?? "GET") === "GET";
    if (frozen && other && (cur === tablet || cur === phone) && cfg()!.code === old) return was.has(url) ? new Response(was.get(url), { headers: { "content-type": "application/json" } }) : net(`${relay}/s/${"0".repeat(32)}`);
    const r = await net(u, init);
    if (!frozen && other) was.set(url, await r.clone().text());
    return r;
  };
  onTestFinished(() => void (globalThis.fetch = net));
  await sync(tablet); await sync(phone);
  if (P.at === "nostr") {
    on(phone); K.apply(old);
    const { getPublicKey } = await import("nostr-tools/pure"), { sha256 } = await import("@noble/hashes/sha2.js"), author = getPublicKey(sha256(new Uint8Array([...S.space2(old).key, 2])));
    NET.relays.forEach((x, i) => (OLD.relays[i]!.events = new Map(x.events)));
    stale = (f) => (cur === tablet || cur === phone) && cfg()!.code === old && !f.authors!.includes(author);
    onTestFinished(() => void (stale = null));
  } else expect(was.size).toBeGreaterThan(0);
  frozen = true;
  await over(mac, phone, rest);
  await add(phone, "thief"); await sync(phone).catch(() => undefined);
  await add(tablet, "tablet late"); await sync(tablet);
  await sync(phone);
  const before = await rows(phone);
  expect(before).toContain("tablet late"); // until it has the new code: the limit that is said
  expect(await rows(tablet)).toContain("thief");
  await add(tablet, "tablet unsent");
  await follow(mac, tablet); await sync(mac);
  for (const d of [mac, tablet]) expect(await rows(d)).toEqual(["four", "one", "tablet unsent", "three", "two"]);
  const lines = (await held(tablet)).map((g) => g.text);
  expect([lines.some((l) => l.includes("thief")), lines.some((l) => l.includes("tablet late"))], JSON.stringify(lines)).toEqual([true, true]); // shown, and asked
  await take(tablet, "tablet late");
  await sync(tablet); await sync(mac);
  for (const d of [mac, tablet]) expect(await rows(d)).toEqual(["four", "one", "tablet late", "tablet unsent", "three", "two"]);
  await add(tablet, "tablet after"); await sync(tablet); await sync(phone).catch(() => undefined); await sync(mac);
  expect(await rows(phone)).not.toContain("tablet after");
  expect(await rows(mac)).toContain("tablet after");
  await readsNothing(phone, mac, old);
});

it.skipIf(place.keys)("without a list: a device that met the phone at the old place first brings nothing of it along, and is asked about what it had sent there", async () => {
  const { old, mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  await over(mac, phone, rest);
  await add(phone, "thief"); await sync(phone);
  await add(tablet, "tablet late"); await sync(tablet); await sync(phone);
  expect(await rows(phone)).toContain("tablet late"); // until it has the new code: the limit that is said
  expect(await rows(tablet)).toContain("thief");
  await add(tablet, "tablet unsent");
  await follow(mac, tablet); await sync(mac);
  for (const d of [mac, tablet]) expect(await rows(d)).toEqual(["four", "one", "tablet unsent", "three", "two"]);
  const lines = (await held(tablet)).map((g) => g.text);
  expect([lines.some((l) => l.includes("thief")), lines.some((l) => l.includes("tablet late"))], JSON.stringify(lines)).toEqual([true, true]);
  await take(tablet, "tablet late");
  await sync(tablet); await sync(mac);
  for (const d of [mac, tablet]) expect(await rows(d)).toEqual(["four", "one", "tablet late", "tablet unsent", "three", "two"]);
  await sync(phone);
  expect(await rows(phone)).not.toContain("tablet unsent");
  await readsNothing(phone, mac, old);
});

it("what is typed between the new code and the approval arrives: a changed entry, a deleted one, a new app's data", async () => {
  const { mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  await over(mac, phone, rest);
  await change(mac, (r) => r.map((x) => (x.id === "four" ? { ...x, name: "mac's" } : x))); await sync(mac);
  await follow(mac, tablet, async () => { await change(tablet, (r) => r.filter((x) => x.id !== "two").map((x) => (x.id === "one" ? { ...x, name: "renamed" } : x))); await add(tablet, "typed"); });
  for (const d of [mac, tablet, mac]) await sync(d);
  for (const d of [mac, tablet]) expect((await list(d)).map((r) => `${r.id}:${r.name}`).sort()).toEqual(["four:mac's", "one:renamed", "three:three", "typed:typed"]);
  on(tablet);
  expect([(await held(tablet)).map((g) => g.text), L.library.conflicts()]).toEqual([[], []]);
});

it.each(["utopia:syncBase", "utopia:overSort"])("the app is closed while it starts from the new place, at %s: what was typed there and never sent still arrives by itself", async (at) => {
  const { mac, phone, rest } = await start("Tablet"), tablet = rest[0]!, set = tablet.disk.set.bind(tablet.disk), del = tablet.disk.delete.bind(tablet.disk);
  await add(tablet, "tablet unsent"); await drop(tablet, "two");
  await over(mac, phone, rest);
  let cuts = 0;
  const shut = (k: string) => { if (k === at && tablet.disk.has("utopia:startOverOwn") && !cuts++) throw new Error("closed"); };
  tablet.disk.set = (k, v) => (shut(k), set(k, v)); tablet.disk.delete = (k) => (shut(k), del(k));
  await follow(mac, tablet).catch((e: Error) => expect(e.message).toBe("closed"));
  expect(cuts).toBeGreaterThan(0);
  on(tablet); await O.bringOver();
  for (const d of [mac, tablet, mac]) await sync(d);
  for (const d of [mac, tablet]) expect(await rows(d)).toEqual(["four", "one", "tablet unsent", "three"]);
  expect(tablet.disk.has("utopia:startOverOwn")).toBe(false);
});

it("a locked app opens under the new code, also on a device that never knew the old one", async () => {
  const { old, mac, phone } = await start(), made = dev("New");
  await (await opened(mac)).setLock("habits", true); await sync(mac); await sync(phone);
  await over(mac, phone, []);
  await add(mac, "mac later"); await sync(mac);
  await letIn(mac, made);
  expect(await rows(made)).toEqual(["four", "mac later", "one", "three", "two"]);
  await sync(phone).catch(() => undefined);
  await readsNothing(phone, mac, old);
});

it("the device check for the locks refused: nothing has begun, and asked again it comes over", async () => {
  const { old, mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  await (await opened(tablet)).setLock("habits", true); await sync(tablet); await sync(mac);
  await over(mac, phone, rest);
  const to = { relay: where(), code: code(mac) };
  on(tablet);
  person.yes = false;
  try { expect(await O.comeOver(to)).toBe(false); } finally { person.yes = true; }
  expect([O.startingOver(), O.overCopy(), code(tablet)]).toEqual([null, null, old]); // else "Go on" makes a third code, for this device alone
  await follow(mac, tablet);
});

it("an unsent change in a locked app is shown and asked about, not lost", async () => {
  const { mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  await (await opened(mac)).setLock("habits", true); await sync(mac); await sync(tablet);
  await add(tablet, "tablet unsent");
  await over(mac, phone, rest);
  await follow(mac, tablet);
  for (const d of [tablet, mac]) await sync(d);
  if (!(await rows(mac)).includes("tablet unsent")) { expect((await held(tablet)).length).toBeGreaterThan(0); for (const g of await held(tablet)) H.heldOps(L.library as never).take(g.id); }
  for (const d of [tablet, mac, tablet]) await sync(d);
  for (const d of [mac, tablet]) { expect(await rows(d)).toEqual(["four", "one", "tablet unsent", "three", "two"]); on(d); expect(lock.isLocked("habits")).toBe(true); }
});

it("a lock turned on on a device that wasn't online is asked about there, and then opens on the others", async () => {
  const { mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  await (await opened(tablet)).setLock("habits", true);
  await over(mac, phone, rest);
  await follow(mac, tablet);
  for (const d of [tablet, mac, tablet]) await sync(d);
  for (const d of [mac, tablet]) expect(await rows(d)).toEqual(FIRST);
  await take(tablet, "Habits: Locked"); // a locked app's cells aren't noted as unsent, so this device can't vouch for them: it asks
  for (const d of [tablet, mac, tablet]) await sync(d);
  for (const d of [mac, tablet]) { expect(await rows(d)).toEqual(FIRST); on(d); expect(lock.isLocked("habits")).toBe(true); }
});

it("pictures come along, also one that lies only in the storage; the phone opens no new one and gets no notification", async () => {
  const { old, mac, phone } = await start(), made = dev("New"), pic = async (d: Dev, i: number) => { const b = new Uint8Array([n, i, 2, 3]), f = `f-habits-${sum(b)}.png`; d.media.set(f, b); await change(d, (r) => [...r, { id: `pic ${i}`, name: `media:${f}` }]); return f; };
  const theirs = await pic(phone, 1);
  on(phone).push.remember("ExponentPushToken[phone]", "android");
  await sync(phone); await sync(mac);
  expect(on(mac).push.tokens()).toHaveLength(1);
  expect(mac.media.has(theirs)).toBe(false);
  await over(mac, phone, []);
  expect(mac.media.has(theirs), "here before the new code, so nobody can delete the only one").toBe(true);
  expect([on(mac).push.tokens(), O.overElsewhere().push]).toEqual([[], 1]);
  const mine = await pic(mac, 2);
  for (let i = 0; i < 3; i++) await sync(mac);
  await letIn(mac, made); await sync(phone).catch(() => undefined); await sync(mac);
  expect(on(mac).push.tokens()).toEqual([]);
  const { readFile } = await import("@utopia/sync/folder"), store = await pictures();
  const opens = async (d: Dev, keys: Uint8Array[], f: string) => (store ? (await Promise.all(keys.map((k) => B.fetchBlob(store, k, f).catch(() => null)))).some(Boolean) : !!(await readFile((await Z.homeStore(folder(mac.files!), code(d)))!, f).catch(() => null)));
  on(made);
  const only = store ? [B.blobKey(L.library.nearSpace()!.key)] : [];
  if (store) expect((await store.list()).filter((f) => B.BLOB.test(f)), "one copy each, the old one gone").toHaveLength(2);
  expect([await opens(made, only, theirs), await opens(made, only, mine)]).toEqual([true, true]);
  on(phone);
  expect(await opens(phone, [...K.fileSpaces(old), S.space(old).key].map(B.blobKey), mine)).toBe(false);
});

it.each([true, false])("a picture that can't be fetched is named before the old place is given up, with nothing changed; it is there again (%s), or the person goes on without it", async (back) => {
  const { mac, phone, rest } = await start("Tablet"), tablet = rest[0]!, b = new Uint8Array([n, 9, 9]), f = `f-habits-${sum(b)}.png`;
  tablet.media.set(f, b);
  await change(tablet, (r) => [...r, { id: "pic", name: `media:${f}` }]);
  await sync(tablet); await sync(mac);
  const store = await pictures(), had = store && (await store.list()).filter((x) => B.BLOB.test(x)), was = new Map<string, Uint8Array>();
  for (const x of had ?? []) { was.set(x, (await store!.readBytes(x))!); await store!.remove(x); }
  mac.files?.delete(f);
  const before = code(mac);
  O.startOver([P.keys ? idOf(tablet) : tablet.name]);
  if (P.keys) await removePhone(mac, phone);
  on(mac);
  await expect(O.takeNewCode()).rejects.toThrow(/couldn't be fetched/);
  expect([code(mac), O.startingOver()!.step, O.startingOver()!.lacks]).toEqual([before, "code", [{ app: L.library.get("habits")!.name, n: 1 }]]);
  if (back && store) for (const [x, y] of was) await store.writeBytes(x, y, "application/octet-stream");
  if (back) mac.files?.set(f, b);
  expect(await O.takeNewCode(!back)).toBe(true);
  expect([code(mac) === before, mac.media.has(f), O.startingOver()!.lacks.length]).toEqual([false, back, back ? 0 : 1]);
});

it.skipIf(place.at === "folder")("a folder used until now is refused under the new code and stays as it was; a new one works, and the phone can't read it", async () => {
  const { mac, phone } = await start(), files: Files = new Map(), said = (d: Dev) => on(d).syncFolder().then(() => "ok", (e: Error) => e.message), other = /sealed with another sync code/;
  mac.files = phone.files = files;
  expect([await said(mac), await said(phone)]).toEqual(["ok", "ok"]);
  await over(mac, phone, []);
  await add(mac, "mac later");
  const was = new Map(files);
  expect(await said(mac)).toMatch(other);
  expect(files).toEqual(was);
  mac.files = phone.files = new Map();
  expect(await said(mac)).toBe("ok");
  await add(phone, "thief");
  expect(await said(phone)).toMatch(other);
  expect(await rows(phone)).not.toContain("mac later");
  expect(await said(mac)).toBe("ok");
  expect(await rows(mac)).toEqual(["four", "mac later", "one", "three", "two"]);
});

it("cut short, it goes on: the step stays named, a code nobody has yet is made again, and nothing is gone", async () => {
  const { mac, phone, rest } = await start("Tablet", "Laptop"), [tablet, laptop] = rest as [Dev, Dev];
  const as = (d: Dev) => (P.keys ? idOf(d) : d.name);
  await add(mac, "mac unsent");
  on(mac);
  O.startOver(rest.map(as));
  O.startOver(rest.map(as)); // the app was closed and the person begins again
  if (P.keys) await removePhone(mac, phone);
  on(mac);
  offline = true;
  await O.takeNewCode().then(() => expect(P.at).toBe("folder"), () => expect(P.at).not.toBe("folder"));
  offline = false;
  const first = code(mac);
  expect(O.startingOver()!.step).toBe(P.keys ? "code" : P.at === "folder" ? "folder" : "sync");
  expect(O.giveUpOver()).toBe(false);
  if (P.keys) { expect(await O.takeNewCode()).toBe(true); expect(code(mac)).not.toBe(first); }
  else if (P.at === "folder") await newFolder(mac, new Map());
  else await sync(mac);
  on(mac);
  await expect(O.takeNewCode()).rejects.toThrow();
  await follow(mac, tablet);
  on(mac);
  expect(O.startingOver()!.missing.map((d) => d.id)).toEqual([as(laptop)]);
  O.goWithout(as(laptop));
  expect(O.startingOver()!.step).toBe(P.keys ? "paper" : "done");
  expect(await rows(laptop)).toEqual(FIRST);
  expect(await rows(tablet)).toContain("mac unsent");
});

it("a code that leads nowhere sends nothing, and the code from before is the way back; without a list a code is just taken", async () => {
  const { old, mac, rest } = await start("Tablet"), tablet = rest[0]!, wrong = `wrong-${n}-aaaa-bbbb-cccc-dddd`, plain = dev("Plain");
  await add(tablet, "tablet unsent");
  on(tablet);
  await O.comeOver({ relay: where(), code: wrong }).catch(() => undefined);
  await expect(sync(tablet)).rejects.toThrow();
  on(tablet);
  await expect(O.bringOver()).rejects.toThrow();
  if (P.at !== "folder") expect(await lies(tablet)).toEqual([]);
  on(tablet);
  expect(await O.comeOver({ relay: where(), code: old })).toBe(true);
  expect([O.startingOver(), O.overCopy()]).toEqual([null, null]);
  expect(await rows(tablet)).toContain("tablet unsent");
  on(plain);
  if (P.at === "folder") plain.files = new Map();
  expect(await O.comeOver({ relay: where(), code: `plain-${n}-aaaa-bbbb-cccc-dddd` })).toBe(true);
  expect(O.startingOver()).toBeNull();
  await sync(plain);
  expect(await rows(mac)).toEqual(FIRST);
});

/** An app locked on two devices apart is one sealed piece on each, under a key of its own: nobody can look into the other's until it is opened. */
const APART = ["both", "both, before the first sync", "both, taken off again on both", "both, taken off again on the first", "both, taken off again on the other", "the first alone", "the other alone"].flatMap((how) => [[how, "first"], [how, "other"]]);
it.each(APART)("an app two devices used apart, locked on %s, the %s one last: every entry stays when one takes the other's code", async (how, last) => {
  const phone = dev("Phone"), pad = dev("Pad"), codes = { phone: `own-a${++n}-aaaa-bbbb-cccc-dddd`, pad: `own-b${n}-aaaa-bbbb-cccc-dddd` };
  const apart = async (d: Dev, c: string, what: string, its: string) => {
    on(d).setSync({ relay: where(), code: c });
    if (P.at === "folder") d.files = new Map();
    L.library.install(parse(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
    const first = () => (P.keys ? K.turnOn(cfg(), d.name, () => L.library.sync()) : sync(d)), late = !how.endsWith("first sync");
    if (late) { await first(); on(d); }
    L.library.save("habits", { habits: [{ id: what, name: what }] });
    await tick();
    if (late) await sync(d);
    if (how.startsWith("both") || how === `${its} alone`) { await opened(d); expect(await L.library.setLock("habits", true)).not.toBe(false); await tick(); }
    await (late ? sync(d) : first());
    if (how === "both, taken off again on both" || how === `both, taken off again on ${its}`) { await opened(d); await L.library.setLock("habits", false); await tick(); await sync(d); expect(lock.isLocked("habits")).toBe(false); }
  };
  const two = [() => apart(phone, codes.phone, "waffle", "the first"), () => apart(pad, codes.pad, "pancake", "the other")];
  for (const f of last === "other" ? two : two.reverse()) await f();
  on(phone);
  expect(await O.comeOver({ relay: where(), code: codes.pad })).toBe(true);
  if (P.keys) await approved(pad, phone); else if (P.at === "folder") await newFolder(phone, pad.files!);
  await sync(phone);
  for (const g of await held(phone)) H.heldOps(L.library as never).take(g.id);
  for (const d of [phone, pad, phone, pad]) { await opened(d); await sync(d); }
  for (let i = 0; i < 5; i++) for (const d of [phone, pad]) { await rows(d); await sync(d); } // a lock-off that lost sends the key and its mark once more, and the first look at what was put together leaves a mark: a few rounds, then no more, however often it is opened
  // the whole store; a question's text about a locked app is sealed anew in the device's own file at each save (`o`, and `n`, what is known of it), so of those the stamp
  const at = () => [phone, pad].map((d) => JSON.stringify(JSON.parse(d.disk.get("utopia:crdt")!), (k, v) => (Array.isArray(v) && typeof v[1] === "string" && (k === "n" || String(v[0]).startsWith('{"$clash"')) ? v[1] : v))), was = at();
  for (const d of [phone, pad, phone, pad]) { await rows(d); await sync(d); }
  const got: unknown[] = [];
  for (const d of [phone, pad]) got.push([(await rows(d)).join(), L.library.conflicts().length, H.heldView().length, lock.isLocked("habits")]);
  const locked = !how.startsWith("both, taken off again on both");
  expect(got).toEqual([["pancake,waffle", 0, 0, locked], ["pancake,waffle", 0, 0, locked]]);
  expect(at(), "comes to rest").toEqual(was);
});

/** One history: whoever turned the lock off had that very sealed version. An old copy of it, taken by hand, is no reason to lock the app again; what was typed under the lock meanwhile is. */
it.each(["nothing", "an entry under the lock", "its lock off and on again"])("a lock turned off before a device comes over stays off when its old sealed version is taken, unless something was done there since: %s", async (done) => {
  const typed = done === "an entry under the lock", again = done === "its lock off and on again";
  const { mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
  await (await opened(mac)).setLock("habits", true); await sync(mac); await sync(tablet);
  if (typed) await add(tablet, "tablet unsent");
  await opened(mac); await L.library.setLock("habits", false); await tick(); await sync(mac);
  await add(mac, "mac later"); await sync(mac);
  if (again) for (const to of [false, true]) { await opened(tablet); await L.library.setLock("habits", to); await tick(); } // after the Mac's, which this one hasn't heard of
  await over(mac, phone, rest);
  await follow(mac, tablet);
  for (const d of [tablet, mac, tablet]) await sync(d);
  if (done === "nothing") expect((on(tablet), L.library.inbox().filter((x) => x.title.startsWith("Changes held back")))).toEqual([]);
  for (const d of [mac, tablet]) { on(d); expect(lock.isLocked("habits"), `on the ${d.name}, before anything is taken`).toBe(again); }
  const groups = await held(tablet);
  for (const g of groups) H.heldOps(L.library as never).take(g.id);
  for (const d of [tablet, mac, tablet, mac]) { await opened(d); await sync(d); }
  const want = ["four", "mac later", "one", ...(typed ? ["tablet unsent"] : []), "three", "two"], got: unknown[] = [];
  for (const d of [mac, tablet]) got.push([await rows(d), L.library.conflicts().filter((c) => !c.done).length, H.heldView().length, lock.isLocked("habits")]);
  expect(got).toEqual([[want, 0, 0, typed || again], [want, 0, 0, typed || again]]);
});

it.each([["before", true], ["after", false]])("only the other device's code is taken, the app locked on both %s the first sync and never opened, an app without a lock beside it: what was here waits on Devices, and stays there until it is taken", async (_, early) => {
  const phone = dev("Phone"), pad = dev("Pad"), codes = [`own-a${++n}-aaaa-bbbb-cccc-dddd`, `own-b${n}-aaaa-bbbb-cccc-dddd`] as const;
  for (const [d, c, what] of [[phone, codes[0], "waffle"], [pad, codes[1], "pancake"]] as const) {
    on(d).setSync({ relay: where(), code: c });
    if (P.at === "folder") d.files = new Map();
    L.library.install(parse(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
    const first = () => (P.keys ? K.turnOn(cfg(), d.name, () => L.library.sync()) : sync(d));
    if (!early) { await first(); on(d); }
    L.library.install(parse(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))));
    L.library.save("notes", { notes: [{ id: `${what} open`, text: what }] });
    L.library.save("habits", { habits: [{ id: what, name: what }] }); await tick();
    expect(await L.library.setLock("habits", true)).not.toBe(false); await tick();
    await (early ? first() : sync(d)); await sync(d);
  }
  on(phone);
  expect(await O.comeOver({ relay: where(), code: codes[1] })).toBe(true); // as Sync now does (storage.ts `relaySync`), which then goes on with `bringOver`
  if (P.keys) await approved(pad, phone); else if (P.at === "folder") await newFolder(phone, pad.files!); else await O.bringOver();
  const open = (d: Dev) => (on(d), ((L.library.data("notes")?.notes ?? []) as { id: string }[]).map((x) => x.id).sort());
  const waits = () => { on(phone); const ops = H.heldOps(L.library as never); return H.heldView().flatMap((v) => v.groups).flatMap((g) => ops.inside(g.id).map((x) => x.line)); };
  for (let i = 0; i < 3; i++) { expect(waits()).toContain("Habits: Locked"); expect(waits().join()).toContain("waffle open"); await sync(pad); await sync(phone); }
  expect(await rows(phone)).toEqual(["pancake"]);
  const said = (d: Dev) => (on(d), L.library.inbox().filter((x) => x.title.startsWith("Changes held back")));
  expect(said(phone)).toMatchObject([{ title: "Changes held back: Habits", body: expect.stringContaining("Settings › Devices") }]); // once, however often it syncs
  expect(JSON.stringify(said(phone))).not.toMatch(/waffle|\$sealed/);
  expect(said(pad)).toEqual([]);
  expect(waits()).toContain("Habits: Locked"); // opening the app doesn't end it either
  for (const g of await held(phone)) H.heldOps(L.library as never).take(g.id);
  for (const d of [phone, pad, phone, pad]) { await opened(d); await sync(d); }
  for (const d of [phone, pad]) expect([await rows(d), open(d), H.heldView().length, said(d)]).toEqual([["pancake", "waffle"], ["pancake open", "waffle open"], 0, []]); // the notice goes with what it says
});
it("the notice names a locked app only while something of that app waits, not for another app's changes", async () => {
  const { mac } = await start(), said = () => (on(mac), L.library.inbox().filter((x) => x.key === "heldChanges").map((x) => x.title));
  const C = await import("@utopia/runtime/session/crdt"), s = C.load(JSON.parse(JSON.stringify((on(mac).nearWire() as { crdt: unknown }).crdt)) as never), at = getHlcFunctions("lost-phone", () => Date.now() + 1000)[0];
  const hold = (app: string, v: object, how: "" | "half") => H.keepBack(s, [[{ j: [{ '["data"]': [{ [app]: [JSON.stringify(v), at()] }] }] }], [{}], 1], undefined, undefined, how);
  hold("habits", lock.sealWith("habits", new Uint8Array(32).fill(9), { $times: 1, data: { habits: [] }, t: {}, seen: {} }), "");
  hold("notes", { notes: [{ id: "x", text: "x" }] }, "half");
  L.library.note({ app: "utopia", key: "heldChanges", title: "Changes held back: Habits", body: H.heldText() });
  await sync(mac);
  expect([said(), H.heldApps().sort(), H.heldApps(true)]).toEqual([["Changes held back: Habits"], ["habits", "notes"], ["habits"]]);
  H.dropHeld(H.heldGroups().find((g) => !g.half)!.id);
  await sync(mac);
  expect([said(), H.heldApps()]).toEqual([[], ["notes"]]);
});
it.each(["phone", "pad"])("an app locked on one device, the %s having just installed it: nothing is lost, and no question shows the sealed text", async (empty) => {
  const phone = dev("Phone"), pad = dev("Pad"), codes = [`own-a${++n}-aaaa-bbbb-cccc-dddd`, `own-b${n}-aaaa-bbbb-cccc-dddd`] as const;
  for (const [d, c, bare] of [[phone, codes[0], empty === "phone"], [pad, codes[1], empty === "pad"]] as const) {
    on(d).setSync({ relay: where(), code: c });
    if (P.at === "folder") d.files = new Map();
    L.library.install(parse(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
    await (P.keys ? K.turnOn(cfg(), d.name, () => L.library.sync()) : sync(d));
    if (bare) continue;
    await opened(d); L.library.save("habits", { habits: [{ id: "waffle", name: "waffle" }] }); await tick();
    expect(await L.library.setLock("habits", true)).not.toBe(false); await tick(); await sync(d);
  }
  on(phone);
  expect(await O.comeOver({ relay: where(), code: codes[1] })).toBe(true);
  if (P.keys) await approved(pad, phone); else if (P.at === "folder") await newFolder(phone, pad.files!);
  const asked: string[] = [], look = (d: Dev) => { on(d); asked.push(...L.library.conflicts().map((c) => JSON.stringify(c))); };
  await sync(phone); look(phone);
  for (const g of await held(phone)) { H.heldOps(L.library as never).take(g.id); look(phone); }
  for (const d of [phone, pad, phone, pad]) { await sync(d); look(d); await opened(d); look(d); await sync(d); }
  const got: unknown[] = [];
  for (const d of [phone, pad]) got.push([(await rows(d)).includes("waffle"), L.library.conflicts().filter((c) => !c.done).length, H.heldView().length, lock.isLocked("habits")]);
  expect(asked.filter((x) => x.includes("$sealed"))).toEqual([]);
  expect(got).toEqual([[true, 0, 0, true], [true, 0, 0, true]]);
});
/** Nobody here can look into it, and it would shut the app or wait in it for good. */
it.each([[true], [false]])("a locked app's change whose key isn't here isn't taken: it stays held, and the app goes on as it was; locked here: %s", async (locked) => {
  const { mac } = await start();
  if (locked) { await (await opened(mac)).setLock("habits", true); await sync(mac); }
  await opened(mac);
  const mine = JSON.parse(JSON.stringify((L.library.nearWire() as { crdt: unknown }).crdt)), other = lock.sealWith("habits", new Uint8Array(32).fill(9), { $times: 1, data: { habits: [{ id: "x", name: "x" }] }, t: {}, seen: {} });
  const C = await import("@utopia/runtime/session/crdt"), s = C.load(mine as never), its = getHlcFunctions("lost-phone", () => Date.now() + 1000)[0]();
  H.keepBack(s, [[{ j: [{ '["data"]': [{ habits: [JSON.stringify(other), its] }] }] }], [{}], 1]);
  const [g] = H.heldGroups(), ops = H.heldOps(L.library as never), before = mac.disk.get("utopia:crdt");
  expect(ops.inside(g!.id).map((x) => x.line)).toEqual(["Habits: Locked"]);
  expect(() => ops.take(g!.id)).toThrow(/doesn't have its key/);
  expect(H.heldGroups()).toHaveLength(1);
  expect(mac.disk.get("utopia:crdt")).toBe(before);
  await sync(mac);
  expect(H.heldGroups()).toHaveLength(1);
  expect(await rows(mac)).toEqual(FIRST);
  expect(lock.isLocked("habits")).toBe(locked);
  if (locked) { await opened(mac); await L.library.setLock("habits", false); expect(lock.isLocked("habits")).toBe(false); }
  await add(mac, "after"); await sync(mac);
  expect(await rows(mac)).toContain("after");
});

it("without a copy nothing starts: a full disk changes nothing, and it can be given up", async () => {
  const { old, mac } = await start(), set = mac.disk.set.bind(mac.disk);
  mac.disk.set = (k, v) => { if (k === "utopia:startOverCopy") throw new Error("full"); return set(k, v); };
  on(mac);
  expect(() => O.startOver([])).toThrow();
  expect(O.startingOver()!.step).toBe("copy");
  await expect(O.takeNewCode()).rejects.toThrow();
  expect(code(mac)).toBe(old);
  expect([O.giveUpOver(), O.startingOver()]).toEqual([true, null]);
});
});

describe("a Google account: the lost phone is still signed in", () => {
  beforeAll(() => { P = google; offline = false; G.files.splice(0); });
  const HARMED = /gone, older or damaged. Nothing here was lost/, file = () => G.files.filter((f) => !f.trashed && f.name.startsWith("utopia-sync-")).at(-1)!;
  it.each(["deletes the new file", "puts an older one back", "writes rubbish over it", "writes one of its own"])("%s: the devices say so and keep everything, and another new code goes on", async (how) => {
    G.files.splice(0);
    const { mac, phone, rest } = await start("Tablet"), tablet = rest[0]!;
    await over(mac, phone, rest); await follow(mac, tablet); await sync(mac);
    const at = file(), was = at.body;
    await add(mac, "mac later"); await sync(mac); await sync(tablet);
    if (how.startsWith("deletes")) at.trashed = true;
    else if (how.startsWith("puts")) at.body = was;
    else if (how.startsWith("writes rubbish")) at.body = "{";
    else { on(phone); at.body = JSON.stringify({ rev: 999, h: "", blob: S.seal(S.space2(code(phone)).key, { v: 5, crdt: [[{}, {}], 1] }, S.space2(code(phone)).id, 999, true) }); }
    await add(mac, "mac unsent"); await add(tablet, "tablet unsent");
    for (const d of [mac, tablet]) { await expect(sync(d)).rejects.toThrow(HARMED); await expect(sync(d)).rejects.toThrow(HARMED); }
    expect(await rows(mac)).toEqual(["four", "mac later", "mac unsent", "one", "three", "two"]);
    expect(await rows(tablet)).toEqual(["four", "mac later", "one", "tablet unsent", "three", "two"]);
    on(mac); expect(O.finishOver()).toBe(true);
    on(tablet); expect(O.finishOver()).toBe(true);
    await over(mac, phone, rest); await follow(mac, tablet); await sync(mac);
    for (const d of [mac, tablet]) expect(await rows(d)).toEqual(["four", "mac later", "mac unsent", "one", "tablet unsent", "three", "two"]);
  });
  it("the file from before 2.8.8 stays in use for its code, and its code's passkey copy goes with starting over", async () => {
    G.files.splice(0);
    const { old, mac, phone } = await start();
    const before = `before-${n}-aaaa-bbbb-cccc-dddd`, x = S.space2(before), io = (await W.googleIo())!, f = await io.get(), had = dev("Had"); // as 2.8.7 left it: one fixed name
    G.files.push({ ...file(), id: "had", name: "utopia-sync.json", body: JSON.stringify({ rev: 7, h: "", blob: S.seal(x.key, S.open(S.space2(old).key, f.blob!, S.space2(old).id, f.rev), x.id, 7, true) }) });
    on(had).setSync({ relay: "google", code: before }); await sync(had);
    expect(await rows(had)).toEqual(FIRST);
    await add(had, "had later"); await sync(had);
    expect(G.files.filter((y) => y.name.startsWith("utopia-sync")).length, "no second file for it").toBe(2);
    expect(JSON.parse(G.files.find((y) => y.id === "had")!.body).rev).toBeGreaterThan(7);
    on(mac); expect(await W.lockWithPasskey(old)).toBe(true);
    on(phone); expect(await W.unlockWithPasskey()).toBe(old);
    await over(mac, phone, []);
    on(mac); await expect(W.lockWithPasskey(code(mac))).rejects.toThrow(/write the code down/);
    on(phone); expect([await W.googleKeys(), await W.unlockWithPasskey()]).toEqual([[], null]);
    expect(await W.googleOpens(old)).toBe(true); // the old file is still there and readable
  });
});
