// An attack on FIXSYNC (2166f6664) by itself: random lives of devices whose clocks are wrong, apart and in opposite directions. No counted taps here.
// Owed: a value that nobody who saw it wrote over or deleted is still somewhere (the data, or a question); and the devices agree.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import * as sync from "@utopia/runtime/session/sync";
import { type Store, syncFolder } from "@utopia/sync/folder";
import * as v287 from "./fixtures/v287/sync.mjs";
import { getHlcFunctions } from "tinybase";
import { tally } from "./support/clockMonths";

type S = Record<string, any>;
type Code = Pick<typeof crdt, "seed" | "edit" | "wire" | "snapshot" | "load" | "take" | "identify" | "compact" | "own" | "conflicts">;
const T0 = 1_700_000_000_000, DAY = 864e5, J = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const lib = (items: S[]): S => ({ order: ["n"], apps: { n: { name: "Notes", utopia: { id: "n" } } }, grants: { n: true }, data: { n: { title: "T", items } } });
const START = () => lib([{ id: "s1", t: "seed1" }, { id: "s2", t: "seed2" }]);
let clock = T0, relay: unknown, files: Map<string, string> | undefined; // `files`: the devices sync through a folder, not a relay
let program: string | undefined, code2 = "", sent = 0, drops = 0; // `program`: the address of the real relay (scripts/relay.mts), else `relay` stands in for it in memory; `drops`: every n-th write is said to be stored and isn't (the check of the check)
/** One round over the real relay as device.ts drives it: real HTTP, sealed blobs, deltas; what a device last saw there is its own (`at`), and gone when it starts again (`runs`). */
async function round(x: Dev, s: any) {
  const c: typeof sync = x.old ? (v287 as any).sync : sync, sp = c.space2(code2), io = c.httpIo(program!, sp.id), m = x.seen;
  const say = <T,>(go: () => Promise<T>, yes: T) => (++sent && drops && sent % drops === 0 ? Promise.resolve(yes) : go());
  await c.syncCrdt({ ...io, at: `${io.at}#${x.id}${x.runs}`, put: (r: number, b: string) => say(() => io.put(r, b), true), append: (r: number, b: string) => say(() => io.append!(r, b), true) }, sp, s,
    { get: () => m.rev ?? 0, set: (n: number) => void (m.rev = Math.max(n, m.rev ?? 0)), had: () => !!m.had, tagged: () => !!m.tag, tag: () => void (m.tag = true), moved: () => !!m.moved, move: () => void (m.moved = true) }, undefined, sp.old && c.httpIo(program!, sp.old.id));
  m.had = true;
}
const folder = (f: Map<string, string>): Store => ({ name: "folder", list: async () => [...f.keys()], read: async (n) => f.get(n) ?? null, write: async (n, t) => void f.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void f.delete(n), url: async (n) => n });
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: T0 }); clock = T0; relay = undefined; });
afterEach(() => void vi.useRealTimers());

/** A device as device.ts drives the merge, each version its own way: a save only notes when it was made (`utopia:wat`); the edits go into the store when a round starts (`crdtStore`), and the round's result is merged into what is stored (`crdtCommit`). An edit put into the store at once is one 2.8.7 takes for synced, so it asks nobody. */
class Dev {
  off = 0; base = START(); lib = this.base; kept: crdt.Kept = { made: new Set(), ws: {} }; unsent: any[] = []; state: unknown; wat: Record<string, number> = {}; seen: S = {}; runs = 0;
  constructor(readonly id: string, public code: Code = crdt) { this.state = J(code.seed(this.base).getMergeableContent()); }
  get old() { return this.code === (v287 as any).crdt; }
  wear() { vi.setSystemTime(clock + this.off); this.code.identify(this.id, this.id, this.kept as never); }
  store() { return this.code.load(J(this.state) as never, undefined, this.unsent as never); }
  get items(): S[] { return this.lib.data.n.items ?? []; }
  write(items: S[]) {
    this.wear(); const was = this.lib.data.n, t = Date.now(); this.lib = lib(items);
    if (this.old) this.wat = { app: t }; else crdt.touched("n", was, this.lib.data.n, (row, cell) => { this.wat[`${row} ${cell}`] = t; }); // 2.8.7: one time for the whole app, which this version reads as the time of each cell it has none for
    clock += 1000;
  }
  async sync() {
    this.wear();
    const s = this.store(), now = Date.now(), at = (p: unknown[], c: string) => { const t = p[0] === "data" ? this.wat[`${JSON.stringify(p)} ${c}`] ?? this.wat.app : undefined; return t === undefined || this.old ? t : Math.min(t, now); };
    const e = this.code.edit(s, this.base, this.lib, at);
    if (!this.old && e.times.length) { this.unsent = J(e.unsent); this.state = J(s.getMergeableContent()); }
    if (files) await (this.old ? (v287 as any).folder.syncFolder : syncFolder)(folder(files), s, this.base);
    else if (program) await round(this, s);
    else { if (relay) this.code.take(s, J(relay) as never); relay = J(this.code.wire(s)); }
    const m = this.store();
    if (this.old) this.code.take(m, this.code.wire(s) as never); else this.code.take(m, this.code.own(s) as never, undefined, { own: true });
    this.lib = this.base = J(this.code.snapshot(m)) as S; this.code.compact(m);
    this.state = J(m.getMergeableContent()); this.unsent = []; this.wat = {}; clock += 1000;
  }
  asked() { this.wear(); return this.code.conflicts(this.code.load(J(this.state) as never)); }
  image() { return J({ lib: this.lib, base: this.base, state: this.state, unsent: this.unsent, wat: this.wat, made: [...this.kept.made], seen: this.seen }); }
  load(x: any) { this.runs++; Object.assign(this, { seen: x.seen, lib: x.lib, base: x.base, state: x.state, unsent: x.unsent, wat: x.wat, kept: { made: new Set(x.made), ws: {} } }); }
}

