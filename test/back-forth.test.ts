// One value going back and forth (a text, a tick, an entry deleted and restored, the app removed and put back) between two or three devices, rounds in any order and one inside another.
// Owed: in the end every device holds what was typed last, or its person is asked. A history comes from its seed alone: SEEDS=12,40 runs those, FROM and N a range.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { quickPrimitives } from "./helpers/quickPrimitives";
const shared = vi.hoisted(() => ({ folder: null as null | (() => unknown) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), secretsReady: async () => undefined }));
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => shared.folder?.() ?? null }));
quickPrimitives();
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_000_000 }));
afterEach(() => void vi.useRealTimers());

const folder = (files: Record<string, string>) => { const at = async <T,>(f: () => T) => { await stop(); return f(); }; return { name: "mem", list: () => at(() => Object.keys(files)), read: (n: string) => at(() => files[n] ?? null), write: (n: string, t: string) => at(() => void (files[n] = t)), readBytes: async () => null, writeBytes: async () => undefined, remove: (n: string) => at(() => void delete files[n]), url: async (n: string) => n }; };
let relay = "", server: { close(): void } | undefined, lives = 0;
/** The next thing asked of the relay or the folder gets no answer until `go`. */
let held: { wait: Promise<void>; go: () => void; caught?: () => void } | undefined;
const stop = async () => { const h = held; if (!h) return; held = undefined; h.caught!(); await h.wait; };
const net = globalThis.fetch;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-back-")); process.env.RELAY_RATE = "1000000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  (r as import("node:http").Server).keepAliveTimeout = 0;
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok)); relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
  globalThis.fetch = (async (u: string, o?: RequestInit) => { const x = await net(u, o); await stop(); return x; }) as typeof fetch;
});
afterAll(() => { globalThis.fetch = net; server?.close(); });
// Whose turn it is goes with the work itself: what a device still does after its turn reaches its own storage, never the next one's.
const turn = new AsyncLocalStorage<Map<string, string>>(), mine = () => { const d = turn.getStore(); if (!d) throw new Error("nobody's turn"); return d; };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mine().get(k) ?? null, setItem: (k: string, v: string) => void mine().set(k, String(v)), removeItem: (k: string) => void mine().delete(k), key: (i: number) => [...mine().keys()][i] ?? null, get length() { return mine().size; } } });
const open = (disk: Map<string, string>) => turn.run(disk, async () => {
  vi.resetModules();
  const { library: real } = await import("@utopia/device/device"), { shareText } = await import("@utopia/runtime/session/shared");
  vi.spyOn(real, "syncSoon").mockImplementation(() => undefined as never);
  const library = new Proxy(real, { get: (l, k) => { const v = Reflect.get(l, k) as unknown; return typeof v === "function" ? (...x: unknown[]) => turn.run(disk, () => v.apply(l, x)) : v; } }); // each call as that device
  return { library, shareText, disk };
});

