// A device on the older app edits rows the newer device has upgraded: `title` became `name` (crdt.ts `renamed`, ADR 0135).
// Random edits, deletes, syncs and an upgrade at any moment, over two devices and one relay. A version is lost when nobody who replaced it had seen it and it is
// neither in place nor an open conflict; a row is mixed when the old field is still live beside the new one after everything synced.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { migrateData, type Step } from "@utopia/spec/src/migrate";

type Crdt = typeof crdt;
type Row = Record<string, string>;
type Lib = { apps: Record<string, unknown>; data: { t: { items: Row[]; $version?: number } } };
type Dev = { code: Crdt; id: string; field: "title" | "name"; lib: Lib; base: Lib; at: number; state?: crdt.Content };
const T0 = 1_700_000_000_000, CASES = Number(process.env.OLDEDIT_CASES) || 300, FROM = Number(process.env.OLDEDIT_FROM) || 0; // set OLDEDIT_CASES for thousands, OLDEDIT_FROM to split them over runs
const steps = [{ do: "rename", from: "/items/*/title", to: "/items/*/name" }];
const file = (v: number) => ({ name: "T", messages: [], utopia: { id: "t", ...(v > 1 && { dataVersion: v, migrations: { "2": steps } }) } });

let before: Crdt | undefined, dir = "";
const BEFORE = process.env.OLDEDIT_BEFORE; // a commit to count the same seeds on, for comparing
beforeAll(async () => {
  dir = mkdtempSync(join(import.meta.dirname, "../../packages/runtime/session/.old-")); // beside the real one, so its imports resolve
  const at = async (ref: string, name: string) => {
    writeFileSync(join(dir, name), execFileSync("git", ["show", `${ref}:packages/runtime/session/crdt.ts`], { encoding: "utf8" }));
    return (await import(/* @vite-ignore */ join(dir, name))) as Crdt;
  };
  if (BEFORE) before = await at(BEFORE, "before.ts");
}, 60_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

const rnd = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** `script`: steps by hand instead of random ones. */
function play(seed: number, script?: string[], mine: Crdt = crdt) {
  const r = rnd(seed), pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)], log: string[] = [];
  const base: Lib = { apps: { t: file(1) }, data: { t: { items: [{ id: "a", title: "A0", note: "n" }, { id: "b", title: "B0", note: "n" }] } } };
  const dev = (code: Crdt, id: string): Dev => ({ code, id, field: "title", lib: base, base, at: T0 });
  const A = dev(mine, "newer"), B = dev(mine, "older"), written = new Map<string, number>(), seen = new Set<string>(), blank: { at: number; text: string }[] = [];
  let relay: crdt.Content | undefined, now = T0, n = 0, upgraded = false;
  const round = (d: Dev) => {
    vi.setSystemTime(now += 1);
    d.code.identify(d.id, d.id);
    const s = d.state ? d.code.load(d.state) : d.code.seed(d.base);
    d.code.edit(s, d.base, d.lib, () => d.at);
    if (relay) d.code.take(s, { crdt: relay }, now);
    relay = structuredClone(d.code.wire(s, now).crdt);
    const m = d.code.load(d.state);
    d.code.take(m, d.code.wire(s, now), now);
    d.state = structuredClone(m.getMergeableContent());
    d.lib = d.base = d.code.snapshot(m) as Lib;
    return m;
  };
  const act = (a: string) => {
    const [who, what, id] = a.split(" "), d = who === "A" ? A : B, items = structuredClone(d.lib.data?.t?.items ?? []), row = items.find((x) => x.id === id);
    vi.setSystemTime(now += 1000);
    if (what === "sync") return void round(d);
    if (what === "up") { // the newer app opens: what runtime.ts `migrate` does to the data
      upgraded = true;
      A.field = "name";
      A.lib = { apps: { t: file(2) }, data: { t: { $version: 2, items: items.map(({ title, ...x }) => ({ ...x, ...((x.name ?? title) !== undefined && { name: x.name ?? title }) }) as Row) } } };
      A.at = now;
      return;
    }
    const v = `v${++n}`;
    if (what === "add") items.push({ id: `n${n}`, [d.field]: v, note: "n" });
    else if (!row) return;
    else {
      if (row[d.field] !== undefined) seen.add(row[d.field]); // looked at, then replaced or removed on purpose
      if (what === "del" && d === B && row.name !== undefined) { seen.add(row.name); blank.push({ at: log.length - 1, text: row.name }); } // it held this text when it deleted the whole item, though its screen shows that field blank
      if (what === "del") items.splice(items.indexOf(row), 1); else row[d.field] = v;
    }
    if (what !== "del") written.set(v, now);
    d.lib = { ...d.lib, data: { t: { ...d.lib.data.t, items } } };
    d.at = now;
  };
  const todo = script ?? Array.from({ length: 4 + Math.floor(r() * 9) }, () => { const who = pick(["A", "B"]); return `${who} ${pick(["edit", "edit", "edit", "sync", "sync", "add", "del", ...(who === "A" ? ["up", "up"] : [])])} ${pick(["a", "b"])}`; });
  for (const a of todo) { if (a.startsWith("A up") && upgraded) continue; log.push(a); act(a); }
  if (!upgraded) { log.push("A up"); act("A up"); }
  let m = round(A);
  for (let i = 0; i < 3; i++) { round(B); m = round(A); }
  const items = A.lib.data?.t?.items ?? [], shown = new Set(items.map((x) => x.name)), kept = new Set(mine.open(m).flatMap((c) => [c.other, c.keep]));
  return { log, blank, store: m, items, conflicts: mine.open(m), lost: [...written.keys()].filter((v) => !seen.has(v) && !shown.has(v) && !kept.has(v)), hidden: [...written.keys()].filter((v) => !seen.has(v) && !shown.has(v)), mixed: items.filter((x) => "title" in x) };
}