// How wrong a clock gets, and how long all then waits with right clocks before the last rounds (a cell from a clock ahead is held until its time comes).
const CLASS = { hours: [[0, 0, 7200e3, -7200e3], DAY], days: [[0, 0, 2 * DAY, -2 * DAY], 3 * DAY], months: [[0, 0, 40 * DAY, -40 * DAY, 200 * DAY, -200 * DAY], 201 * DAY] } as const;
const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const [, , , decode] = getHlcFunctions();
/** "old image": the device syncs, then goes back to its image from 2.8.7 and updates again; with a text, one is typed on 2.8.7 before that (`ms`: into which entry). */
/** One step ("update": all sync, then go from 2.8.7 to this version): who, what, and the entry, text, ms the clock is off or time that goes by. */
type Step = [who: string, what: string, id?: string, text?: string, ms?: number];
/** One life. `old`: the first `old` steps run on the released 2.8.7 code; then every device updates and its own store is opened by this one. -1: all of it on 2.8.7. `rightClocks`: the same life with no clock wrong. `route`: how the devices sync. `steps`: these and no random ones. */
async function life(seed: number, old: number, cls: keyof typeof CLASS, images_: boolean | "before", rightClocks = false, route: "relay" | "folder" = "relay", steps?: Step[]) {
  const [OFFS, settle] = CLASS[cls];
  const r = rng(seed * 7919 + 1), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]!;
  clock = T0; relay = undefined; files = route === "folder" ? new Map() : undefined;
  const d = ["a", "b", "c"].slice(0, 2 + (seed % 2)).map((id) => new Dev(id, old ? (v287 as any).crdt : crdt));
  const written = new Set(["seed1", "seed2"]), over = new Set<string>(), log: string[] = [], images = new Map<Dev, any>(), before = new Map<Dev, any>(), atRestore: string[] = [];
  let k = 0, months = false, forgot: string[] | undefined, had: string[] | undefined; // `had`: what was gone for good at the update: in no store, waiting nowhere, in no question
  /** What went wrong so far. Lost: in no list and no question, though nobody who saw it wrote over it or deleted it. Back: written over or deleted knowingly, yet shown again, unasked. */
  const wrong = () => {
    const asked = JSON.stringify(d.flatMap((x) => x.asked().map((c) => [c.other, c.keep]))), there = (v: string) => asked.includes(`"${v}"`);
    return { asked, lost: [...written].filter((v) => !over.has(v) && !d.every((x) => x.items.some((o) => o.t === v) || there(v))), back: d[0]!.items.filter((o) => over.has(o.t) && !there(o.t)).map((o) => o.t as string),
      apart: new Set(d.map((x) => JSON.stringify(x.items.map((o) => JSON.stringify(Object.entries(o).sort())).sort()))).size > 1 };
  };
  /** Texts written over or deleted that a device shows at the update though no store on any device holds anything later for that entry, waiting for a clock or not (its delete may stand there, if the text was written again after it), and none has cleaned deletes away up to its time: 2.8.7 has lost the later edit or delete itself. From here on such a text is a live one, and owed. */
  const forgotten = () => {
    const cells = (row: string, k: string) => d.flatMap((x) => { const t = (x.state as any)[0][0], own = t.j?.[0][row]?.[0][k]; return [...(own ? [own] : []), ...Object.values<any>(t.h?.[0] ?? {}).flatMap(([c]) => (c[`${row}\0${k}`]?.[0] ? [JSON.parse(c[`${row}\0${k}`][0])[1]] : []))]; }) as [string | null, string][];
    const floor = Math.max(0, ...d.flatMap((x) => { const t = (x.state as any)[0][0]; return [...Object.keys(t.f?.[0].f?.[0] ?? {}), ...Object.values<any>(t.h?.[0] ?? {}).flatMap(([c]) => Object.keys(c).filter((k) => k.startsWith("\0") && c[k][0]).map((k) => k.slice(1)))].map(Number); })); // up to here deletes were cleaned away, on some device: nobody can tell any more whether one was this text's
    const { asked } = wrong(), out = new Map<string, string>(); // the text, and the devices that show it
    for (const x of d) for (const o of x.items) if (over.has(o.t) && !asked.includes(`"${o.t}"`) && (() => { const [t, id] = ["t", "id"].map((k) => cells(`["data","n","items",["${o.id}"]]`, k).sort((p, q) => (p[1] < q[1] ? 1 : -1))[0]); return !!t && !!id && decode(t[1])[0] > floor && t[0] === JSON.stringify(o.t) && (id[0] === JSON.stringify(o.id) || (id[0] === null && id[1] < t[1])); })()) out.set(o.t, `${out.get(o.t) ?? ""}${x.id}`);
    for (const v of out.keys()) over.delete(v);
    return [...out].map(([v, on]) => `${v} on ${on}`);
  };
  const update = async () => { for (let i = 0; i < 3; i++) for (const y of d) await y.sync(); /* all up to date before the update; `old` 99: the same life, never updated */ if (old < 99) { const all = JSON.stringify([d.map((y) => [y.state, y.lib]), relay ?? null, [...(files?.values() ?? [])]]); had = [...written].filter((v) => !over.has(v) && !new RegExp(`${v}(?!\\d)`).test(all)); forgot = forgotten(); if (process.env.WHERE) appendFileSync(process.env.WHERE, `${JSON.stringify({ relay: relay ?? null, files: [...(files ?? [])], devices: d.map((x) => ({ id: x.id, lib: x.lib.data.n.items, base: x.base.data.n.items, unsent: x.unsent, state: x.state })) })}\n`); for (const x of d) x.code = crdt; relay = undefined; /* the folder stays as 2.8.7 left it: its readable file can hold the last copy of a text (life 188) */ log.push("UPDATE"); } before.clear(); if (old < 99) for (const [x, i] of images) before.set(x, i); images.clear(); };
  let kept: any;
  for (const x of d) await x.sync();
  const drawn: Step[] = [];
  const go = async ([who, what, id, text, ms = 0]: Step) => {
    drawn.push([who, what, id, text, ms]);
    if (what === "update") return update();
    if (what === "keep") { kept = J([d.map((y) => y.image()), relay ?? null, [...(files ?? [])], !!had]); return; } // `keep`, `drop questions` and `rewind`: only for the test of the check itself
    if (what === "drop questions") { for (const c of [...d.map((y) => y.state), (relay as any)?.crdt]) if (c) delete c[0][0].k; return; } // as 2.8.7 does itself with more than 200 of them, or after a year
    if (what === "rewind") { const [all, r0, f0, then] = kept, same = then === !!had; d.forEach((y, i) => y.load(all[i])); relay = same ? r0 ?? undefined : undefined; if (files) files = new Map(same ? f0 : []); return; }
    const x = d.find((y) => y.id === who)!, was = x.items.find((o) => o.id === id);
    if (what === "edit" && was) { over.add(was.t); written.add(text!); log.push(`${who} edit ${id} ${was.t}>${text}`); x.write(x.items.map((o) => (o === was ? { ...o, t: text } : o))); }
    else if (what === "add") { written.add(text!); log.push(`${who} add ${id} ${text}`); x.write([...x.items, { id, t: text }]); }
    else if (what === "del" && was) { over.add(was.t); log.push(`${who} del ${id} ${was.t}`); x.write(x.items.filter((o) => o !== was)); }
    else if (what === "sync") { log.push(`${who} sync`); await x.sync(); }
    else if (what === "clock") { x.off = rightClocks ? 0 : ms; months ||= Math.abs(x.off) >= 30 * DAY; log.push(`${who} off ${x.off / DAY}d`); }
    else if (what === "wait") { clock += ms; log.push(`wait ${ms / DAY}d`); }
    else if (what === "image") { await x.sync(); images.set(x, x.image()); log.push(`${who} sync+image`); }
    else if (what === "old image" && before.has(x)) {
      await x.sync(); const here = () => JSON.stringify([d.map((y) => [y.state, y.lib]), relay ?? null, [...(files?.values() ?? [])]]), had = (v: string, all: string) => new RegExp(`${v}(?!\\d)`).test(all), then = here();
      x.code = (v287 as any).crdt; x.load(J(before.get(x)));
      const now = here(); atRestore.push(...[...written].filter((v) => had(v, then) && !had(v, now)));
      log.push(`${who} sync, image from before the update put back`);
      const o = text && x.items.length ? x.items[ms % x.items.length]! : undefined;
      if (o) { over.add(o.t); written.add(text!); log.push(`${who} edit ${o.id} ${o.t}>${text} on 2.8.7`); x.write(x.items.map((q) => (q === o ? { ...o, t: text } : q))); }
      x.code = crdt; log.push(`${who} updates`);
    }
    else if (what === "restore" && images.has(x)) { await x.sync(); x.load(J(images.get(x))); log.push(`${who} sync, image put back`); }
  };
  for (const p of steps ?? []) await go(p);
  for (let step = 0; !steps && step < 24; step++) {
    if (old > 0 && step === 12) await go(["", "update"]);
    const x = pick(d), what = pick(["edit", "edit", "add", "del", "sync", "sync", "sync", "clock", "wait", ...(images_ ? ["image", "restore"] : []), ...(images_ === "before" ? (step < 12 ? ["image", "image"] : ["old image", "old image"]) : [])]);
    const one = () => x.items[Math.floor(r() * x.items.length)]!.id as string;
    if ((what === "edit" || what === "del") && !x.items.length) continue;
    await go([x.id, what, what === "edit" || what === "del" ? one() : what === "add" ? `r${k + 1}` : undefined, what === "edit" || what === "add" || (what === "old image" && r() < 0.5) ? `v${++k}` : undefined,
      what === "clock" ? pick([...OFFS]) : what === "wait" ? pick(cls === "months" ? [3600e3, DAY, 20 * DAY, 100 * DAY] : [60e3, 3600e3, DAY]) : what === "old image" ? Math.floor(r() * 5) : undefined]);
  }
  for (const x of d) x.off = 0;
  if (old > 0 && old < 99) for (const x of d) x.code = crdt;
  clock += settle;
  for (let i = 0; i < 3; i++) for (const x of d) await x.sync();
  const { asked, lost, back, apart } = wrong();
  if (process.env.LOG && (apart || lost.length || back.length)) log.push(...d.map((x) => `END ${x.id} ${JSON.stringify(x.items)}`), `ASKED ${asked}`);
  return { lost, apart, back, log, months, had, forgot, asked, atRestore, items: d.map((x) => x.items), drawn, states: d.map((x) => x.state) };
}

