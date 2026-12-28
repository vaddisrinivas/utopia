// 2.8.9 doesn't note that an app was put back: an entry deleted in it just before the update is asked about in the first round after it, and never comes back without a word.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, cut, device, deviceParts, image, on, pass, putImage, rows, sync, syncOrWait, type App, type Dev, type Row } from "./support/journeyWorld";
import { library289 } from "./support/released";
import { parseV1 } from "./support/v1";

const notes = parseV1({ name: "notes", description: "d", utopia: { v: 1, id: "notes" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
let built: Awaited<ReturnType<typeof library289>>;
beforeAll(async () => { vi.useFakeTimers({ toFake: ["Date"], now: clock.now }); await device("a", "warm up apple river"); deviceParts(); built = await library289("a", "b", "c"); for (const l of built.libs) l.library.syncSoon = (() => undefined) as never; }, 290_000);
afterAll(() => { built?.done(); vi.useRealTimers(); });

const save = (d: Dev, items: Row[]) => { on(d).save("notes", { ...on(d).data("notes"), items } as never); pass(20_000); };
const drop = (d: Dev, ...ids: string[]) => save(d, rows(d, "notes").filter((x) => !ids.includes(x.id)));
const back = (d: Dev) => { if (!on(d).get("notes")) on(d).untrash(on(d).trash().find((x) => x.id === "notes")!.at); pass(20_000); };
const texts = (d: Dev) => rows(d, "notes").map((x) => x.text).sort();
const open = (d: Dev) => on(d).conflicts().filter((c) => !c.done);
const told = (d: Dev) => on(d).inbox().filter((n) => n.app === "notes" && /Both versions are kept/.test(n.body ?? "")).length;
const asked = (d: Dev) => new Set(open(d).map((c) => JSON.parse(c.row!)[3][0] as string));
const both = new Set(["n3", "n4"]);
/** a removes the app while b types n3 and n4 in it; all sync, all put it back with 2.8.9; `last` is what happens before all are updated. */
async function updated(last: (...devs: Dev[]) => void, names = ["a", "b"]) {
  const code = "put back apple river stone", devs: Dev[] = []; cloud.files.clear();
  for (const n of names) devs.push(await device(n, code));
  const [a, b] = devs as [Dev, Dev], now = devs.map((d) => d.app);
  devs.forEach((d, i) => { d.disk.store.clear(); d.disk.keys.clear(); d.app = built.libs[i] as unknown as App; on(d).setSync({ relay: "folder-only", code }); });
  on(a).install(notes); pass(1000); save(a, [{ id: "one", text: "one" }, { id: "two", text: "two" }]); for (const d of [...devs, ...devs]) await sync(d);
  on(a).remove("notes"); pass(20_000);
  save(b, [...rows(b, "notes"), { id: "n3", text: "three" }, { id: "n4", text: "four" }]);
  for (const d of [a, b, ...devs.slice(1), a]) await sync(d);
  devs.forEach(back); last(...devs);
  devs.forEach((d, i) => { d.app = now[i]!; });
  const all = async () => { for (let i = 0; i < 4; i++) for (const d of devs) await syncOrWait(d); };
  return { a, b, c: devs[2]!, all };
}
async function play(last: (...devs: Dev[]) => void, names?: string[]) { const x = await updated(last, names); await x.all(); return x; }

it("entries deleted after the app was put back are asked about, in one notice, and stay away once that is chosen", async () => {
  const { a, b, all } = await play((_, b) => { expect(texts(b!)).toContain("three"); drop(b!, "n3", "n4"); });
  for (const d of [a, b]) expect(asked(d)).toEqual(both);
  expect(open(a).every((c) => c.gone && !c.keepGone)).toBe(true);
  expect(told(b)).toBe(1);
  for (const id of ["n3", "n4"]) on(b).settle(open(b).find((c) => c.row!.includes(id))!.id!, "other");
  await all();
  for (const d of [a, b]) { expect(texts(d)).toEqual(["one", "two"]); expect(open(d)).toEqual([]); }
}, 290_000);
it("nothing is asked when nothing was deleted, and what the other device typed comes in", async () => {
  const { a, b } = await play((a) => save(a!, [...rows(a!, "notes"), { id: "n5", text: "five" }]));
  for (const d of [a, b]) { expect(open(d)).toEqual([]); expect(texts(d)).toEqual(["five", "four", "one", "three", "two"]); }
}, 290_000);
it("a deletion after the first round is an ordinary one", async () => {
  const { a, b, all } = await play(() => undefined);
  drop(b, "n3"); await all();
  for (const d of [a, b]) { expect(open(d)).toEqual([]); expect(texts(d)).toEqual(["four", "one", "two"]); }
}, 290_000);
/** b's first round, stopped at each of its writes in turn, and then enough rounds. By the write that failed: what is wrong on a device in the end. */
async function stopped(mode: "dead" | "quota") {
  const { a, b, all } = await updated((_, b) => drop(b!, "n3", "n4")), was = [image(a), image(b)] as const, files = new Map(cloud.files), real = localStorage.setItem, wrong: { key: string; is: string }[] = [];
  try {
    for (let n = 1; ; n++) {
      let key = "(a removal)";
      putImage(a, was[0]); putImage(b, was[1]); cloud.files.clear(); files.forEach((v, k) => cloud.files.set(k, v));
      localStorage.setItem = (k, v) => { if (b.disk.writes + 1 === n) key = k; real(k, v); };
      const { hit } = await cut(b, mode, n, () => sync(b)); localStorage.setItem = real;
      if (!hit) { expect(n).toBeGreaterThan(8); return wrong; }
      await all();
      for (const d of [a, b]) { const is = JSON.stringify([[...asked(d)].sort(), texts(d)]); if (is !== '[["n3","n4"],["four","one","three","two"]]') wrong.push({ key, is: `${n} ${d.disk.name} ${is}` }); }
    }
  } finally { localStorage.setItem = real; }
}
it("the power going at any write of the first round doesn't take the question away", async () => expect(await stopped("dead")).toEqual([]), 290_000);
let full: Awaited<ReturnType<typeof stopped>> = [];
it("nor does a full disk at any write but the sync store's own", async () => { full = await stopped("quota"); expect(full.filter((x) => x.key !== "utopia:crdt")).toEqual([]); }, 290_000);
// Open: `write` only tells the banner, and the round goes on to write the base. The next round then takes the entries for ones that were always there: they are back, unasked. Nothing typed is lost.
// quarantine: srinivas until 2027-03-31: known limit, a disk full exactly when the sync store is written; a deleted entry comes back unasked, nothing typed is lost
it.fails("OPEN: nor does a disk that is full just when the sync store is written, and has room again after it", () => expect(full).toEqual([]));
it("three devices ask the same question, once, and one answer on the third settles it for all", async () => {
  const { a, b, c, all } = await play((_, b, c) => { drop(b!, "n3", "n4"); save(c!, [...rows(c!, "notes"), { id: "n5", text: "five" }]); }, ["a", "b", "c"]);
  for (const d of [a, b, c]) { expect(asked(d)).toEqual(both); expect(texts(d)).toContain("five"); expect(new Set(open(d).map((x) => `${x.row} ${x.cell}`)).size).toBe(open(d).length); }
  for (const id of ["n3", "n4"]) on(c).settle(open(c).find((x) => x.row!.includes(id))!.id!, "other");
  await all();
  for (const d of [a, b, c]) { expect(open(d)).toEqual([]); expect(texts(d)).toEqual(["five", "one", "two"]); }
}, 290_000);
it("three devices ask nothing when nothing was deleted", async () => {
  const { a, b, c } = await play((_, _b, c) => save(c!, [...rows(c!, "notes"), { id: "n5", text: "five" }]), ["a", "b", "c"]);
  for (const d of [a, b, c]) { expect(open(d)).toEqual([]); expect(texts(d)).toEqual(["five", "four", "one", "three", "two"]); }
}, 290_000);
