// Random devices, random edits, any order of talking (REVIEWDATA): lists that are renamed, moved and split by an app update, odd names, removed and restored apps,
// locks turned on and off, workspaces, settled conflicts, offline spells, wrong clocks and a device that dies between keeping the merge and applying it. Afterwards all devices are equal,
// another round changes nothing, and every value ever typed is in place, in a conflict, or was replaced by someone who saw it.
// In some, clocks are set back or ahead and put right while people edit (MERGE_JUMPS=1: in all, 0: in none).
// More runs: MERGE_RUNS=5000 (from seed MERGE_FROM); one failing seed again: MERGE_SEED=<seed>. MERGE_SHRINK=0: only which seeds fail.
import { isDeepStrictEqual } from "node:util";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as current from "@utopia/runtime/session/crdt";
import { applyStep, type Step } from "@utopia/spec/src/migrate";
import { canon } from "@utopia/util/json";

type S = Record<string, any>;
type Crdt = typeof current;
const RUNS = Number(process.env.MERGE_RUNS ?? 100), FIRST = Number(process.env.MERGE_SEED ?? process.env.MERGE_FROM ?? 1);
const T0 = 1_700_000_000_000, DAY = 864e5, APP = "n";
const STEPS: Step[] = [{ do: "move", from: "/items", to: "/tasks" }, { do: "rename", from: "/tasks/*/t", to: "/tasks/*/title" }, { do: "rename", from: "/note", to: "/memo" }, { do: "split", from: "/people/*/name", to: ["/people/*/first", "/people/*/last"] }];
const FILE = [{ name: "Notes", utopia: { id: APP } }, { name: "Notes", utopia: { id: APP, dataVersion: 2, migrations: { 2: STEPS } } }];
const upgraded = (d: S): S => ({ ...STEPS.reduce((x, s) => applyStep(x, s), d), $version: 2 });
const BASE: S = {
  order: [APP], apps: { [APP]: FILE[0] }, grants: { [APP]: true },
  data: { [APP]: { $version: 1, note: "base-note", items: [{ id: "a", t: "base-a", sub: [{ id: 1, v: "base-s" }] }, { id: "b", t: "base-b" }], people: [{ id: "p", name: "Ada base-p" }], map: { x: "base-x" } } },
  workspaces: { w: { id: "w", owner: "me", name: "base-w", groups: { g: [APP] }, people: { me: ["g"] }, devices: {} } },
};
/** A locked app as the store sees it: one value nobody can look into (here only packed, so that the checks can), new at every save. */
const seal = (data: S, nonce: number): S => ({ $sealed: JSON.stringify([nonce, data]), $k: "k" });
const unseal = (v: S): S => { const data = JSON.parse(v.$sealed)[1]; return v.$edits === undefined ? data : (current.overlay(data, v.$edits) as S); };
/** A lock follows its data (applock.ts `takeLocks`). */
const locked = (lib: S): S => { const { locks: _, ...rest } = lib; return lib.data?.[APP]?.$sealed ? { ...rest, locks: { [APP]: { w: "k" } } } : rest; };
/** As it is stored and sent: text. */
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const tokens = (v: unknown) => new Set(JSON.stringify(v ?? null).match(/\b(?:v\d+x|base-\w+)/g) ?? []);
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

type Dev = { n: number; crdt: Crdt; lib: S; base: S; state?: unknown; at: Record<string, number>; off: number; trash?: S; kept: current.Kept; unsent: current.Unsent[] };
const CLOCKS = [0, 0, 0, 0, -3 * DAY, 4 * 36e5, 2 * DAY], JUMPS = [0, 0, -6e4, -2 * 36e5, -DAY, -365 * DAY, 2 * 36e5, 2 * DAY];