/** A life begun on 2.8.7 doesn't owe what was gone for good before the update. All else it owes: what only waits for a clock then, too. */
async function owed(seed: number, old: number, cls: keyof typeof CLASS, images: boolean | "before", rightClocks = false, route: "relay" | "folder" = "relay", steps?: Step[]) {
  const x = await life(seed, old, cls, images, rightClocks, route, steps);
  return { ...x, lost: x.lost.filter((v) => !x.had?.includes(v)) };
}
const N = Number(process.env.N ?? 200), ONE = Number(process.env.SEED ?? 0); // SEED=169 -t "<name>": that life only; RELEASED=-1: all of it on 2.8.7's code; RELEASED=99: that too, with the life's sync before an update
for (const cls of ["hours", "days", "months"] as const) for (const images of [false, true]) for (const old of [0, 12]) for (const route of ["relay", "folder"] as const) {
  const name = `${route === "folder" ? "through a folder, " : ""}${cls}${images ? ", phone images put back" : ""}${old ? ", store 2.8.7 wrote" : ""}`;
  it(`${N} lives, clocks wrong by ${name}: ${old ? "nothing goes that was there at the update" : "nothing gone unasked, devices agree"}`, async () => {
    const bad: ({ seed: number } & Awaited<ReturnType<typeof life>>)[] = [], n = { lost: 0, apart: 0, back: 0 };
    for (let seed = ONE || 1; seed <= (ONE || N); seed++) {
      const x = process.env.RELEASED ? await life(seed, Number(process.env.RELEASED), cls, images, false, route) : await owed(seed, old, cls, images, false, route);
      if (x.lost.length) n.lost++; if (x.apart) n.apart++; if (x.back.length) n.back++;
      if (x.lost.length || x.apart || x.back.length) bad.push({ seed, ...x });
    }
    bad.sort((a, b) => (b.lost.length ? 1 : 0) - (a.lost.length ? 1 : 0) || a.log.length - b.log.length);
    if (process.env.LOG) process.stderr.write(`${name}\n${bad.slice(0, 3).map((b) => `seed ${b.seed} lost ${b.lost} apart ${b.apart} back ${b.back}\n  ${b.log.join("\n  ")}`).join("\n")}\n`);
    process.stderr.write(`LIVES ${name} ${JSON.stringify(n)}\n`);
    expect(n).toEqual({ lost: 0, apart: 0, back: 0 });
  }, 900_000);
}