describe("an edit from a device on the older version", () => {
  it("made after the upgrade shows under the new name", () => {
    const { items, conflicts } = play(0, ["A up", "A sync", "B sync", "B edit a", "B sync"]);
    expect(items.find((x) => x.id === "a")).toEqual({ id: "a", name: "v1", note: "n" });
    expect(conflicts.filter((c) => c.cell === "name")).toEqual([expect.objectContaining({ keep: "v1", other: "A0" })]); // that device showed a blank there: what it wrote over is kept
  });
  it("older than an edit of the new field is kept as an open conflict", () => {
    const { items, conflicts } = play(0, ["A up", "A sync", "B sync", "B edit a", "A edit a", "B sync"]);
    expect(items.find((x) => x.id === "a")).toEqual({ id: "a", name: "v2", note: "n" });
    expect(conflicts).toContainEqual(expect.objectContaining({ cell: "name", keep: "v2", other: "v1" }));
  });
  it("made before the upgrade and synced after it is an open conflict; choosing it shows it under the new name", () => {
    const { items, conflicts, store } = play(0, ["B edit a", "A up", "A sync", "B sync"]), row = () => (crdt.snapshot(store) as Lib).data.t.items.find((x) => x.id === "a");
    expect(items.find((x) => x.id === "a")).toEqual({ id: "a", name: "A0", note: "n" });
    const c = conflicts.find((x) => x.other === "v1")!;
    crdt.resolve(store, c.id!, "other");
    expect(row()).toEqual({ id: "a", name: "v1", note: "n" });
    expect(crdt.open(store).filter((x) => x.cell === "name")).toEqual([]); // the person chose: not asked again
  });
  it.each([
    ["v3", "A add b, A up a, B edit b, A edit b, A edit a, A sync b, B sync b, B sync b, B sync a, B del b"],
    ["v2", "B edit b, B sync b, A up a, A edit b, B edit a, B sync b, B sync a, A sync b, B sync b, A sync a, B del b"],
    ["v1", "A edit b, B del b, A up b, A sync a, B add a, B edit a, B sync b, B del b, A add b, A edit a"],
    ["v1", "A up a, A edit a, A sync b, B add b, B sync a, B del a, A sync a, B del b"],
    ["v3", "B add a, A edit a, A up a, A edit a, A sync a, B sync b, B edit b, B del a, A edit b"],
    ["v3", "A edit a, A up a, B add a, A edit b, A sync b, A edit a, B sync b, B del b, B del b"],
  ])("%s goes only because the older device deleted the item that held it: %s", (text, history) => {
    const all = history.split(", "), p = play(0, all), last = p.blank.find((x) => x.text === text)!;
    expect(last).toBeDefined(); // synced to that device before it deleted the item
    const kept = play(0, all.map((a, i) => (i >= last.at && a === all[last.at] ? "B edit none" : a))); // the same history without that delete
    expect([...kept.items.map((x) => x.name), ...kept.conflicts.flatMap((c) => [c.other, c.keep])]).toContain(text);
  });
  it("an item deleted on the older device before it had the newer text comes back whole or as a conflict", () => {
    const { items, conflicts } = play(0, ["A up", "A edit a", "B del a", "A sync", "B sync"]);
    expect([...items.map((x) => x.name), ...conflicts.flatMap((c) => [c.other, c.keep])]).toContain("v1");
  });
  it(`${CASES} random histories: nothing lost, nothing mixed`, () => {
    const bad: string[] = [], out = process.env.OLDEDIT_OUT, count = (name: string, code: Crdt, keep: boolean) => {
      const sum = { lost: 0, mixed: 0, hiddenAsConflict: 0 };
      for (let n = 1, i = FROM + 1; n <= CASES; n++, i++) {
        const p = play(i, undefined, code);
        sum.lost += +!!p.lost.length; sum.mixed += +!!p.mixed.length; sum.hiddenAsConflict += +!!p.hidden.length;
        if (keep && (p.lost.length || p.mixed.length)) {
          bad.push(`${i}: ${p.log.join(", ")} | lost ${p.lost} | ${JSON.stringify(p.items)}`);
          if (out) appendFileSync(out, `BAD ${bad.at(-1)}\n`);
        }
        if (out && (n % 50 === 0 || n === CASES)) appendFileSync(out, `${name} ${n} cases from ${FROM + 1} ${JSON.stringify(sum)}\n`); // as it goes: a run that is stopped keeps its numbers
      }
    };
    count("now", crdt, true);
    if (before) count(`before (${BEFORE})`, before, false);
    expect(bad.sort((a, b) => a.length - b.length).slice(0, 5)).toEqual([]);
  }, 600_000);
});