const APP = "audio-loop";
type Dev = Awaited<ReturnType<typeof open>>;
type Row = { id: string; name: string; on: boolean };
type Step = [what: "text" | "tick" | "row" | "app" | "own" | "share", dev: string] | ["inside", dev: string, Step[]];
const SETUPS = ["relay", "folder", "relay+share", "folder+share"] as const;
type Setup = (typeof SETUPS)[number];
const rnd = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
/** The history of a seed: which set-up, how many devices, and the steps. */
function history(seed: number): { by: Setup; names: string; steps: Step[] } {
  const r = rnd(seed), pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!, by = SETUPS[seed % 4]!, names = r() < 0.5 ? "ab" : "abc", share = by.endsWith("share");
  const kind = pick(["text", "tick", "row", ...(share ? [] : ["app"])] as ("text" | "tick" | "row" | "app")[]); // one value: the same thing again and again
  const round = (d: string): Step => [share && r() < 0.6 ? "share" : "own", d], one = (): Step => (r() < 0.5 ? [kind, pick([...names])] : round(pick([...names])));
  return { by, names, steps: Array.from({ length: 6 + Math.floor(r() * 9) }, () => { const d = pick([...names]); return r() < 0.25 ? ["inside", d, Array.from({ length: 1 + Math.floor(r() * 3) }, () => (r() < 0.6 ? (r() < 0.6 ? [kind, d] as Step : [share ? "share" : kind, d] as Step) : one()))] : one(); }) };
}
async function live({ by, names, steps }: ReturnType<typeof history>) {
  const code = `back and forth apple river ${++lives}`, share = by.endsWith("share"), viaFolder = by.startsWith("folder"), log: string[] = [];
  held = undefined;
  // with a share b is another person: a folder of their own, under their own sync code
  const ours = folder({}), bs = share ? folder({}) : ours;
  shared.folder = viaFolder ? () => (turn.getStore() === dev.get("b")?.disk ? bs : ours) : null;
  let clock = 1_700_000_000_000 + lives * 864e5;
  const dev = new Map<string, Dev>(), ids = [...names], on = (id: string) => { const d = dev.get(id)!; vi.setSystemTime(clock); return d.library; };
  const rows = (id: string) => (on(id).data(APP)?.sounds ?? []) as Row[], here = (id: string) => !!on(id).get(APP);
  const own = async (id: string) => { const l = on(id); await (viaFolder ? l.syncFolder() : l.sync()); clock += 1000; };
  const theirs = async (id: string) => { const l = on(id); if (l.shareOf(APP)) await l.syncShared(APP); clock += 1000; };
  const save = (id: string, sounds: object[]) => { on(id).save(APP, { ...on(id).data(APP), sounds } as never); clock += 1000; };
  for (const id of ids) dev.set(id, await open(new Map()));
  // with a share: a and b are two people, c is a's second device; without: all are one person's
  for (const id of ids) on(id).setSync({ relay: viaFolder ? "folder-only" : relay, code: share && id === "b" ? `${code} b` : code } as never);
  on("a").install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); on("a").grant(APP);
  const entry = { id: "s1", name: "A", uri: "x", times: 1, on: true }, other = { ...entry, id: "s2", name: "other" };
  save("a", [entry, other]);
  if (share) {
    await on("a").share(APP, relay, "Asha"); const link = dev.get("a")!.shareText(on("a").shareOf(APP)!);
    await on("b").join(link, "Ben").catch(() => undefined); const me = on("b").shareOf(APP)!.me;
    await theirs("a"); await on("a").admit(APP, me, "editor"); clock += 1000; await theirs("b"); await theirs("b");
  }
  const everyone = async () => { for (const id of ids) { if (share) await theirs(id); if (!share || id !== "b") await own(id); if (share) await theirs(id); } };
  await everyone(); await everyone();
  for (const id of ids) expect(rows(id).map((r) => r.name), `${id} at the start`).toEqual(["A", "other"]);
  expect(ids.flatMap((id) => on(id).conflicts()), "nothing to ask at the start").toEqual([]);
  /** What was typed last: of the entry's text, its tick, whether it is there, and whether the app is. */
  const last: { text: string; tick: boolean; row: boolean; app: boolean } = { text: "A", tick: true, row: true, app: true };
  const shows = (id: string) => { const r = rows(id).find((x) => x.id === "s1"); return { text: r?.name, tick: r?.on, row: !!r, app: here(id) }; };
  const say = (what: string) => log.push(`${what.padEnd(14)} ${ids.map((id) => { const s = shows(id); return `${id}:${s.app ? (s.row ? `${s.text}${s.tick ? "+" : "-"}` : "gone") : "no app"}`; }).join(" ")}`);
  const gone = new Map<string, Row>();
  async function step(s: Step): Promise<void> {
    const [what, id] = s, now = shows(id);
    if (what === "own") await own(id);
    else if (what === "share") await theirs(id);
    else if (what === "inside") {
      let go = () => {}, caught = () => {}; const at = new Promise<void>((ok) => { caught = ok; });
      held = { wait: new Promise<void>((ok) => { go = ok; }), go, caught };
      say(`${id} round begins`); const round = own(id).catch((e: Error) => { throw e; }), first = await Promise.race([at.then(() => true), round.then(() => false)]);
      held = undefined;
      if (first) for (const x of s[2]) if (x[0] !== "own" || x[1] !== id) await step(x); // its next own round waits for this one
      on(id); go(); await round; say(`${id} round ends`);
      return;
    } else if (what === "app") {
      if (now.app) on(id).remove(APP); else { const t = on(id).trash().filter((x: { id: string }) => x.id === APP).at(-1); if (t) on(id).untrash(t.at); else return; }
      last.app = !now.app; clock += 1000;
    } else if (!now.app) return;
    else if (what === "row") {
      if (now.row) { gone.set(id, rows(id).find((r) => r.id === "s1")!); save(id, rows(id).filter((r) => r.id !== "s1")); } else save(id, [gone.get(id) ?? entry, ...rows(id)]);
      last.row = !now.row;
    } else if (!now.row) return;
    else { save(id, rows(id).map((r) => (r.id !== "s1" ? r : what === "text" ? { ...r, name: r.name === "A" ? "B" : "A" } : { ...r, on: !r.on }))); if (what === "text") last.text = now.text === "A" ? "B" : "A"; else last.tick = !now.tick; }
    say(`${id} ${what}`);
  }
  for (const s of steps) { await step(s); if (s[0] === "own" || s[0] === "share") say(s.join(" ")); }
  for (let i = 0; i < 4; i++) await everyone();
  say("END");
  const end = ids.map(shows), owed = (k: keyof typeof last) => (k === "app" || last.app) && (k !== "text" && k !== "tick" || last.row);
  const wrong = (["app", "row", "text", "tick"] as const).filter((k) => owed(k) && end.some((s) => s[k] !== last[k]));
  return { wrong, asked: ids.reduce((n, id) => n + on(id).conflicts().length, 0), apart: new Set(end.map((s) => JSON.stringify(s))).size > 1, log: [`${by} ${names}`, ...log, `typed last ${JSON.stringify(last)}`] };
}
/** Lost in silence: not what was typed last, and nobody asked; or the devices differ. */
const bad = (x: Awaited<ReturnType<typeof live>>) => (x.wrong.length > 0 && !x.asked) || x.apart;