/** HOURS=8 OUT=<file> -t "the long run": new lives until the time is up, also after a find. Once a minute: how far, the memory, and the finds by kind. The closing line begins with "no other loss", RED or CUT SHORT; none of them: it was killed, and proves nothing. */
it.runIf(process.env.HOURS)("the long run", async () => {
  const ms = Number(process.env.HOURS) * 3600e3, real = () => performance.now(), run = tally(ms, real), say = (t: string) => { appendFileSync(process.env.OUT!, `${t}\n`); };
  let told = real();
  for (let seed = Number(process.env.FROM ?? 1000); run.going(); seed++) // FROM=169: begins with a history that is known to lose
    for (const cls of ["hours", "days", "months"] as const) for (const images of [false, true]) for (const old of [0, 12]) for (const route of ["relay", "folder"] as const) {
    if (!run.going()) break;
    await new Promise((ok) => setImmediate(ok)); // the test runner hears that it lives
    const x = await owed(seed, old, cls, images, false, route), bad = x.lost.length + x.back.length + +x.apart, clean = bad ? await owed(seed, old, cls, images, true, route) : x, right = () => clean, is = run.add(x, right);
    const find = is === "ok" ? undefined : run.listed(is, `${route === "folder" ? "through a folder, " : ""}${cls}${images ? ", phone images put back" : ""}${old ? ", store 2.8.7 wrote" : ""}`, seed, x, right);
    if (find) say(find);
    if (real() - told > 60_000) { told = real(); say(`so far ${JSON.stringify(run.n)} ${Math.round(process.memoryUsage().rss / 2 ** 20)} MB, ${run.kinds().length} kinds`); }
  }
  [...run.kinds(), ...run.end()].forEach(say);
  expect(run.verdict()).toBe("NO OTHER LOSS");
}, 2 ** 31 - 1);

