// @no-shell
// Own sync, no share. A device's own word about its newest edit ("others have this") against an edit it makes after it was put back from an older image of itself, or with its clock behind: that edit stands or is asked about, and its words are found on every device.
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), secretsReady: async () => undefined }));
type Phone = { disk: Map<string, string>; files?: Map<string, string>; off: number; lib: any };
// Whose turn it is goes with the work itself: what a device still does after its turn reaches its own storage, never the next one's.
const turn = new AsyncLocalStorage<Phone>(), mine = () => { const d = turn.getStore(); if (!d) throw new Error("nobody's turn"); return d; }, files = () => mine().files!;
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => (turn.getStore()?.files ? { name: "mem", list: async () => [...files().keys()], read: async (n: string) => files().get(n) ?? null, write: async (n: string, t: string) => void files().set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void files().delete(n), url: async (n: string) => n } : null) }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mine().disk.get(k) ?? null, setItem: (k: string, v: string) => void mine().disk.set(k, String(v)), removeItem: (k: string) => void mine().disk.delete(k), key: (i: number) => [...mine().disk.keys()][i] ?? null, get length() { return mine().disk.size; } } });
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
const start = (disk: Map<string, string>, shared: Map<string, string> | undefined, off = 0) => { const p: Phone = { disk, files: shared, off, lib: null }; return turn.run(p, async () => { p.lib = await load(); p.lib.syncSoon = () => undefined; return p; }); };
type Row = { id: string; name: string };
type How = { road: "relay" | "folder"; behind: number; image: boolean; third: boolean; edit: "over its own newer text" | "over another's newer text" | "a new entry"; first: "edit" | "round" };
async function live(h: How) {
  const shared = h.road === "folder" ? new Map<string, string>() : undefined, code = `own word apple river stone ${++lives}`, log: string[] = [];
  let clock = 1_700_000_000_000 + lives * 30 * 864e5;
  const as = (p: Phone, name: string, ...a: unknown[]) => { vi.setSystemTime(clock + p.off); return turn.run(p, () => p.lib[name](...a)); };
  const rows = (p: Phone) => (as(p, "data", APP)?.sounds ?? []) as Row[], save = (p: Phone, sounds: Row[]) => { as(p, "save", APP, { ...as(p, "data", APP), sounds }); clock += 1000; };
  const sync = async (...ps: Phone[]) => { for (const p of ps) { await as(p, h.road === "relay" ? "sync" : "syncFolder"); clock += 1000; } };
  const row = (id: string, name: string) => ({ id, name, uri: "x", times: 1, on: true }), text = (p: Phone, name: string) => save(p, rows(p).map((r) => (r.id === "s1" ? { ...r, name } : r)));
  const all: Phone[] = []; for (let i = 0; i < (h.third ? 3 : 2); i++) { const p = await start(new Map(), shared); as(p, "setSync", { relay: h.road === "relay" ? relay : "folder-only", code }); all.push(p); }
  let [a] = all as [Phone]; const b = all[1]!;
  const say = (what: string) => log.push(`${what.padEnd(16)} ${all.map((p, i) => `${"abc"[i]}: ${rows(p).map((r) => `${r.id}=${r.name}`).join(" ")} (${as(p, "conflicts").length})`).join(" | ")}`);
  as(a, "install", parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); save(a, [row("s1", "seed"), row("s2", "other")]);
  await sync(...all, ...all); expect(all.map((p) => rows(p).length), "it is everywhere").toEqual(all.map(() => 2)); expect(all.flatMap((p) => as(p, "conflicts")), "nothing to ask at the start").toEqual([]);
  clock += H; text(a, "early"); await sync(...all); await sync(a);
  const image = new Map(a.disk); clock += H;
  if (h.edit === "over another's newer text") { text(b, "theirs"); await sync(b, a, b); text(a, "own"); await sync(a); if (h.third) await sync(b); } // the device knows it, then changes it, and forgets both with an image
  else { text(a, "own"); await sync(a); await sync(b); await sync(a); }
  say("before");
  clock += 10 * MIN; all[0] = a = await start(h.image ? image : a.disk, shared, -h.behind);
  if (h.first === "round") await sync(a);
  if (h.edit === "a new entry") save(a, [...rows(a), row("n1", "NEW")]); else text(a, "NEW");
  say("edited"); expect(rows(a).map((r) => r.name)).toContain("NEW");
  for (let i = 0; i < 3; i++) { await sync(a, ...all.slice(1)); if (!i) say("first rounds"); }
  a.off = 0; clock += 72 * H; for (let i = 0; i < 3; i++) await sync(...all);
  say("END");
  const found = all.map((p) => rows(p).some((r) => r.name === "NEW") || as(p, "conflicts").some((c: { done?: boolean }) => !c.done && JSON.stringify(c).includes("NEW")));
  return { found, stands: all.map((p) => rows(p).some((r) => r.name === "NEW")), same: new Set(all.map((p) => JSON.stringify(rows(p).map((r) => [r.id, r.name]).sort()))).size === 1, log };
}
const HOWS: How[] = (["relay", "folder"] as const).flatMap((road) => [4 * MIN, 3 * H, 48 * H].flatMap((behind) => [true, false].flatMap((image) => [false, true].flatMap((third) => (["over its own newer text", "over another's newer text", "a new entry"] as const).flatMap((edit) => (["edit", "round"] as const).map((first) => ({ road, behind, image, third, edit, first })))))));
it.each(HOWS.map((h) => [`${h.road}, clock ${h.behind / MIN} min behind, ${h.image ? "put back from an older image" : "no image"}, ${h.third ? 3 : 2} devices, ${h.edit}, ${h.first} first`, h] as const))("%s", async (name, h) => {
  const x = await live(h);
  if (process.env.OUT) appendFileSync(process.env.OUT, `${JSON.stringify({ name, found: x.found, stands: x.stands, same: x.same, log: x.log })}\n`);
  expect({ found: x.found, same: x.same }, x.log.join("\n")).toEqual({ found: x.found.map(() => true), same: true });
}, 90_000);