type Shape = { name: string; steps: object[]; old: (rows: Row[]) => object; now: (d: any) => Row[] };
const text = (x: any) => x.info?.name ?? (x.first !== undefined ? `${x.first} ${x.last}` : x.name ?? x.title);
const SHAPES: Shape[] = [
  { name: "a list renamed", steps: [{ do: "rename", from: "/items", to: "/things" }], old: (items) => ({ items }), now: (d) => d.things ?? [] },
  { name: "a list moved into an object", steps: [{ do: "move", from: "/items", to: "/box/things" }], old: (items) => ({ items }), now: (d) => d.box?.things ?? [] },
  { name: "a list renamed and its field too", steps: [{ do: "rename", from: "/items", to: "/things" }, { do: "rename", from: "/things/*/title", to: "/things/*/name" }], old: (items) => ({ items }), now: (d) => d.things ?? [] },
  { name: "a field moved into an object", steps: [{ do: "move", from: "/items/*/title", to: "/items/*/info/name" }], old: (items) => ({ items }), now: (d) => d.items ?? [] },
  { name: "a field split in two", steps: [{ do: "split", from: "/items/*/title", to: ["/items/*/first", "/items/*/last"] }], old: (items) => ({ items }), now: (d) => d.items ?? [] },
];
describe.each(SHAPES)("$name: what an older device writes at the old place", ({ steps, old: shape, now: rowsOf }) => {
  const file2 = (v: number) => ({ name: "T", messages: [], utopia: { id: "t", ...(v > 1 && { dataVersion: v, migrations: { "2": steps } }) } });
  /** The newer device upgrades; the older one edits, adds, or both; everything syncs. */
  function run(seed: number) {
    const r = rnd(seed), pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)]!;
    const base = { apps: { t: file2(1) }, data: { t: shape([{ id: "a", title: "A zero", note: "n" }, { id: "b", title: "B zero", note: "n" }]) as any } };
    const dev = (code: Crdt, id: string) => ({ code, id, lib: base as any, base: base as any, at: T0, state: undefined as crdt.Content | undefined, open: [] as crdt.Conflict[] }), A = dev(crdt, "newer"), B = dev(crdt, "older"), log: string[] = [];
    const written = new Set<string>(), seen = new Set<string>();
    let relay: crdt.Content | undefined, t = T0, n = 0, up = false;
    const sync = (d: typeof A) => {
      vi.setSystemTime(t += 1); d.code.identify(d.id, d.id);
      const s = d.state ? d.code.load(d.state) : d.code.seed(d.base);
      d.code.edit(s, d.base, d.lib, () => d.at);
      if (relay) d.code.take(s, { crdt: relay }, t);
      relay = structuredClone(d.code.wire(s, t).crdt);
      d.state = structuredClone(s.getMergeableContent()); d.open = d.code.open(s); d.lib = d.base = d.code.snapshot(s);
    };
    const upgrade = () => { up = true; vi.setSystemTime(t += 1000); const { $backup: _, ...d } = migrateData(A.lib.data.t, { version: 2, steps: { "2": steps as Step[] } }).data as any; A.lib = { apps: { t: file2(2) }, data: { t: d } }; A.at = t; };
    const write = (d: typeof A) => {
      vi.setSystemTime(t += 1000);
      const lib = structuredClone(d.lib), isNew = d === A && up, rows: any[] = isNew ? rowsOf(lib.data.t) : (lib.data.t.items ?? []), v = `v${++n} x`, x = pick([...rows, undefined]);
      const put = (o: any) => { if (!isNew) o.title = v; else if (o.info) o.info.name = v; else if (o.first !== undefined) [o.first, o.last] = v.split(" "); else if (o.name !== undefined) o.name = v; else o.title = v; return o; };
      if (x) { const was = isNew ? text(x) : x.title; if (was) seen.add(was); put(x); }
      else if (isNew) { const like = structuredClone(rows[0]); if (!like) return; rows.push(put({ ...like, id: `n${n}` })); }
      else lib.data.t.items = [...rows, { id: `n${n}`, title: v, note: "n" }];
      written.add(v); d.lib = lib; d.at = t;
    };
    for (let i = 0; i < 8; i++) {
      const what = pick(["A write", "B write", "B write", "A sync", "B sync", "up"]);
      if (what === "up") { if (up) continue; upgrade(); } else (what.endsWith("sync") ? sync : write)(what[0] === "A" ? A : B);
      log.push(what);
    }
    if (!up) upgrade();
    for (let i = 0; i < 3; i++) { sync(A); sync(B); }
    sync(A);
    const rows = rowsOf(A.lib.data.t), said = JSON.stringify(A.open.flatMap((c) => [c.other, c.keep]));
    const lost = [...written].filter((v) => !seen.has(v) && !rows.some((x) => text(x) === v) && !v.split(" ").every((w) => said.includes(w) || rows.some((x) => String(text(x)).split(" ").includes(w))));
    return { log, rows, lost, torn: rows.filter((x) => x.note !== "n" || !text(x) || ("title" in x && steps.some((s: any) => s.from.endsWith("/title")))), left: "items" in A.lib.data.t && !steps.some((s: any) => s.from.startsWith("/items/")) };
  }
  it("300 random histories: shown at the new place or an open conflict, nothing torn", () => {
    const bad: string[] = [];
    for (let i = 1; i <= 300; i++) { const p = run(i); if (p.lost.length || p.torn.length || p.left) bad.push(`${i}: ${p.log.join(", ")} | lost ${p.lost} | torn ${JSON.stringify(p.torn)} | left ${p.left}`); }
    expect(bad.slice(0, 5), `${bad.length} of 300`).toEqual([]);
  }, 60_000);
});