/** Life 4274 as it was found on 23 December (two devices, clocks two hours wrong, through a folder): a's own sync at the 20th step put the old v2 back over the v9 just typed. The long run must be able to see this; red on d7ce77d90. */
const HOUR2 = 7200e3, KNOWN: Step[] = [["b", "del", "s1"], ["b", "edit", "s2", "v1"], ["a", "edit", "s1", "v2"], ["a", "clock", undefined, undefined, HOUR2], ["a", "del", "s2"], ["a", "sync"], ["a", "clock", undefined, undefined, -HOUR2], ["b", "sync"], ["b", "add", "r3", "v3"], ["b", "del", "r3"],
  ["b", "edit", "s1", "v4"], ["b", "del", "s1"], ["b", "edit", "s2", "v5"], ["b", "edit", "s2", "v6"], ["b", "edit", "s2", "v7"], ["a", "sync"], ["b", "edit", "s2", "v8"], ["a", "image"], ["a", "edit", "s1", "v9"], ["a", "sync"], ["a", "restore"], ["b", "wait", undefined, undefined, 3600e3], ["b", "add", "r10", "v10"], ["a", "edit", "s1", "v11"]];
for (const [route, right] of [["folder", false], ["folder", true], ["relay", false]] as const) it(`the known fault, life 4274 through a ${route}${right ? ", right clocks" : ""}: nothing gone unasked`, async () => {
  const x = await life(4274, 0, "hours", true, right, route, KNOWN);
  expect({ lost: x.lost, back: x.back, apart: x.apart }, x.log.join("\n")).toEqual({ lost: [], back: [], apart: false });
});

/** The check itself: everything is put back to before the last edit on every device, so that edit is lost and the text it replaced is back. It must say so, also when one text's name begins like the other's. */
for (const [gone, stays] of [["v12", "v1"], ["v1", "v12"]] as const) for (const route of ["relay", "folder"] as const) {
  it(`the check sees that ${gone} is lost while ${stays} stays, ${route}`, async () => {
    const x = await life(2, 0, "months", false, false, route, [["a", "add", "r5", stays], ["a", "sync"], ["b", "sync"], ["", "keep"], ["a", "edit", "s1", gone], ["a", "sync"], ["b", "sync"], ["", "rewind"]]);
    expect([x.lost, x.back, x.apart]).toEqual([[gone], ["seed1"], false]);
  });
  it(`the check sees that ${gone}, waiting for a clock at the update, is lost and ${stays} back, ${route}`, async () => {
    const x = await owed(2, 12, "months", false, false, route, [["a", "edit", "s1", stays], ["a", "sync"], ["b", "sync"], ["", "keep"], ["a", "clock", "", "", 200 * DAY], ["a", "edit", "s1", gone], ["a", "sync"], ["b", "sync"], ["a", "clock", "", "", 0], ["a", "sync"], ["", "update"], ["", "rewind"]]);
    expect([x.lost, x.back, x.apart, x.forgot]).toEqual([[gone], [stays], false, []]);
  });
}

it("the check sees that 2.8.7 itself wrote a deleted text again through the folder, and only then forgives it", async () => { // life 228
  const steps: Step[] = [["a", "edit", "s2", "v1"], ["a", "sync"], ["a", "del", "s2"], ["a", "clock", "", "", -7200e3], ["", "update"]], x = await owed(228, 12, "hours", false, false, "folder", steps), y = await owed(228, 12, "hours", false, false, "relay", steps);
  expect([x.back, x.forgot]).toEqual([[], ["v1 on ab"]]);
  expect([y.back, y.forgot]).toEqual([[], []]);
  const z = await owed(228, 12, "hours", false, false, "relay", [["a", "edit", "s2", "v1"], ["a", "sync"], ["b", "sync"], ["", "keep"], ["a", "clock", "", "", 200 * DAY], ["a", "del", "s2"], ["a", "sync"], ["b", "sync"], ["a", "clock", "", "", 0], ["a", "sync"], ["", "update"], ["", "rewind"]]);
  expect([z.back, z.forgot]).toEqual([["v1"], []]); // the delete waits, later than the text: not forgiven
});

it("the check sees a deleted text come back though its delete was cleaned away before the update", async () => {
  const x = await owed(229, 12, "months", false, false, "relay", [["a", "add", "r5", "v1"], ["a", "sync"], ["b", "sync"], ["c", "sync"], ["", "keep"], ["b", "clock", "", "", -300 * DAY], ["a", "del", "r5"], ["a", "sync"], ["c", "sync"], ["a", "wait", "", "", 201 * DAY], ["c", "sync"], ["a", "sync"], ["c", "sync"], ["b", "sync"], ["a", "sync"], ["c", "sync"], ["", "drop questions"], ["", "update"], ["", "rewind"]]);
  expect([x.back, x.forgot]).toEqual([["v1"], []]); // at the update b still shows v1; of the delete only the floor is left, waiting for b's clock
});

