// An app whose newer version keeps its data in another shape, updated on one device while another was offline: what was typed there in the old shape is in the app in the new one, once, whichever came first.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { clock, cloud, cut, device, image, on, pass, putImage, sync, type Dev } from "./support/journeyWorld";
import { AppRuntime } from "@utopia/runtime/runtime";
import { noted } from "@utopia/runtime/session/crdt";
import { parseV1 } from "./support/v1";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
const p = (path: string) => ({ "@path": path });
/** `amt` in units becomes `cents`; each entry gets a kind; the name in `who` gets the id of the person. */
const STEPS = [
  { each: p("/items"), do: [{ patch: "/items", id: p("/$event/item/id"), with: { cents: { "@call": "mul", args: { a: p("/$event/item/amt"), b: 100 } }, amt: null, kind: "plain" } }] },
  { set: "/items", to: { "@call": "link", args: { list: p("/items"), field: "who", to: p("/people") } } },
  { set: "/log", to: [] },
];
const made = (dataVersion: number, steps: object[] = STEPS, first = 2) => parseV1({ name: "Costs", description: "d", utopia: { v: 1, id: "costs", ...(dataVersion && { dataVersion }), version: `${dataVersion}.0.0`, ...(dataVersion >= first && { migrations: { [first]: steps } }) }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [], people: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
type Row = { id: string; amt?: number | null; cents?: number; kind?: string; who?: string; whoId?: string };
const list = (d: Dev) => ((on(d).data("costs") as { items: Row[] }).items ?? []).map((r) => [r.id, r.cents ?? `amt ${r.amt}`, r.kind, r.whoId]).sort();
/** The app is opened: its data gets the shape of the version that is here. */
const open = (d: Dev) => { const l = on(d), rt = new AppRuntime(l.get("costs")!, l.data("costs"), { save: () => undefined }); l.save("costs", rt.data as never); pass(1000); };
const save = (d: Dev, f: (rows: Row[]) => Row[]) => { on(d).save("costs", { ...on(d).data("costs"), items: f((on(d).data("costs") as { items: Row[] }).items) } as never); pass(1000); };
let a: Dev, b: Dev, n = 0;
beforeEach(async () => {
  cloud.files.clear(); const code = `later ${++n} apple river stone`; a = await device("a", code); b = await device("b", code);
  on(a).install(made(1)); on(a).save("costs", { $version: 1, people: [{ id: "p1", name: "Bo" }], items: [{ id: "one", amt: 1, who: "Bo" }] } as never); pass(1000);
  for (const d of [a, b, a, b]) await sync(d);
});
const late = () => save(b, (rows) => [...rows, { id: "two", amt: 2, who: "Bo" }]), change = () => save(b, (rows) => rows.map((r) => ({ ...r, amt: 7 })));
const update = (d: Dev) => { on(d).install(made(2), undefined, true); open(d); };
const end = async () => { for (let i = 0; i < 3; i++) for (const d of [a, b]) { await sync(d); open(d); } };
for (const first of ["the update", "the entry"] as const) for (const [what, typed, want] of [
  ["an entry added", late, [["one", 100, "plain", "p1"], ["two", 200, "plain", "p1"]]],
  ["an amount changed", change, [["one", 700, "plain", "p1"]]],
] as const) it(`${what} there; ${first} is sent first`, async () => {
  typed(); update(a);
  for (const d of first === "the update" ? [a, b] : [b, a]) await sync(d);
  await end();
  expect([list(a), list(b)], JSON.stringify([a, b].map((d) => on(d).conflicts().filter((c) => !c.done)))).toEqual([want, want]);
  for (const d of [a, b]) expect(on(d).conflicts().filter((c) => !c.done)).toEqual([]);
});
it.each([0, 1])("the same amount changed on both, in the old shape: asked, neither is lost (device %s sends first)", async (first) => {
  save(a, (rows) => rows.map((r) => ({ ...r, amt: 3 }))); change(); update(a); await sync([a, b][first]!); await sync([b, a][first]!); await end();
  for (const d of [a, b]) { const seen = JSON.stringify([list(d), on(d).conflicts().filter((c) => !c.done)]); expect(seen).toMatch(/\b300\b/); expect(seen).toMatch(/\b700\b/); }
});
it.each(["b c b a", "c b c a", "b c a b", "c a b c"])("the same amount changed on two devices, while a third updates: asked, neither is lost (rounds %s)", async (order) => {
  const c = await device("c", `later ${n} apple river stone`), all = { a, b, c } as Record<string, Dev>;
  for (const d of [c, a, b, c]) await sync(d);
  change(); save(c, (rows) => rows.map((r) => ({ ...r, amt: 5 }))); update(a);
  for (const d of order.split(" ")) await sync(all[d]!);
  for (let i = 0; i < 4; i++) for (const d of [a, b, c]) { await sync(d); open(d); }
  const asked = (d: Dev) => on(d).conflicts().filter((x) => !x.done);
  for (const d of [a, b, c]) expect([list(d).length, [...new Set(asked(d).map((x) => [x.keep, x.other].sort().join()))]], d.disk.name + JSON.stringify([list(d), asked(d)])).toEqual([1, ["500,700"]]); // (two devices can each note it: one answer is for both)
  const q = asked(b)[0]!, want = q.other; on(b).settle(q.id!, "other"); pass(1000);
  for (let i = 0; i < 3; i++) for (const d of [b, a, c]) await sync(d);
  for (const d of [a, b, c]) expect([list(d)[0]![1], asked(d)], d.disk.name).toEqual([want, []]);
});
it.each([0, 1])("a text the update makes a new entry of, typed there before it: it is still there (device %s sends first)", async (first) => {
  const steps = [{ add: "/items", item: { who: p("/memo") } }, { set: "/memo", to: "" }];
  on(b).save("costs", { ...on(b).data("costs"), memo: "LATE" } as never); pass(1000); on(a).install(made(2, steps), undefined, true); open(a);
  await sync([a, b][first]!); await sync([b, a][first]!); await end();
  for (const d of [a, b]) expect(JSON.stringify([on(d).data("costs"), on(d).conflicts().filter((c) => !c.done)]), d.disk.name).toContain("LATE");
});
it("both updated, each with an entry of its own from before", async () => {
  late(); save(a, (rows) => [...rows, { id: "three", amt: 3, who: "Bo" }]); update(a); update(b); await end();
  const want = [["one", 100, "plain", "p1"], ["three", 300, "plain", "p1"], ["two", 200, "plain", "p1"]]; expect([list(a), list(b)]).toEqual([want, want]);
});
it.each(["an entry added", "an amount changed"])("%s there; the power goes at any write of the round that brings the update: it is there in the end", async (what) => {
  if (what === "an entry added") late(); else change();
  update(a); await sync(a);
  const was = [image(a), image(b), new Map(cloud.files)] as const, want = what === "an entry added" ? [["one", 100, "plain", "p1"], ["two", 200, "plain", "p1"]] : [["one", 700, "plain", "p1"]], bad: string[] = [];
  for (let i = 1; ; i++) {
    putImage(a, was[0]); putImage(b, was[1]); cloud.files.clear(); was[2].forEach((v, k) => cloud.files.set(k, v));
    const { hit } = await cut(b, "dead", i, () => on(b).syncFolder());
    if (!hit) break;
    await end();
    for (const d of [a, b]) if (JSON.stringify(list(d)) !== JSON.stringify(want)) bad.push(`write ${i}, ${d.disk.name}: ${JSON.stringify(list(d))}`);
  }
  expect(bad).toEqual([]);
}, 300_000);
it("an entry the other device sent just before the app was replaced here is not deleted with the old app", async () => {
  late(); await sync(b); const next = made(1); on(a).install({ ...next, name: "New", utopia: { ...next.utopia, id: "newer", replaces: ["costs"] } }, undefined, true); pass(1000); await sync(a);
  expect([!!on(a).get("costs"), !!on(a).get("newer")]).toEqual([false, true]);
  const cells = JSON.parse(a.disk.store.get("utopia:crdt")!)[0][0].j[0] as Record<string, [Record<string, [string | null]>]>, amt = (id: string) => cells[`["data","costs","items",["${id}"]]`]?.[0].amt?.[0];
  expect([amt("one"), amt("two")]).toEqual([null, "2"]); // the one it took along is gone there, the one it never saw waits to be taken along
});
/** An app and data from before it had any data version. */
const unversioned = async () => {
  cloud.files.clear(); const code = `first ${n} apple river stone`; a = await device("a", code); b = await device("b", code); for (const d of [a, b]) { d.disk.store.clear(); d.disk.keys.clear(); on(d).setSync({ relay: "folder-only", code }); }
  on(a).install(made(0)); on(a).save("costs", { goal: "tea", people: [{ id: "p1", name: "Bo" }], items: [{ id: "one", amt: 1, who: "Bo" }] } as never); pass(1000);
  for (const d of [a, b, a, b]) await sync(d);
  for (const d of [a, b]) expect(on(d).data("costs")).not.toHaveProperty("$version");
};
for (const first of [0, 1]) for (const [what, typed, want] of [
  ["an entry added", late, [["one", 100, "plain", "p1"], ["two", 200, "plain", "p1"]]],
  ["an amount changed", change, [["one", 700, "plain", "p1"]]],
] as const) it(`${what} there, in data without any version, and the update gives it its first (device ${first} sends first)`, async () => {
  await unversioned(); typed(); on(a).install(made(1, STEPS, 1), undefined, true); open(a); expect(on(a).data("costs")).toHaveProperty("$version", 1);
  await sync([a, b][first]!); await sync([b, a][first]!); await end();
  for (const d of [a, b]) expect([list(d), on(d).conflicts().filter((c) => !c.done)], d.disk.name).toEqual([want, []]);
});
// What a watch asks comes in without a round (`keepBoth`), so nobody sent the other version in the old shape: it is asked about, and never written over what stands (the watch itself: watch-letters.test.ts).
it.each([["a number", 14, 20], ["a text", "green tea", "black tea"]])("%s asked about just after the data got its first version: what was typed here stays and is what the question keeps", async (_, typed, other) => {
  await unversioned(); on(a).install(made(1), undefined, true);
  const now = () => (on(a).data("costs") as { goal: unknown }).goal, asked = () => on(a).conflicts().filter((c) => !c.done);
  on(a).save("costs", { ...on(a).data("costs"), goal: typed } as never); open(a); expect(on(a).data("costs")).toMatchObject({ $version: 1, goal: typed });
  on(a).keepBoth(noted({ app: "costs", path: "costs/goal", keep: typed, other, at: clock.now }, ["data", "costs", "goal"]));
  expect([now(), asked().map((c) => [c.keep, c.other])]).toEqual([typed, [[typed, other]]]);
  on(a).settle(asked()[0]!.id!, "other"); expect([now(), asked()]).toEqual([other, []]);
});
