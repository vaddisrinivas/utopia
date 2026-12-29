// One value going back and forth (a text, a tick, an entry deleted and restored, the app removed and put back) between two or three devices, rounds in any order and one inside another.
// Owed: in the end every device holds what was typed last, or its person is asked. A history comes from its seed alone: SEEDS=12,40 runs those, FROM and N a range.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { keygen, sign } from "@utopia/spec/sign";
import { quickPrimitives } from "./helpers/quickPrimitives";
import { parseV1 } from "./support/v1";
const shared = vi.hoisted(() => ({ folder: null as null | (() => unknown) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), secretsReady: async () => undefined }));
vi.mock("@utopia/sync/nearbyHere", () => ({ startNearby: () => undefined, stopNearby: () => undefined })); // no radio here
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
  const { library: real } = await import("@utopia/device/device"), { shareText } = await import("@utopia/runtime/session/shared"), over = await import("@utopia/device/startOver"), files = await import("@utopia/device/backup"), hold = await import("@utopia/sync/hold");
  vi.spyOn(real, "syncSoon").mockImplementation(() => undefined as never);
  const library = new Proxy(real, { get: (l, k) => { const v = Reflect.get(l, k) as unknown; return typeof v === "function" ? (...x: unknown[]) => turn.run(disk, () => v.apply(l, x)) : v; } }); // each call as that device
  const as = <A extends unknown[], R>(f: (...x: A) => R) => (...x: A) => turn.run(disk, () => f(...x));
  return { library, shareText, disk, comeOver: as(over.comeOver), backupText: as(() => files.backupText()), restore: as((t: string, how: "merge" | "replace") => files.restoreBackup(files.parseBackup(t), how)), takeHeld: as(() => { for (const g of hold.heldGroups()) hold.takeHeld(g.id, (x) => library.nearTake(x)); }) };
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
    if ((what as string) === "restart") dev.set(id, await open(dev.get(id)!.disk));
    else if (what === "own") await own(id);
    else if (what === "share") await theirs(id);
    else if (what === "inside" || (what as string) === "sharing") { // held: a round of the device's own, or of the share alone
      let go = () => {}, caught = () => {}; const at = new Promise<void>((ok) => { caught = ok; });
      held = { wait: new Promise<void>((ok) => { go = ok; }), go, caught };
      say(`${id} round begins`); const round = (what === "inside" ? own : theirs)(id).catch((e: Error) => { throw e; }), first = await Promise.race([at.then(() => true), round.then(() => false)]);
      held = undefined;
      if (first) for (const x of (s as [string, string, Step[]])[2]) if (x[0] !== "own" || x[1] !== id) await step(x); // its next own round waits for this one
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
// One device has the app signed from the catalogue, the other the copy that is built in: the file is refused, what was typed in it isn't.
for (const by of ["relay", "folder"] as const) for (const first of ["signed", "plain"]) it(`${by}: the app is signed on one device and not on the other, ${first} first: both get each other's entries, and the signed file stays`, async () => {
  const d = await open(new Map()), e = await open(new Map()), box = folder({}), pkg = parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8"))); let clock = 1_800_000_000_000 + ++lives * 864e5;
  shared.folder = by === "folder" ? () => box : null;
  const at = (x: Dev) => (vi.setSystemTime((clock += 1000)), x.library), names = (x: Dev) => ((at(x).data(APP) as { sounds: Row[] }).sounds ?? []).map((r) => r.name).sort();
  const put = (x: Dev, id: string) => at(x).save(APP, { ...x.library.data(APP), sounds: [...((x.library.data(APP) as { sounds?: Row[] })?.sounds ?? []), { id, name: id, uri: "x", times: 1, on: true }] } as never), round = async (x: Dev) => { const l = at(x); await (by === "folder" ? l.syncFolder() : l.sync()); };
  for (const [x, p] of [[d, sign(pkg, keygen().secret)], [e, { ...pkg, description: "The copy that is built in" }]] as const) { at(x).setSync({ relay: by === "folder" ? "folder-only" : relay, code: `signed here plain there ${lives}` } as never); at(x).install(p); at(x).grant(APP); }
  put(d, "from-signed"); put(e, "from-plain"); const signer = d.library.signer(APP); expect(signer).not.toBe("");
  const order = first === "signed" ? [d, e] : [e, d]; for (const x of [...order, ...order]) await round(x);
  put(e, "later-plain"); put(d, "later-signed"); for (const x of [...order, ...order]) await round(x);
  const all = ["from-plain", "from-signed", "later-plain", "later-signed"]; expect([names(d), names(e)]).toEqual([all, all]); expect([d.library.signer(APP), d.library.get(APP)!.description]).toEqual([signer, pkg.description]);
  const kept = d.library.history(APP).length; for (const x of [...order, ...order]) await round(x); expect(d.library.history(APP).length).toBe(kept); // nothing new: nothing kept
});
// Two libraries that were used apart and never synced with each other: nobody can say which text came first, so each that differs is asked about, and only those.
const NOTE = (items: object[], v = 1) => ({ name: "Note", description: "d", utopia: { v: 1, id: "note", dataVersion: v }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { memo: "", items }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const SAMPLES = (v: number) => [1, 2, 3].map((i) => ({ id: `s${i}`, text: `sample ${i} of version ${v}` }));
for (const by of ["relay", "folder"] as const) describe(`first meeting, ${by}`, () => {
  /** a's library under its code; b's, used apart as `was` says, then given that code; rounds until all is told. */
  async function meet(was: "alone" | "synced" | "edited", first: "a" | "b", a: (x: Dev) => void, b: (x: Dev) => void, again: (x: Dev) => void = () => undefined, third?: (x: Dev) => void) {
    const n = ++lives, d = await open(new Map()), e = await open(new Map()), ours = folder({}), apart = folder({}); let clock = 1_800_000_000_000 + n * 864e5, met = false;
    shared.folder = by === "folder" ? () => (!met && turn.getStore() === e.disk ? apart : ours) : null;
    const at = (x: Dev) => (vi.setSystemTime((clock += 1000)), x.library), round = async (x: Dev) => { const l = at(x); await (by === "folder" ? l.syncFolder() : l.sync()); }, code = (x: Dev, c: string) => at(x).setSync({ relay: by === "folder" ? "folder-only" : relay, code: `${c} apple river ${n}` } as never);
    const useA = async () => { code(d, "ours"); at(d); a(d); await round(d); await round(d); }, useB = async () => { if (was !== "alone") code(e, "apart"); at(e); b(e); if (was === "alone") return; await round(e); await round(e); if (was === "edited") { at(e); again(e); await round(e); } };
    for (const f of first === "a" ? [useA, useB] : [useB, useA]) await f();
    const join = async (x: Dev) => { at(x); await x.comeOver({ relay: by === "folder" ? "" : relay, code: `ours apple river ${n}` }).catch(() => undefined); for (let i = 0; i < 2; i++) { await round(x).catch(() => undefined); at(x); x.takeHeld(); } }; // what it kept aside is taken, as Settings › Devices offers; as Settings does it; a place that isn't there yet is reached by the rounds
    met = true; await join(e); const all = [e, d];
    if (third) { const c = await open(new Map()); at(c); third(c); await join(c); all.push(c); }
    for (let i = 0; i < 3; i++) for (const x of all) await round(x);
    const data = (x: Dev) => at(x).data("note") as { memo: string; items: { id: string; text: string }[] }, asks = (x: Dev) => at(x).conflicts().filter((c) => !c.done).map((c) => [c.path, ...[c.other, c.keep].map(String).sort()].join(" ")).sort();
    return { all, at, round, data, asks, text: (x: Dev) => JSON.stringify([data(x), at(x).conflicts().filter((c) => !c.done)]) };
  }
  const put = (memo: string, item: string, samples: object[] = []) => (x: Dev) => { x.library.install(parseV1(NOTE(samples))); x.library.save("note", { ...x.library.data("note"), memo, items: [{ id: "one", text: item }, { id: "same", text: "the same" }] } as never); };
  for (const was of ["alone", "synced", "edited"] as const) for (const first of ["a", "b"] as const) it(`the same field and entry hold other texts (b ${was}, ${first} used first): both are asked about on both, nothing else is`, async () => {
    const m = await meet(was, first, put("memoA", "itemA"), put(was === "edited" ? "older" : "memoB", was === "edited" ? "older" : "itemB"), put("memoB", "itemB"));
    for (const x of m.all) { expect(["memoA", "memoB", "itemA", "itemB"].filter((v) => !m.text(x).includes(v))).toEqual([]); expect(m.asks(x)).toEqual(["note/items/one/text itemA itemB", "note/memo memoA memoB"]); }
    expect(m.data(m.all[0]!)).toEqual(m.data(m.all[1]!));
  });
  it("the same texts on both, and an entry only one has: no question, all of it on both; an edit after that is an ordinary one", async () => {
    const m = await meet("alone", "a", put("memo", "item"), (x) => { put("memo", "item")(x); const l = x.library; l.save("note", { ...l.data("note"), items: [...(l.data("note") as { items: object[] }).items, { id: "mine", text: "only b" }] } as never); });
    for (const x of m.all) { expect(m.asks(x)).toEqual([]); expect(m.data(x).items.map((i) => i.id).sort()).toEqual(["mine", "one", "same"]); }
    for (const [i, x] of [...m.all, ...m.all].entries()) { const l = m.at(x), d = m.data(x); l.save("note", { ...d, memo: `edit ${i}`, items: d.items.map((o) => (o.id === "one" ? { ...o, text: `edit ${i}` } : o)) } as never); for (const y of [x, ...m.all]) await m.round(y); for (const y of m.all) { expect(m.asks(y)).toEqual([]); expect(m.data(y).memo).toBe(`edit ${i}`); } }
  });
  it("sample rows nobody touched, of two versions of the app: no question; one typed over is never lost", async () => {
    const own = (v: number, text?: string) => (x: Dev) => { const l = x.library; l.install(parseV1(NOTE(SAMPLES(v)))); l.save("note", { ...l.data("note"), items: SAMPLES(v).map((r) => (text && r.id === "s2" ? { ...r, text } : r)) } as never); };
    for (const [a, b] of [[1, 2], [2, 1]] as const) { const m = await meet("alone", "a", own(a), own(b)); for (const x of m.all) expect(m.asks(x)).toEqual([]); }
    for (const who of ["a", "b"]) { const m = await meet("alone", "a", own(1, who === "a" ? "typed" : undefined), own(1, who === "b" ? "typed" : undefined)); for (const x of m.all) { expect(m.text(x)).toContain("typed"); expect(m.asks(x).length).toBeLessThanOrEqual(1); } }
  });
  it("three that were used apart: each text is in place or asked about, on all of them; an edit of the last one to come is no question", async () => {
    const m = await meet("alone", "a", put("memoA", "itemA"), put("memoB", "itemB"), undefined, put("memoC", "itemC"));
    for (const x of m.all) expect(["memoA", "memoB", "memoC", "itemA", "itemB", "itemC"].filter((v) => !m.text(x).includes(v))).toEqual([]);
    const c = m.all[2]!, d = m.data(c), before = m.all.map((x) => m.asks(x).length); m.at(c).save("note", { ...d, items: d.items.map((o) => (o.id === "same" ? { ...o, text: "edited by c" } : o)) } as never);
    for (const x of [c, ...m.all]) await m.round(x); expect(m.all.map((x) => m.asks(x).length)).toEqual(before); for (const x of m.all) expect(m.text(x)).toContain("edited by c");
  });
  it("300 entries that differ: every text is in place or in a question, on both", async () => {
    const many = (x: string) => (d: Dev) => { d.library.install(parseV1(NOTE([]))); d.library.save("note", { ...d.library.data("note"), memo: "", items: Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, text: `${x} ${i}.` })) } as never); };
    const m = await meet("synced", "a", many("a"), many("b"));
    const every = ["a", "b"].flatMap((w) => Array.from({ length: 300 }, (_, i) => `${w} ${i}.`)), lacks = (t: string) => every.filter((v) => !t.includes(v));
    for (const x of m.all) { expect(lacks(m.text(x))).toEqual([]); expect(m.asks(x).length).toBe(300); }
    // answered one by one on one of them before it syncs: none opens again, and the texts not chosen stay with the answers
    const one = m.all[0]!, kept = (x: Dev) => m.at(x).conflicts().filter((c) => c.done); for (const q of m.at(one).conflicts()) m.at(one).settle(q.id!, "other");
    expect(kept(one).length).toBe(300); for (let i = 0; i < 3; i++) for (const x of m.all) await m.round(x);
    for (const x of m.all) { expect(m.asks(x)).toEqual([]); expect(kept(x).length).toBe(300); expect(lacks(JSON.stringify([m.data(x), kept(x)]))).toEqual([]); }
    expect(m.data(m.all[0]!)).toEqual(m.data(m.all[1]!));
  }, 300_000);
  for (const who of ["a", "b"] as const) for (const first of ["a", "b"] as const) it(`${who} had the entry too and deleted it, without having seen the other's text (${first} used first): the text is in place, asked about, or in History or the trash`, async () => {
    const gone = (x: Dev) => { const l = x.library; l.save("note", { ...l.data("note"), items: (l.data("note") as { items: { id: string }[] }).items.filter((r) => r.id !== "one") } as never); };
    const own = (n: string) => (x: Dev) => { put("memo", `item${n.toUpperCase()}`)(x); if (n === who && n === "a") gone(x); };
    const m = await meet("edited", first, own("a"), own("b"), who === "b" ? gone : () => undefined), other = who === "a" ? "itemB" : "itemA";
    const found = m.all.map((x) => [m.text(x), JSON.stringify(m.at(x).history("note")), JSON.stringify(m.at(x).trash())].map((t) => t.includes(other)));
    expect(found.flat(), JSON.stringify(found)).toContain(true);
    expect(m.data(m.all[0]!)).toEqual(m.data(m.all[1]!));
  });
  for (const how of ["each its own", "one while the other is away, which edits meanwhile", "one, taken back on the other"] as const) it(`the questions answered on two devices (${how}): the same on both in the end, and nothing asked again`, async () => {
    const m = await meet("synced", "a", put("memoA", "itemA"), put("memoB", "itemB")), [b, a] = m.all as [Dev, Dev], pick = (x: Dev, end: string) => { for (const q of m.at(x).conflicts().filter((c) => !c.done)) m.at(x).settle(q.id!, String(q.keep).endsWith(end) ? "keep" : "other"); };
    pick(a, "A"); expect(m.data(a)).toMatchObject({ memo: "memoA" });
    if (how === "each its own") pick(b, "B"); else if (how.startsWith("one while")) { const l = m.at(b), d = m.data(b); l.save("note", { ...d, items: d.items.map((o) => (o.id === "same" ? { ...o, text: "edited" } : o)) } as never); } else { for (const x of [a, b]) await m.round(x); for (const q of m.at(b).conflicts().filter((c) => c.done)) m.at(b).settle(q.id!, "undo"); }
    for (let i = 0; i < 3; i++) for (const x of [a, b]) await m.round(x);
    expect(m.data(a)).toEqual(m.data(b)); expect(m.asks(a)).toEqual(m.asks(b));
    if (!how.startsWith("one, ")) for (const x of m.all) expect(m.asks(x)).toEqual([]);
    if (how.startsWith("one while")) for (const x of m.all) expect(m.text(x)).toContain("edited");
    if (how === "each its own") expect(m.data(a).memo).toBe("memoB"); // the later answer
    for (const x of m.all) { const all = JSON.stringify([m.data(x), m.at(x).conflicts()]); expect(["memoA", "memoB", "itemA", "itemB"].filter((t) => !all.includes(t))).toEqual([]); }
  });
});
/** A place where devices of one code meet, and the ways in: what the tests below build their own histories from. */
const places = (by: "relay" | "folder") => {
  const n = ++lives, at = new Map<string, ReturnType<typeof folder>>(); let clock = 1_800_000_000_000 + n * 864e5;
  const of = (c: string) => at.get(c) ?? at.set(c, folder({})).get(c)!; let now = "";
  shared.folder = by === "folder" ? () => of(now) : null;
  const on = (x: Dev) => (vi.setSystemTime((clock += 1000)), x.library), to = (c: string) => ({ relay: by === "folder" ? "" : relay, code: `${c} apple river ${n}` });
  const round = async (c: string, ...xs: Dev[]) => { now = c; for (const x of xs) { const l = on(x); await (by === "folder" ? l.syncFolder() : l.sync()); } };
  const used = new Set<string>(), join = async (c: string, x: Dev) => { now = c; on(x); if (used.has(c)) await x.comeOver(to(c)).catch(() => undefined); else on(x).setSync(to(c)); used.add(c); await round(c, x); on(x); x.takeHeld(); };
  const asks = (x: Dev) => on(x).conflicts().filter((c) => !c.done), note = (x: Dev) => on(x).data("note") as { memo: string; items: { id: string; text: string }[] };
  const type = (x: Dev, memo: string, items = note(x)?.items ?? []) => on(x).save("note", { ...note(x), memo, items } as never), start = (x: Dev, memo: string, items: object[] = []) => { on(x).install(parseV1(NOTE([]))); type(x, memo, items as never); };
  return { on, round, join, asks, note, type, start, says: (x: Dev) => JSON.stringify([note(x), asks(x)]), open: (disk = new Map<string, string>()) => { vi.setSystemTime((clock += 1000)); return open(disk); } };
};
for (const by of ["relay", "folder"] as const) describe(`texts that don't descend from one another, ${by}`, () => {
  it("entries people added themselves on two devices used apart: all of them on both, no question", async () => {
    const p = places(by), a = await p.open(), b = await p.open(), mine = (x: string) => [1, 2, 3].map((i) => ({ id: `${x}${i}`, text: `${x} ${i}` }));
    p.start(a, "", mine("a")); await p.join("ours", a); await p.round("ours", a, a); p.start(b, "", mine("b")); await p.join("ours", b); await p.round("ours", b, a, b, a);
    for (const x of [a, b]) { expect(p.note(x).items.map((i) => i.text).sort()).toEqual([...mine("a"), ...mine("b")].map((i) => i.text)); expect(p.asks(x)).toEqual([]); }
  });
  it("texts typed alone on a device that has an app in a share: asked about at its first meeting, like any other", async () => {
    const p = places(by), a = await p.open(), b = await p.open();
    p.start(a, "memoA", [{ id: "one", text: "itemA" }]); await p.join("ours", a); await p.round("ours", a, a);
    p.on(b).install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); await p.on(b).share(APP, relay, "Ben"); expect(p.on(b).shareOf(APP)).toBeTruthy(); p.start(b, "memoB", [{ id: "one", text: "itemB" }]);
    await p.join("ours", b); await p.round("ours", b, a, b, a);
    for (const d of [a, b]) { expect(["memoA", "memoB", "itemA", "itemB"].filter((t) => !p.says(d).includes(t))).toEqual([]); expect(p.asks(d).filter((c) => c.app === "note").length).toBe(2); }
  });
  for (const how of ["merge", "replace"] as const) it(`one backup of a synced device put on two others (${how}), each typed over: asked about`, async () => {
    const p = places(by), x = await p.open(), y = await p.open(), a = await p.open(), b = await p.open();
    p.start(x, "old", [{ id: "one", text: "old" }, { id: "still", text: "still" }]); await p.join("before", x); await p.round("before", x, x); await p.join("before", y); await p.round("before", y, x, y);
    p.on(y); const file = y.backupText(); for (const d of [a, b]) { p.on(d); d.restore(file, how); expect(p.note(d).memo).toBe("old"); expect(p.on(d).get("note")).toBeTruthy(); }
    p.type(a, "memoA", [{ id: "one", text: "itemA" }, { id: "still", text: "still" }]); p.type(b, "memoB", [{ id: "one", text: "itemB" }, { id: "still", text: "still" }]);
    await p.join("ours", a); await p.round("ours", a, a); await p.join("ours", b); await p.round("ours", b, a, b, a);
    for (const d of [a, b]) { expect(["memoA", "memoB", "itemA", "itemB"].filter((t) => !p.says(d).includes(t))).toEqual([]); expect(p.asks(d).length).toBe(2); }
  });
  for (const synced of [false, true]) it(`a whole phone's image, with the devices it met in it, on two phones, each typed over${synced ? " and synced again" : ""}, then connected under a new code: asked about`, async () => {
    const p = places(by), x = await p.open(), y = await p.open();
    p.start(x, "old", [{ id: "one", text: "old" }]); await p.join("before", x); await p.round("before", x, x); await p.join("before", y); await p.round("before", y, x, y);
    const a = await p.open(new Map(y.disk)), b = await p.open(new Map(y.disk));
    p.type(a, "memoA", [{ id: "one", text: "itemA" }]); if (synced) { await p.join("mid", a); await p.round("mid", a, a); }
    p.type(b, "memoB", [{ id: "one", text: "itemB" }]); if (synced) { await p.join("mid2", b); await p.round("mid2", b, b); }
    await p.join("ours", a); await p.round("ours", a, a); await p.join("ours", b); await p.round("ours", b, a, b, a);
    for (const d of [a, b]) expect(["memoA", "memoB", "itemA", "itemB"].filter((t) => !p.says(d).includes(t))).toEqual([]);
  });
  for (const chosen of [false, true]) for (const typed of [false, true]) it(`b met c before it joins a${chosen ? ", where a's text is chosen" : ""}; then c comes too${typed ? ", with a text of its own typed since" : ""}: no text goes unasked`, async () => {
    const p = places(by), a = await p.open(), b = await p.open(), c = await p.open();
    p.start(b, "memoB", [{ id: "one", text: "itemB" }]); await p.join("theirs", b); await p.round("theirs", b, b); await p.join("theirs", c); await p.round("theirs", c, b, c); expect(p.note(c).memo).toBe("memoB");
    p.start(a, "memoA", [{ id: "one", text: "itemA" }]); await p.join("ours", a); await p.round("ours", a, a); await p.join("ours", b); await p.round("ours", b, a, b, a); expect(p.asks(a).length).toBe(2);
    if (chosen) { for (const q of p.asks(a)) p.on(a).settle(q.id!, String(q.keep).endsWith("A") ? "keep" : "other"); await p.round("ours", a, b); expect([p.note(b).memo, p.asks(b).length]).toEqual(["memoA", 0]); }
    if (typed) p.type(c, "memoC", [{ id: "one", text: "itemC" }]);
    await p.join("ours", c); await p.round("ours", c, a, b, c, a, b);
    const want = ["memoA", "itemA", ...(typed ? ["memoC", "itemC"] : []), ...(chosen ? [] : ["memoB", "itemB"])];
    for (const d of [a, b, c]) expect(want.filter((t) => !p.says(d).includes(t))).toEqual([]);
  });
  it("one of the devices typed over a text all had before their first round, and a fourth joined meanwhile: an ordinary edit, no question", async () => {
    const p = places(by), a = await p.open(), b = await p.open(), c = await p.open(), d = await p.open();
    p.start(a, "first", [{ id: "one", text: "first" }]); await p.join("ours", a); await p.round("ours", a, a); for (const x of [b, c]) { await p.join("ours", x); await p.round("ours", x, a); } await p.round("ours", b, c, a);
    p.type(b, "typed", [{ id: "one", text: "typed" }]); await p.join("ours", d); await p.round("ours", d, a, b, c, d, a);
    for (const x of [a, b, c, d]) { expect(p.note(x)).toMatchObject({ memo: "typed", items: [{ text: "typed" }] }); expect(p.asks(x)).toEqual([]); }
  });
});
it("the same value back and forth, by chance", () => chance(list), 3_600_000);
describe("the two known ways", () => {
  const run = async (by: Setup, names: string, steps: Step[]) => { const x = await live({ by, names, steps }); expect({ wrong: x.wrong, apart: x.apart }, x.log.join("\n")).toEqual({ wrong: [], apart: false }); };
  for (const kind of ["text", "tick", "row"] as const) for (const by of SETUPS) {
    const road = by.endsWith("share") ? "share" : "own";
    it(`${kind}, ${by}: B is sent, then A again, and the other device hears both in one round`, () => run(by, "ab", [[kind, "a"], [road, "a"], [kind, "a"], [road, "a"], [road, "b"]]));
    if (road === "share") it(`${kind}, ${by}: B typed and shared inside a waiting round, then A again`, () => run(by, "abc", [["inside", "a", [[kind, "a"], ["share", "a"], [kind, "a"]]]]));
    else it(`${kind}, ${by}: B typed inside a waiting round, then A again`, () => run(by, "ab", [["inside", "a", [[kind, "a"], [kind, "a"]]]]));
  }
  for (const by of ["relay", "folder"] as const) it(`app, ${by}: removed and sent, put back and sent, heard in one round`, () => run(by, "ab", [["app", "a"], ["own", "a"], ["app", "a"], ["own", "a"], ["own", "b"]]));
  for (const by of ["relay", "folder"] as const) it(`app, ${by}: put back on the other device first, then put back and removed again here: it stays removed`, () => run(by, "ab", [["app", "a"], ["own", "a"], ["own", "b"], ["app", "b"], ["app", "a"], ["app", "a"]]));
  // Both write B, the other person's B is sent, and A again here before this device's next round (ADR 0176): B must not take its place unasked.
  for (const kind of ["text", "tick", "row"] as const) for (const by of ["relay+share", "folder+share"] as const)
    it(`${kind}, ${by}: both write B, A again before this device's next share round: kept or asked`, async () => {
      const x = await live({ by, names: "ab", steps: [[kind, "a"], [kind, "b"], ["share", "b"], [kind, "a"], ["share", "a"]] });
      expect(bad(x), x.log.join("\n")).toBe(false);
    });
  // A person's own devices (ADR 0179): the change back equals what was last synced, so by value the round saw none and the other device's took its place unasked.
  for (const by of ["relay+share", "folder+share"] as const) for (const [what, steps] of [
    ["Ben's text had arrived in the share", [["text", "b"], ["share", "b"], ["app", "a"], ["app", "a"], ["own", "a"], ["share", "a"]]],
    ["Ben's text goes out later", [["text", "b"], ["app", "a"], ["app", "a"], ["own", "a"], ["share", "a"], ["share", "b"]]],
    ["Ben deleted the entry, and the share comes first", [["row", "b"], ["app", "a"], ["app", "a"], ["share", "a"], ["own", "a"], ["share", "b"]]],
  ] as [string, Step[]][]) it(`app in a share, ${by}: removed and put back at once, ${what}: his change stands, and nobody is asked`, async () => {
    const x = await live({ by, names: "ab", steps }); expect([x.wrong, x.asked, x.apart], x.log.join("\n")).toEqual([[], 0, false]);
  });
  // An Undo wins over a removal, never over what somebody typed: c, the second device, has no share of its own to tell by.
  const steps = (x: string) => x.split(" ").map((y) => y.split(":") as never as Step);
  for (const by of ["relay+share", "folder+share"] as const) for (const x of ["app:c text:b app:c", "app:c row:b app:c", "app:c tick:b app:c", "app:c text:b app:a app:c app:a", "app:c text:b app:a app:a app:c", "app:a app:c text:b app:c app:a", "app:c app:a text:b app:c app:a", "app:c text:b app:a app:c share:c own:c app:a", "app:c text:b app:a app:c own:c app:a"])
    it(`app in a share, ${by}: ${x}: what Ben typed is kept or asked about`, async () => { const r = await live({ by, names: "abc", steps: steps(x) }); expect(bad(r), r.log.join("\n")).toBe(false); });
  for (const by of SETUPS) for (const x of ["app:a app:c app:a", "app:a app:c app:a own:a own:c", "app:a app:c app:a own:c own:a", "app:c own:c app:a app:a"])
    it(`app, ${by}: removed on both devices, one Undo: ${x}: it is back on both`, async () => { const r = await live({ by, names: "abc", steps: steps(x) }); expect([r.wrong, r.apart], r.log.join("\n")).toEqual([[], false]); });
  for (const by of ["relay", "folder"] as const) for (const x of ["app:b own:b app:b app:b app:b app:a own:a own:b", "app:c app:b app:b own:c own:b app:a own:b own:a"])
    it(`app, ${by}: put back on one device, then removed on another: ${x}: the last word stands, and no device shows it empty`, async () => { const r = await live({ by, names: "abc", steps: steps(x) }); expect([r.wrong, r.apart], r.log.join("\n")).toEqual([[], false]); });
  for (const by of ["relay", "folder"] as const) for (const x of ["text:a own:a app:b app:b own:b", "app:b text:a own:a app:b own:b", "text:a app:b app:b own:a own:b", "text:a app:b app:b own:b own:a"])
    it(`app, ${by}: removed and put back at once, ${x}: the other device's text stands, and nobody is asked`, async () => { const r = await live({ by, names: "ab", steps: steps(x) }); expect([r.wrong, r.asked, r.apart], r.log.join("\n")).toEqual([[], 0, false]); });
  it("a change to thousands of entries put back keeps the list of what was put back short, and still counts", async () => {
    const d = await open(new Map()), e = await open(new Map()), at = (n: number) => void vi.setSystemTime(1_700_000_000_000 + n * 1000), code = "many entries back again apple", size = () => (d.disk.get("utopia:wat") ?? "").length;
    at(0); for (const x of [d, e]) x.library.setSync({ relay, code } as never);
    d.library.install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); d.library.grant(APP);
    const all = Array.from({ length: 2000 }, (_, i) => ({ id: `s${i}`, name: `n${i}`, uri: "x", times: 1, on: true })), put = (x: Dev, sounds: object[]) => x.library.save(APP, { ...x.library.data(APP), sounds } as never);
    put(d, all); await d.library.sync(); at(1); await e.library.sync();
    at(10); put(e, all.slice(1)); at(11); put(d, []); at(20); put(d, all); expect(size()).toBeLessThan(250_000);
    at(21); await e.library.sync(); at(22); await d.library.sync(); at(23); await e.library.sync();
    for (const x of [d, e]) expect((x.library.data(APP) as { sounds: { id: string }[] }).sounds.some((r) => r.id === "s0") || x.library.conflicts().some((c: { path: string }) => c.path.includes("s0"))).toBe(true);
  });
  for (const kind of ["text", "tick", "row", "app"] as const) for (const by of ["relay", "folder"] as const)
    it(`${kind}, ${by}: both devices change it the same way and one changes it back before any round: kept or asked`, async () => {
      const x = await live({ by, names: "ab", steps: [[kind, "a"], [kind, "b"], [kind, "a"]] });
      expect(bad(x), x.log.join("\n")).toBe(false);
    });
  it("both change it the same way and one changes it back, the other's own store having it by then: kept or asked", async () => {
    const x = await live({ by: "folder+share", names: "ab", steps: [["own", "b"], ["tick", "a"], ["tick", "b"], ["tick", "a"]] });
    expect(bad(x), x.log.join("\n")).toBe(false);
  });
  it("changed and put back while the share's round is out, which brings the other person's: kept or asked", async () => {
    const x = await live({ by: "relay+share", names: "ab", steps: [["text", "b"], ["share", "b"], ["sharing" as "inside", "a", [["text", "a"], ["text", "a"]]]] });
    expect(bad(x), x.log.join("\n")).toBe(false);
  });
  it("the change back is still known after a restart", async () => {
    const x = await live({ by: "relay+share", names: "ab", steps: [["text", "a"], ["text", "b"], ["share", "b"], ["text", "a"], ["restart" as "share", "a"], ["share", "a"]] });
    expect(bad(x), x.log.join("\n")).toBe(false);
  });
  for (const kind of ["text", "tick"] as const) for (const by of ["relay+share", "folder+share"] as const)
    it(`${kind}, ${by}: both change it the same way and one changes it back before any round: kept or asked`, async () => {
      const x = await live({ by, names: "ab", steps: [[kind, "a"], [kind, "b"], [kind, "a"]] });
      expect(bad(x), x.log.join("\n")).toBe(false);
    });
  for (const kind of ["text", "tick"] as const) for (const then of [["own", "a"], ["share", "b"]] as Step[])
    it(`${kind}: both change it the same way, one changes it back, then ${then.join(" of ")} goes first: kept or asked`, async () => {
      const x = await live({ by: "relay+share", names: "ab", steps: [[kind, "a"], [kind, "b"], [kind, "a"], then] });
      expect(bad(x), x.log.join("\n")).toBe(false);
    });
  // B is sent; the other person writes B without having seen it; then A again. The share holds the value they had, but not the one they typed over.
  for (const kind of ["text", "tick"] as const) for (const by of ["relay+share", "folder+share"] as const)
    it(`${kind}, ${by}: B is sent, the other person writes B unaware, A again: they aren't overruled unasked, nor overrule unasked`, async () => {
      const x = await live({ by, names: "ab", steps: [[kind, "a"], ["share", "a"], [kind, "b"], [kind, "a"]] });
      expect(bad(x), x.log.join("\n")).toBe(false);
    });
});