/** What went wrong in the lives found by counting, cut down to the steps that matter, so each stays guarded without the search. Three devices for an odd seed, two for an even one; `v`: the text that was lost, or came back. */
const SHORT: [seed: number, v: string, why: string, steps: Step[]][] = [
  [60, "v5", "an edit after an image takes the time of a delete made since", [["b", "edit", "s1", "v2"], ["a", "edit", "s1", "v3"], ["b", "image"], ["b", "del", "s1"], ["b", "clock", "", "", -200 * DAY], ["b", "restore"], ["b", "edit", "s1", "v5"]]],
  [5813, "v5", "an edit after an image takes the time of a delete made since, with the clock put back before the image", [["c", "edit", "s1", "v1"], ["c", "sync"], ["a", "sync"], ["a", "clock", "", "", -200 * DAY], ["a", "image"], ["a", "del", "s1"], ["a", "restore"], ["a", "edit", "s1", "v5"]]],
  [4274, "v9", "an edit after an image takes the time of an earlier one, and its question that one's place", [["a", "clock", "", "", -40 * DAY], ["a", "edit", "s1", "v2"], ["a", "sync"], ["a", "clock", "", "", -200 * DAY], ["b", "del", "s1"], ["b", "sync"], ["a", "image"], ["a", "edit", "s1", "v9"], ["a", "restore"], ["a", "edit", "s1", "v11"]]],
  [9349, "v5", "an edit meets a delete of which only one part has come in, the rest waiting for the clock", [["b", "image"], ["a", "edit", "s1", "v2"], ["a", "sync"], ["a", "clock", "", "", -200 * DAY], ["a", "del", "s1"], ["a", "sync"], ["b", "clock", "", "", -40 * DAY], ["b", "edit", "s1", "v5"], ["b", "restore"]]],
  [20365, "v1", "a text waits for the clock over one's own, begun on 2.8.7, which asked and lost the question", [["a", "clock", "", "", 200 * DAY], ["c", "edit", "s2", "v1"], ["a", "sync"], ["a", "edit", "s2", "v3"], ["a", "clock", "", "", -40 * DAY], ["c", "sync"], ["", "update"], ["c", "edit", "s1", "v6"]]],
  [2051, "v5", "a phone held an entry back before its image came back; meanwhile the entry was deleted and the delete cleaned away", [["c", "image"], ["b", "add", "r5", "v5"], ["b", "sync"], ["c", "clock", "", "", -200 * DAY], ["c", "restore"], ["b", "del", "r5"]]],
];
for (const [seed, v, why, steps] of SHORT) for (const route of ["relay", "folder"] as const) it(`cut short from life ${seed}, ${route}: ${why}`, async () => {
  const { lost, back, apart, asked } = await owed(seed, steps.some((x) => x[1] === "update") ? 12 : 0, "months", true, false, route, steps);
  expect({ lost, back, apart }).toEqual({ lost: [], back: [], apart: false });
  if (seed !== 2051 && !(seed === 20365 && route === "folder")) expect(asked).toContain(`"${v}"`); // the text is asked about, not merely forgiven (2051: deleted knowingly; 20365 through a folder: 2.8.7 loses the other text itself, v1 is simply there)
}, 60_000);

/** The lives found one by one, by name. A text gone for good before the update is not forgiven here; only one 2.8.7 itself had brought back counts as live from then on (`forgotten`). */
for (const [seed, cls, images, old] of [[169, "months", true, 0], [60, "months", true, 0], [4274, "hours", true, 0], [5813, "days", true, 0], [21, "months", true, 0], [79, "months", false, 0], [21, "months", true, 12], [79, "months", false, 12]] as const) for (const route of ["relay", "folder"] as const)
  it(`by name: life ${seed}, ${cls}${images ? ", image put back" : ""}${old ? ", begun with 2.8.7" : ""}, ${route}: nothing gone unasked, devices agree`, async () => {
    const x = await life(seed, old, cls, images, false, route);
    expect({ lost: x.lost, back: x.back, apart: x.apart }, x.log.join("\n")).toEqual({ lost: [], back: [], apart: false });
  });

