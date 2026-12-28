// @no-shell
// A folder round that stops after some of its writes, and a readable file changed by hand: what another device has typed and not sent yet stands or is asked about, and so does the other text.
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), secretsReady: async () => undefined }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-linking", "expo-media-library/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-local-authentication", "expo-location", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));
type Phone = { disk: Map<string, string>; files?: Map<string, string>; off: number; lib: any; /** how many more writes its folder takes */ writes?: number; /** its storage takes no more from the first write of a round on */ full?: boolean };
const wrote: string[] = [];
// Whose turn it is goes with the work itself: what a device still does after its turn reaches its own storage, never the next one's.
const turn = new AsyncLocalStorage<Phone>(), mine = () => { const d = turn.getStore(); if (!d) throw new Error("nobody's turn"); return d; }, files = () => mine().files!;
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => (turn.getStore()?.files ? { name: "mem", list: async () => [...files().keys()], read: async (n: string) => files().get(n) ?? null, write: async (n: string, t: string) => { const p = mine(); if (p.writes === 0) throw new Error("the folder went away"); if (p.writes !== undefined) p.writes--; files().set(n, t); wrote.push(n); }, readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void files().delete(n), url: async (n: string) => n } : null) }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mine().disk.get(k) ?? null, setItem: (k: string, v: string) => { if (mine().full && wrote.length) throw new DOMException("full", "QuotaExceededError"); mine().disk.set(k, String(v)); }, removeItem: (k: string) => void mine().disk.delete(k), key: (i: number) => [...mine().disk.keys()][i] ?? null, get length() { return mine().disk.size; } } });
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_000_000 }));
afterEach(() => void vi.useRealTimers());