const list = process.env.SEEDS?.split(",").map(Number) ?? Array.from({ length: Number(process.env.N ?? 12) }, (_, i) => Number(process.env.FROM ?? 1) + i);
const chance = async (seeds: number[]) => {
  const red: string[] = [], count = { clean: 0, asked: 0 };
  for (const seed of seeds) {
    const x = await Promise.race([live(history(seed)), new Promise<never>((_, no) => setTimeout(() => no(new Error("never ended")), 60_000).unref())]).catch((e: Error) => ({ wrong: [`error ${e.message.slice(0, 160)}`], asked: 0, apart: false, log: [] as string[] }));
    if (bad(x as never)) red.push(`seed ${seed}: ${x.wrong.join()}${x.apart ? " APART" : ""}\n${x.log.join("\n")}`); else count[x.asked ? "asked" : "clean"]++;
  }
  process.stderr.write(`LIVES ${seeds.length} ${JSON.stringify(count)} red ${red.length}: ${red.map((r) => r.split("\n")[0]).join(" | ")}\n`);
  expect(red.join("\n\n")).toBe("");
};
// Seeds 2 and 9 have their own cases below, unless SEEDS names what to run.
it("the same value back and forth, by chance", () => chance(process.env.SEEDS ? list : list.filter((s: number) => s !== 2 && s !== 9)), 3_600_000);
// quarantine: srinivas until 2027-03-31: owner accepted for 2.8.8 (2026-12-24), known limit: in a shared app the same change by two people, then changed back, can be lost unasked; passes only while the fault is there
it.fails("the same value back and forth, seed 2", () => chance([2]), 3_600_000);
// quarantine: srinivas until 2027-03-31: accepted known limit for 2.8.8 (2026-12-24): an app removed, put back and removed again while another device is away can come back; passes only while the fault is there
it.fails("the same value back and forth, seed 9", () => chance([9]), 3_600_000);
describe("the two known ways", () => {
  const run = async (by: Setup, names: string, steps: Step[]) => { const x = await live({ by, names, steps }); expect({ wrong: x.wrong, apart: x.apart }, x.log.join("\n")).toEqual({ wrong: [], apart: false }); };
  for (const kind of ["text", "tick", "row"] as const) for (const by of SETUPS) {
    const road = by.endsWith("share") ? "share" : "own";
    it(`${kind}, ${by}: B is sent, then A again, and the other device hears both in one round`, () => run(by, "ab", [[kind, "a"], [road, "a"], [kind, "a"], [road, "a"], [road, "b"]]));
    if (road === "share") it(`${kind}, ${by}: B typed and shared inside a waiting round, then A again`, () => run(by, "abc", [["inside", "a", [[kind, "a"], ["share", "a"], [kind, "a"]]]]));
    else it(`${kind}, ${by}: B typed inside a waiting round, then A again`, () => run(by, "ab", [["inside", "a", [[kind, "a"], [kind, "a"]]]]));
  }
  for (const by of ["relay", "folder"] as const) it(`app, ${by}: removed and sent, put back and sent, heard in one round`, () => run(by, "ab", [["app", "a"], ["own", "a"], ["app", "a"], ["own", "a"], ["own", "b"]]));
  // B is sent; the other person writes B without having seen it; then A again. The share holds the value they had, but not the one they typed over.
  for (const kind of ["text", "tick"] as const) for (const by of ["relay+share", "folder+share"] as const)
    it(`${kind}, ${by}: B is sent, the other person writes B unaware, A again: they aren't overruled unasked, nor overrule unasked`, async () => {
      const x = await live({ by, names: "ab", steps: [[kind, "a"], ["share", "a"], [kind, "b"], [kind, "a"]] });
      expect(bad(x), x.log.join("\n")).toBe(false);
    });
});