/** LIST=<json: lives found earlier, with their steps> OUT=<file>: each one with those very steps, and as this driver draws the seed. One line each. */
it.runIf(process.env.LIST)("the listed lives", async () => {
  for (const q of JSON.parse(readFileSync(process.env.LIST!, "utf8")) as { seed: number; cls: keyof typeof CLASS; images: boolean; old: number; was: string; steps: Step[] }[])
    for (const route of ["relay", "folder"] as const) for (const steps of [q.steps, undefined]) {
      const x = await owed(q.seed, q.old, q.cls, q.images, false, route, steps), { lost, back, apart, had, forgot, log } = x;
      appendFileSync(process.env.OUT!, `${JSON.stringify({ seed: q.seed, cls: q.cls, images: q.images, old: q.old, was: q.was, route, steps: steps ? "same" : "drawn", lost, back, apart, had, forgot, ...((lost.length || back.length || apart) && { log }) })}\n`);
    }
}, 7_200_000);
/** PART=20000-20624 CLS=months ROUTE=relay OUT=<file>: every seed four ways (image or not, begun on 2.8.7 or not). A line for each find, and one at the end; without that one the part proves nothing. */
it.runIf(process.env.PART)("one part of many", async () => {
  const [from, to] = process.env.PART!.split("-").map(Number) as [number, number], cls = process.env.CLS as keyof typeof CLASS, route = process.env.ROUTE as "relay" | "folder", n = { lives: 0, lost: 0, back: 0, apart: 0 }, say = (x: object) => appendFileSync(process.env.OUT!, `${JSON.stringify(x)}\n`);
  for (let seed = from; seed <= to; seed++) for (const images of [false, true]) for (const old of [0, 12]) {
    const { lost, back, apart, log } = await owed(seed, old, cls, images, false, route); n.lives++;
    if (lost.length) n.lost++; if (back.length) n.back++; if (apart) n.apart++;
    if (lost.length || back.length || apart) say({ seed, cls, images, old, route, lost, back, apart, log });
  }
  say({ done: process.env.PART, cls, route, ...n });
}, 7_200_000);

/** BEFORE=<seeds, 0-299> ROUTE=relay|folder OUT=<file>: lives begun on 2.8.7 in which a device goes back to its image from before the update, next to others already on this version. A right clock, and wrong ones. `atRestore`: in no store any more right after the image came back. */
it.runIf(process.env.BEFORE)("an image from before the update", async () => {
  const [from, to] = process.env.BEFORE!.split("-").map(Number) as [number, number], route = process.env.ROUTE as "relay" | "folder", say = (x: object) => appendFileSync(process.env.OUT!, `${JSON.stringify(x)}\n`);
  for (const [name, cls, right] of [["right", "days", true], ["hours", "hours", false], ["days", "days", false], ["months", "months", false]] as const) {
    const n = { lives: 0, withOldImage: 0, typedOn287: 0, before: 0, lost: 0, back: 0, apart: 0, questions: 0 };
    for (let seed = from; seed <= to; seed++) {
      const x = await owed(seed, 12, cls, "before", right, route), { lost, back, apart, log, had, forgot } = x, put = log.some((l) => l.includes("before the update put back"));
      n.lives++; if (put) n.withOldImage++; if (log.some((l) => l.endsWith("on 2.8.7"))) n.typedOn287++; if (had?.length || forgot?.length) n.before++; if (x.asked !== "[]" && x.asked.length > 2) n.questions++;
      if (lost.length) n.lost++; if (back.length) n.back++; if (apart) n.apart++;
      if (lost.length || back.length || apart) say({ seed, clocks: name, route, put, lost, back, apart, atRestore: x.atRestore, had, forgot, log });
    }
    say({ done: process.env.BEFORE, clocks: name, route, ...n });
  }
}, 7_200_000);

/** SHORTEN=79,12,months,false,folder OUT=<file>: a life that loses something, with every step taken out that the loss doesn't need; and what those steps do with right clocks, over the other route and on 2.8.7 alone. */
it.runIf(process.env.SHORTEN)("a life cut short", async () => {
  const [seed, old, cls, images, route] = process.env.SHORTEN!.split(",") as [string, string, keyof typeof CLASS, string, "relay" | "folder"], n = Number(seed), say = (x: object) => appendFileSync(process.env.OUT!, `${JSON.stringify(x)}\n`);
  const run = (steps?: Step[], o = Number(old), right = false, by = route) => owed(n, o, cls, images === "before" ? "before" : images === "true", right, by, steps), bad = (x: Awaited<ReturnType<typeof run>>) => x.lost.length > 0 || x.back.length > 0 || x.apart;
  const whole = await run(); let steps = whole.drawn;
  say({ whole: whole.lost, back: whole.back, apart: whole.apart, had: whole.had, forgot: whole.forgot, log: whole.log, replay: bad(await run(steps)) });
  for (let again = true; again; ) { again = false;
    for (let size = 4; size; size--) for (let i = steps.length - size; i >= 0; i--) { const less = steps.filter((_, k) => k < i || k >= i + size); if (bad(await run(less))) { steps = less; again = true; } } }
  for (const [name, o, right, by] of [["as found", Number(old), false, route], ["right clocks", Number(old), true, route], ["the other route", Number(old), false, route === "folder" ? "relay" : "folder"], ["2.8.7 alone", 99, false, route], ["this version alone", 0, false, route]] as const) {
    const x = await run(steps.filter((q) => q[1] !== "update" || o), o, right, by); say({ [name]: { lost: x.lost, back: x.back, apart: x.apart, had: x.had, forgot: x.forgot, items: x.items, asked: x.asked, log: x.log } });
  }
  say({ steps });
}, 7_200_000);

/** SAME=<seeds> OUT=<file>, with BEFORE=<seeds> for the image from before the update: each life over the stand-in in memory and over the real relay program (scripts/relay.mts, real HTTP on 127.0.0.1, a free port), and the ends compared.
 * The stand-in runs twice, so a life that isn't the same by itself shows. DROPS=5: the relay loses every fifth write and says yes: the comparison must see that. */