const APP = "audio-loop", MIN = 60e3, H = 60 * MIN, copies: string[] = [];
let relay = "", server: { close(): void } | undefined, lives = 0, old: { dir: string; done(): void } | undefined;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-word-")); process.env.RELAY_RATE = "1000000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  (r as import("node:http").Server).keepAliveTimeout = 0;
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok)); relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
  if (process.env.OLD) old = { dir: process.env.OLD, done: () => copies.forEach((f) => rmSync(f)) };
}, 120_000);
afterAll(() => { server?.close(); old?.done(); });
/** A start of the app on this storage: its own copy of everything in memory. */
const load = async () => {
  if (!old) { vi.resetModules(); return (await import("@utopia/device/device")).library; }
  const f = join(old.dir, `copy-${copies.length}.mjs`); copyFileSync(join(old.dir, "a.mjs"), f); copies.push(f);
  return ((await import(/* @vite-ignore */ f)) as any).library;
};
const start = (disk: Map<string, string>, shared: Map<string, string> | undefined, off = 0, lib?: unknown) => { const p: Phone = { disk, files: shared, off, lib: null }; return turn.run(p, async () => { p.lib = lib ?? await load(); p.lib.syncSoon = () => undefined; return p; }); };
type Row = { id: string; name: string };
const text = (x: unknown): string => JSON.stringify(((x as { sounds?: Row[] })?.sounds ?? []).map((r) => `${r.id}=${r.name}`));
type Make = { devices: 2 | 3; restart?: boolean; /** the files in the folder stay sealed, as they are by default */ sealed?: boolean; /** what each device runs until it is started again */ begun?: unknown[] };
async function world({ devices, restart, sealed, begun }: Make) {
  const shared = new Map<string, string>(), code = `cut round apple river stone ${++lives}`, log: string[] = [];
  let clock = 1_700_000_000_000 + lives * 30 * 864e5;
  const as = (p: Phone, name: string, ...a: unknown[]) => { vi.setSystemTime(clock + p.off); return turn.run(p, () => p.lib[name](...a)); };
  const rows = (p: Phone) => (as(p, "data", APP)?.sounds ?? []) as Row[], save = (p: Phone, sounds: Row[]) => { as(p, "save", APP, { ...as(p, "data", APP), sounds }); clock += 1000; };
  const all: Phone[] = []; for (let i = 0; i < devices; i++) { const p = await start(new Map(sealed ? [] : [["utopia:storePlain", "1"]]), shared, 0, begun?.[i]); as(p, "setSync", { relay: "folder-only", code }); all.push(p); } // storePlain: the files as they are, so a test can read and change them
  const file = () => [...shared.keys()].find((n) => n.endsWith(".data.json") && n.includes(APP))!, read = (n: string) => { try { return JSON.parse(shared.get(n) ?? "null") as any; } catch { return null; } }; // null: sealed
  const say = (what: string) => log.push(`${what.padEnd(26)} ${all.map((p, i) => `${"abc"[i]}: ${text(as(p, "data", APP))} asks ${as(p, "conflicts").length}`).join(" | ")} | file ${text(read(file()))}`);
  const type = (p: Phone, name: string, id = "s1") => save(p, rows(p).map((r) => (r.id === id ? { ...r, name } : r)));
  const sync = async (p: Phone, writes?: number) => { p.writes = writes; wrote.length = 0; let e = ""; await as(p, "syncFolder").catch((x: Error) => { e = x.message; }); p.writes = undefined; clock += 1000; const i = all.indexOf(p); if (restart) all[i] = await start(p.disk, shared, p.off); return { wrote: [...wrote], e }; };
  const row = (id: string, name: string) => ({ id, name, uri: "x", times: 1, on: true });
  as(all[0]!, "install", parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); save(all[0]!, [row("s1", "seed"), row("s2", "other")]);
  for (let i = 0; i < 2; i++) for (let k = 0; k < devices; k++) await sync(all[k]!);
  expect(all.map((p) => text(as(p, "data", APP))), "it is everywhere").toEqual(all.map(() => '["s1=seed","s2=other"]')); expect(all.flatMap((p) => as(p, "conflicts")), "nothing to ask at the start").toEqual([]);
  return { all, as, rows, save, type, sync, say, log, shared, file, read, again: async (i: number) => { const p = all[i]!; all[i] = await start(p.disk, shared, p.off); }, tick: (ms: number) => void (clock += ms) };
}
it("trace: two devices change one text, the second one's round stops right after its first write", async () => {
  const w = await world({ devices: 2 }), { all, type, sync, say, log } = w; say("start");
  type(all[0]!, "MINE"); w.tick(5000); type(all[1]!, "THEIRS"); say("both typed");
  const cut = await sync(all[1]!, 1); log.push(`b wrote ${cut.wrote.join()} then: ${cut.e}`); say("b's round cut");
  w.tick(5000); const r = await sync(all[0]!); log.push(`a wrote ${r.wrote.join()} ${r.e}`); say("a's round");
  log.push(`a's questions ${JSON.stringify(w.as(all[0]!, "conflicts"))}`, `its store: ${(all[0]!.disk.get("utopia:crdt") ?? "").match(/.{0,30}(MINE|THEIRS).{0,60}/g)?.join(" ... ")}`);
  for (let i = 0; i < 3; i++) for (const k of [1, 0]) await sync(all[k]!);
  say("END"); process.stderr.write(`TRACE\n${log.join("\n")}\n`);
  for (const p of all) { const seen = JSON.stringify([w.rows(p), w.as(p, "conflicts")]); expect([seen.includes("MINE"), seen.includes("THEIRS")], log.join("\n")).toEqual([true, true]); }
}, 90_000);
type World = Awaited<ReturnType<typeof world>>;
const names = (x: unknown) => ["OWN1", "OWN2", "OWN3", "MINE", "THEIRS", "HAND"].filter((n) => JSON.stringify(x).includes(n));
const run = async (make: Omit<Make, "devices">, steps: (w: World) => Promise<void>) => {
  const w = await world({ devices: 2, ...make }); await steps(w);
  for (let i = 0; i < 3; i++) for (const k of [1, 0]) await w.sync(w.all[k]!);
  w.say("END"); process.stderr.write(`CASE ${expect.getState().currentTestName}\n${w.log.join("\n")}\n`);
  return w.all.map((p) => ({ shown: names(w.rows(p)), asked: names(w.as(p, "conflicts")) }));
};
const hand = (w: World, name: string) => { const f = w.file(), v = w.read(f); expect(v.sounds[0].id).toBe("s1"); v.sounds[0].name = name; w.shared.set(f, JSON.stringify(v)); };
/** The second device's round breaks off after its first write: the readable file, before the merge's file. */
const cut = async (w: World) => { const c = await w.sync(w.all[1]!, 1); expect(c.wrote, c.e).toEqual([w.file()]); w.tick(5000); w.say("round cut"); };
const own = (w: World, name: string) => { w.type(w.all[1]!, name); w.say(`typed ${name}`); };
const both = (ends: { shown: string[]; asked: string[] }[], ...all: string[]) => { for (const d of ends) expect([...d.shown, ...d.asked]).toEqual(expect.arrayContaining(all)); };
const only = (name: string) => [{ shown: [name], asked: [] }, { shown: [name], asked: [] }];
const HOW = [{}, { restart: true }, { sealed: true }, { sealed: true, restart: true }].map((make) => [`${"sealed" in make ? "sealed" : "readable"}${"restart" in make ? ", started again after every round" : ""}`, make] as const);