/** One history; `skip` leaves steps out (each step has its own random numbers), which is how a failing one is made small. */
function run(seed: number, skip = new Set<number>(), log: string[] = []) {
  let r = rng(seed);
  const pick = <T,>(l: T[]): T => l[Math.floor(r() * l.length)]!, count = 2 + Math.floor(r() * 3), drifts = r() < 0.3, chatty = r() < 0.6, solo = r() < 0.2, gossip = chatty; // solo: one person at one device, the others only listen
  const files = rng(seed + 1e6)() < 0.3, jumps = rng(seed + 3e6)() < Number(process.env.MERGE_JUMPS ?? 0.3), skewed = drifts || jumps, put = jumps || rng(seed + 2e6)() < 0.3;
  let now = T0, serial = 0, relay: unknown;
  const devs: Dev[] = Array.from({ length: count }, (_, n) => ({ n, crdt: current, lib: BASE, base: BASE, at: {}, kept: { made: new Set(), ws: {} }, unsent: [], off: drifts ? pick(CLOCKS) : 0 }));
  const written = new Set<string>(), replaced = new Set<string>();
  const wear = (d: Dev) => { vi.setSystemTime(now + d.off); d.crdt.identify(`device${d.n}`, `D${d.n}`, d.kept); };
  const trace = (what: string) => process.env.MERGE_TRACE && log.push(`   ${what}: ${devs.map((d) => { const m = d.state ? d.crdt.load(copy(d.state)) : undefined; return `\n     D${d.n} ${canon(d.lib.data)} ${canon(d.lib.workspaces)} open ${JSON.stringify(m ? d.crdt.open(m).map((c) => [c.path, c.other, c.keep]) : [])}`; }).join("")}`);
  const change = (d: Dev, next: S) => {
    const was = tokens(d.lib), is = tokens(next);
    for (const t of was) if (!is.has(t)) replaced.add(t);
    for (const t of is) if (!was.has(t)) written.add(t);
    current.touched(APP, d.lib.data[APP], next.data[APP], (row, cell) => { d.at[`${row} ${cell}`] = now + d.off; });
    d.lib = next;
  };
  const noted = new WeakMap<object, { gone: Set<string>; left: current.Unsent[]; began: S }>(); // as device.ts keeps it
  const edit = (d: Dev, s: ReturnType<Crdt["load"]>, on: object, from: S) => {
    const e = d.crdt.edit(s, from, d.lib, ((p: unknown[], c: string) => (p[0] === "data" ? d.at[`${JSON.stringify(p)} ${c}`] : undefined)) as never) as ReturnType<Crdt["edit"]> | undefined;
    e?.times.forEach((t) => d.kept.made.add(t));
    noted.get(on)?.left.push(...(e?.unsent ?? []));
    return e?.unsent ?? [];
  };
  const open = (d: Dev, out?: "goes" | "went") => {
    const s = d.state ? d.crdt.load(copy(d.state), undefined, d.unsent) : d.crdt.seed(d.base), n = { gone: new Set<string>(), left: [], began: d.lib };
    noted.set(s, n);
    const cells = edit(d, s, s, d.base);
    if (out) n.gone = new Set((out === "goes" ? cells : d.unsent).map((x) => x[3] + x[1]));
    if (out === "goes") { d.unsent = copy(cells); d.state = copy(s.getMergeableContent()); } // stored before it is sent
    return s;
  };
  const commit = (d: Dev, s: ReturnType<Crdt["load"]>, dies = false) => {
    const m = d.crdt.load(d.state && copy(d.state), undefined, d.unsent), n = noted.get(s)!;
    edit(d, s, s, n.began); // what was typed since the round began goes in too, still to be carried
    d.crdt.take(m, copy(d.crdt.own(s)), undefined, { own: true });
    edit(d, m, s, n.began);
    d.crdt.compact(m);
    d.state = copy(m.getMergeableContent());
    const left = n.left.filter((x) => !n.gone.has(x[3] + x[1]));
    d.unsent = dies ? [...d.unsent, ...left] : left;
    if (!dies) { d.base = { order: [], apps: {}, data: {}, grants: {}, ...(d.crdt.snapshot(m) as S) }; d.lib = locked(d.base); d.at = {}; } // dies: the store is kept, the library isn't yet
  };
  const round = (d: Dev, dies = "") => {
    wear(d);
    const s = open(d, "goes");
    if (relay) d.crdt.take(s, copy(relay));
    if (relay && files) { const w = d.crdt.load(); d.crdt.take(w, copy(relay), undefined, { mirror: true }); const f = d.crdt.snapshot(w); d.crdt.edit(s, f, copy(f)); } // a folder: its readable files say nothing new (folder.ts)
    relay = copy(d.crdt.wire(s));
    if (dies !== "sent") commit(d, s, !!dies);
  };
  /** Two tabs of one device: one is on the network while the person types, and the other tab may have a whole round of its own in between. */
  const tabs = (d: Dev, other: boolean) => {
    wear(d);
    const s = open(d, "goes");
    if (relay) d.crdt.take(s, copy(relay));
    relay = copy(d.crdt.wire(s));
    act(d);
    now += 1000;
    if (other) round(d);
    wear(d);
    commit(d, s);
  };
  const near = (a: Dev, b: Dev, lost = false) => {
    wear(a); const w = copy(a.crdt.wire(open(a, "goes")));
    wear(b); const s = open(b, "goes"); b.crdt.take(s, w); const back = copy(b.crdt.wire(s)); commit(b, s);
    if (lost) return; // the caller has it, the answer never came
    wear(a); const s2 = open(a, "went"); a.crdt.take(s2, back); commit(a, s2);
  };
  const act = (d: Dev) => {
    wear(d);
    if (d.lib.data?.[APP]?.$edits !== undefined) { const lib = structuredClone(d.lib); lib.data[APP] = seal(unseal(lib.data[APP]), ++serial); change(d, lib); } // opened first: what rode along is sealed in; History keeps the sealed data as it was (device.ts)
    const next = structuredClone(d.lib), v = () => `v${++serial}x`, what = pick(["add", "add", "title", "title", "del", "order", "sub", "person", "newperson", "note", "map", "unmap", "odd", "clear", "array", "upgrade", "ws", "wsname", "remove", "revoke", "lock"]);
    let x: S | undefined = next.data?.[APP];
    log.push(`${now - T0} D${d.n} ${what}`);
    if (what === "remove") {
      if (x) { d.trash = { app: next.apps[APP], data: x }; delete next.data[APP]; delete next.apps[APP]; next.order = []; next.grants = {}; delete next.locks; }
      else if (d.trash) { next.order = [APP]; (next.apps ??= {})[APP] = d.trash.app; (next.data ??= {})[APP] = d.trash.data; }
      return change(d, locked(next));
    }
    if (what === "revoke") { (next.revoked ??= {})[v()] = 1; return change(d, next); }
    if (what === "ws" || what === "wsname") {
      const w = next.workspaces?.w;
      if (!w) return;
      if (what === "wsname") w.name = v();
      else if (r() < 0.7) w.people[v()] = ["g"];
      else { const k = pick(Object.keys(w.people)); if (k !== "me") delete w.people[k]; }
      return change(d, next);
    }
    if (!x) return;
    const shut = !!x.$sealed;
    if (shut) x = unseal(x);
    if (what === "lock") { next.data[APP] = shut ? x : seal(x, ++serial); return change(d, locked(next)); }
    const two = x.$version === 2, key = two ? "tasks" : "items", t = two ? "title" : "t", list = (Array.isArray(x[key]) ? x[key] : []) as S[], one = list.length ? pick(list) : undefined, who = Array.isArray(x.people) && x.people.length ? pick(x.people as S[]) : undefined;
    if (what === "add") { const id = v(); x[key] = r() < 0.5 ? [...list, { id, [t]: v() }] : [{ id, [t]: v() }, ...list]; }
    else if (what === "title" && one) one[t] = v();
    else if (what === "del" && one) x[key] = list.filter((i) => i !== one);
    else if (what === "order") x[key] = [...list].reverse();
    else if (what === "sub" && one) one.sub = r() < 0.6 || !one.sub?.length ? [...(one.sub ?? []), { id: v(), v: v() }] : one.sub.slice(1);
    else if (what === "person" && who) { if (two) who[pick(["first", "last"])] = v(); else who.name = `${v()} ${v()}`; }
    else if (what === "newperson") x.people = [...(x.people ?? []), two ? { id: v(), first: v(), last: v() } : { id: v(), name: `${v()} ${v()}` }];
    else if (what === "note") x[two ? "memo" : "note"] = v();
    else if (what === "map") x.map = { ...x.map, [pick(["x", "y", "z"])]: r() < 0.7 ? v() : { deep: v() } };
    else if (what === "unmap" && x.map) delete x.map[pick(["x", "y", "z"])];
    else if (what === "odd") { x.odd ??= {}; const k = pick(["", "__proto__", "\0x", "\0o", "constructor", "a/b"]); x.odd = Object.fromEntries([...Object.entries(x.odd).filter(([y]) => y !== k), [k, r() < 0.6 ? v() : pick<unknown>([{}, [], { "": v() }, [{ id: v(), "": 1 }]])]]); }
    else if (what === "clear") x[pick([key, "people"])] = [];
    else if (what === "array") x.tags = [...(x.tags ?? []), v()];
    else if (what === "upgrade" && !two) { next.apps[APP] = FILE[1]; next.data[APP] = x = upgraded(x); }
    if (shut) next.data[APP] = seal(x, ++serial);
    change(d, next);
  };
  const settle1 = (d: Dev) => {
    wear(d);
    const s = open(d), c = d.crdt.open(s)[0];
    if (!c) return;
    const how = pick(["keep", "other"] as const);
    log.push(`${now - T0} D${d.n} settles ${c.path} ${how}`);
    for (const t of tokens([c.other, c.keep])) replaced.add(t); // the person looked at both
    for (const o of d.crdt.open(s)) for (const t of tokens([o.other, o.keep])) replaced.add(t); // a whole record settles together
    d.crdt.resolve(s, c.id!, how);
    const had = tokens(d.lib);
    commit(d, s);
    for (const t of had) if (!tokens(d.lib).has(t)) replaced.add(t); // gone in front of the person who chose
  };
  const n = 6 + Math.floor(r() * 24);
  for (let i = 0; i < n; i++) {
    if (skip.has(i)) continue;
    r = rng(seed * 1000 + i);
    now += pick([1, 1000, 6e4, 36e5]);
    const jump = rng(seed * 1000 + i + 0.5e6);
    if (jumps && !skip.has(n + i) && jump() < 0.25) {
      const e = devs[Math.floor(jump() * count)]!, o = devs[(e.n + 1) % count]!, off = JUMPS[Math.floor(jump() * JUMPS.length)]!;
      if (!solo && jump() < 0.6) { act(e); round(e); round(o); e.off = off; [e, o, e, o].forEach((x, k) => { r = rng(seed * 1000 + i + (k + 1) * 0.1e6); if (!skip.has((k + 2) * n + i)) act(x); }); } // what it sent before is known elsewhere, what it types now is not
      e.off = off;
      log.push(`${now - T0} D${e.n} clock ${off / 36e5} h off`);
    }
    const d = pick(devs), p = r();
    if (p < 0.05) { const e = solo ? devs[0]! : d, other = r() < 0.5; log.push(`${now - T0} D${e.n} two tabs${other ? ", both syncing" : ""}`); tabs(e, other); }
    else if (p < 0.6) act(solo ? devs[0]! : d);
    else if (p < 0.82) { const dies = pick(["", "", "", "", "sent", "kept"]); log.push(`${now - T0} D${d.n} syncs ${dies}`); round(d, dies); }
    else if (p < 0.92 && gossip) { const e = pick(devs); if (e !== d) { const lost = r() < 0.2; log.push(`${now - T0} D${d.n} near D${e.n}${lost ? ", answer lost" : ""}`); near(d, e, lost); } }
    else if (!solo) settle1(d);
    trace("then");
  }
  if (put) for (const d of devs) d.off = 0; // clocks put right at the end
  r = rng(seed);
  const made = canon(devs[0]!.lib);
  if (skewed) now += 8 * DAY;
  const all = () => { for (const d of devs) { now += 1000; round(d); trace(`settling D${d.n}`); } };
  for (let i = 0; i < (skewed ? 6 : 4); i++) { if (skewed && i) now += 4 * DAY; all(); } // a device three days behind lets in last what the others sent
  const before = canon((relay as S).crdt), seen = devs.map((d) => canon(d.lib));
  all();
  const bad: string[] = [];
  devs.forEach((d, i) => { if (canon(d.lib) !== seen[i]) bad.push(`D${i} still changes`); if (!isDeepStrictEqual(JSON.parse(canon(d.lib)), JSON.parse(canon(devs[0]!.lib)))) bad.push(`D${i} differs from D0\n${canon(devs[0]!.lib)}\n${canon(d.lib)}`); });
  if (solo && canon(devs[0]!.lib) !== made) bad.push(`what the one writer had changed\n${made}\n${canon(devs[0]!.lib)}`);
  if (canon((relay as S).crdt) !== before) bad.push("the relay's copy still changes");
  for (const d of devs) {
    wear(d);
    const m = d.crdt.load(copy(d.state)), kept = tokens([d.lib, d.crdt.open(m).map((c) => [c.other, c.keep, c.row])]);
    const lost = [...written, ...tokens(BASE)].filter((t) => !replaced.has(t) && !kept.has(t));
    if (solo && !jumps && d.crdt.open(m).length) bad.push(`D${d.n} has a conflict nobody made: ${JSON.stringify(d.crdt.open(m).map((c) => [c.path, c.other, c.keep]))}`); // (one with its own earlier edit can show up after its clock jumped: too many rather than too few)
    if (lost.length) bad.push(`D${d.n} lost ${lost.join(" ")}\n${canon(d.lib)}\n${JSON.stringify(d.crdt.open(m).map((c) => [c.path, c.other, c.keep]))}`);
  }
  return !bad.length ? { n: 0, text: "" } : { n: jumps ? 6 * n : n, text: `seed ${seed}, ${count} devices (${devs.map((d) => `D${d.n}${d.off ? ` ${d.off}` : ""}`).join(", ")}): ${bad.join("\n")}\n${log.join("\n")}` };
}

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

it(`${RUNS} random histories: equal, at rest and nothing lost`, async () => {
  const failed: string[] = [], one = !!process.env.MERGE_SEED;
  for (let s = FIRST; s < FIRST + (one ? 1 : RUNS); s++) {
    const go = (skip?: Set<number>) => { const log: string[] = []; try { return run(s, skip, log); } catch (x) { return { n: 30, text: `seed ${s}: ${(x as Error).stack?.split("\n").slice(0, 4).join("\n")}\n${log.join("\n")}` }; } };
    let last = go();
    if (!last.text) continue;
    const skip = new Set<number>();
    if (failed.length < 40 && process.env.MERGE_SHRINK !== "0") for (let again = true; again; ) { again = false; for (let i = 0; i < last.n; i++) if (!skip.has(i)) { const e = go(new Set([...skip, i])); if (e.text) { last = e; skip.add(i); again = true; } } }
    failed.push(last.text);
    if (failed.length >= (Number(process.env.MERGE_STOP) || Infinity)) break;
  }
  failed.sort((a, b) => a.length - b.length);
  expect(failed.length ? `${failed.length} failed\n${failed.slice(0, Number(process.env.MERGE_SHOW ?? 3)).join("\n\n")}` : "").toBe("");
}, 3_600_000);