it.runIf(process.env.SAME)("the stand-in and the real relay end the same", async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-lives-")); process.env.RELAY_RATE = "1000000000";
  const { relay: r } = await import("../scripts/relay.mts" as string), say = (x: object) => appendFileSync(process.env.OUT!, `${JSON.stringify(x)}\n`), n = { lives: 0, same: 0, differ: 0, failed: 0, notItself: 0, lostStandIn: 0, lostProgram: 0, writes: 0 };
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${r.address().port}`, range = (t = "1-0") => { const [a, b] = t.split("-").map(Number) as [number, number]; return Array.from({ length: b - a + 1 }, (_, i) => a + i); };
  const end = (x: Awaited<ReturnType<typeof life>>) => ({ items: x.items.map((d) => d.map((o) => JSON.stringify(Object.entries(o).sort())).sort()), asked: (JSON.parse(x.asked) as unknown[]).map((q) => JSON.stringify(q)).sort(), lost: x.lost, back: x.back, apart: x.apart });
  const lives = [...range(process.env.SAME).flatMap((seed) => (["hours", "days", "months"] as const).flatMap((cls) => [false, true].flatMap((images) => [0, 12].map((old) => [seed, old, cls, images, false] as const)))),
    ...range(process.env.BEFORE).flatMap((seed) => ([["days", true], ["hours", false], ["days", false], ["months", false]] as const).map(([cls, right]) => [seed, 12, cls, "before", right] as const))];
  try {
    for (const [seed, old, cls, images, right] of lives) {
      program = undefined; const a = await owed(seed, old, cls, images, right), again = await owed(seed, old, cls, images, right), who = { seed, old, cls, images, right }; n.lives++;
      if (a.lost.length || a.back.length || a.apart) n.lostStandIn++;
      if (JSON.stringify(end(a)) !== JSON.stringify(end(again))) { n.notItself++; say({ notItself: who, a: end(a), again: end(again) }); }
      program = url; code2 = sync.newCode(); drops = Number(process.env.DROPS ?? 0);
      const b = await owed(seed, old, cls, images, right).catch((e: Error) => e);
      if (b instanceof Error) { n.failed++; say({ failed: who, why: b.message, log: a.log }); continue; }
      if (b.lost.length || b.back.length || b.apart) n.lostProgram++;
      if (JSON.stringify(end(a)) === JSON.stringify(end(b))) n.same++; else { n.differ++; say({ differ: who, standIn: end(a), program: end(b), log: b.log }); }
    }
  } finally { program = undefined; r.close(); rmSync(process.env.RELAY_DIR!, { recursive: true, force: true }); }
  say({ done: process.env.SAME, before: process.env.BEFORE, on: "stand-in in memory against scripts/relay.mts over HTTP", ...n, writes: sent });
}, 7_200_000);

/** FIXSYNC and the build before it (from git), for the smallest case the lives found. */
async function preFix(): Promise<Code> {
  const dir = mkdtempSync(join(tmpdir(), "pre-")), out = join(import.meta.dirname, `.pre-${process.pid}.mjs`);
  try {
    execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["archive", "2166f6664^", "packages"], { maxBuffer: 1 << 29 }) });
    writeFileSync(join(dir, "entry.ts"), 'export * from "./packages/runtime/session/crdt";');
    await build({ entryPoints: [join(dir, "entry.ts")], outfile: out, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], packages: "external", logLevel: "error",
      plugins: [{ name: "u", setup: (b) => b.onResolve({ filter: /^@utopia\// }, (x) => b.resolve(`./packages/${x.path.slice(8)}`, { resolveDir: dir, kind: x.kind })) }] });
    return await import(/* @vite-ignore */ out);
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(out, { force: true }); }
}
const pre = await preFix();
for (const [name, code, off, wait] of [["this code", crdt, -200, 201], ["this code, no long wait after", crdt, -200, 1], ["this code, two days behind", crdt, -2, 3], ["control: clock right", crdt, 0, 201], ["before FIXSYNC", pre, -200, 201]] as [string, Code, number, number][])
  (code === pre ? it.fails : it)(`${name}: a phone whose clock is ${-off} days behind takes in a new entry; it is deleted elsewhere: it stays deleted`, async () => {
    clock = T0; relay = files = undefined;
    const [a, b, c] = ["a", "b", "c"].map((x) => new Dev(x, code)) as [Dev, Dev, Dev];
    for (const x of [a, b, c]) await x.sync();
    c.off = off * DAY;
    a.write([...a.items, { id: "r2", t: "new" }]); await a.sync();
    a.write(a.items.filter((o) => o.id !== "r2")); await c.sync();
    c.off = 0; clock += wait * DAY;
    for (let i = 0; i < 3; i++) for (const x of [a, b, c]) await x.sync();
    expect([a, b, c].map((x) => x.items.map((o) => o.id).sort())).toEqual([["s1", "s2"], ["s1", "s2"], ["s1", "s2"]]);
  });