it.each(HOW)("a device's own round is cut, then it types on: the later text stands and nobody is asked (%s)", async (_, make) => {
  expect(await run(make, async (w) => { own(w, "OWN1"); await cut(w); own(w, "OWN2"); await w.sync(w.all[1]!); w.say("own round"); })).toEqual(only("OWN2"));
}, 90_000);
it.each(HOW)("two own rounds in a row are cut: the last text stands and nobody is asked (%s)", async (_, make) => {
  expect(await run(make, async (w) => { own(w, "OWN1"); await cut(w); own(w, "OWN2"); await cut(w); own(w, "OWN3"); })).toEqual(only("OWN3"));
}, 90_000);
it.each(HOW)("an own round is cut with the storage full: the later text is there, asked about at most (%s)", async (_, make) => {
  both(await run(make, async (w) => { own(w, "OWN1"); const p = w.all[1]!; p.full = true; await cut(w); p.full = w.all[1]!.full = false; own(w, "OWN2"); }), "OWN2");
}, 90_000);
it.each(HOW)("another device reads what a cut round left before the first one is back: its later text is there (%s)", async (_, make) => {
  both(await run(make, async (w) => { own(w, "OWN1"); await cut(w); own(w, "OWN2"); await w.sync(w.all[0]!); w.say("a's round"); }), "OWN2");
}, 90_000);
it.each(HOW.slice(0, 2))("a file changed by hand, with another text not sent yet: both are there (%s)", async (_, make) => {
  both(await run(make, async (w) => { w.type(w.all[0]!, "MINE"); hand(w, "HAND"); w.say("by hand"); await w.sync(w.all[0]!); w.say("a's round"); }), "MINE", "HAND");
}, 90_000);
it.each(HOW.slice(0, 2))("a file changed by hand, nothing typed: it is taken in and nobody is asked (%s)", async (_, make) => {
  expect(await run(make, async (w) => { hand(w, "HAND"); await w.sync(w.all[0]!); })).toEqual(only("HAND"));
}, 90_000);
it.each(HOW.slice(0, 2))("a round that read a change made by hand is cut, then its device types on: both are there (%s)", async (_, make) => {
  both(await run(make, async (w) => { hand(w, "HAND"); w.type(w.all[1]!, "OWN1", "s2"); const c = await w.sync(w.all[1]!, 1); expect(c.wrote).toEqual([w.file()]); own(w, "OWN2"); }), "HAND", "OWN2");
}, 90_000);
it.each(HOW.slice(0, 2))("a round that read a change made by hand over an own text is cut, then its device types on: both are there (%s)", async (_, make) => {
  both(await run(make, async (w) => { own(w, "OWN1"); hand(w, "HAND"); await w.sync(w.all[1]!, 1); own(w, "OWN2"); }), "HAND", "OWN2");
}, 90_000);
it.each(HOW)("the merge's file is lost while a text here isn't sent and the file has another: both are there (%s)", async (_, make) => {
  both(await run(make, async (w) => {
    w.type(w.all[0]!, "MINE"); own(w, "THEIRS"); await cut(w); expect(w.shared.delete("utopia.crdt.json")).toBe(true);
    for (let i = 0; i < 4; i++) { await w.sync(w.all[0]!); w.tick(6 * MIN); } // it waits for the file first
    w.say("a's round");
  }), "MINE", "THEIRS");
}, 180_000);
it.each([["readable", {}], ["sealed", { sealed: true }]] as const)("the last round before the update from 2.8.9 was cut: the later text is there, and the other device's (%s)", async (_, make) => {
  const { libs, done } = await (await import("./support/released")).library289("a", "b");
  try {
    both(await run({ ...make, begun: libs.map((l) => l.library) }, async (w) => {
      expect(w.all.map((p) => p.lib)).toEqual(libs.map((l) => l.library)); own(w, "OWN1"); await cut(w); await w.again(1); await w.again(0); own(w, "OWN2"); w.type(w.all[0]!, "MINE"); await w.sync(w.all[0]!); w.say("a's round");
    }), "OWN2", "MINE");
  } finally { done(); }
}, 180_000);
