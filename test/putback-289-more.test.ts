// Two cases next to putback-289.test.ts: a question left open or answered with keep is never asked again, and devices that started on this version are never asked.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, device, deviceParts, on, pass, rows, sync, type App, type Dev, type Row } from "./support/journeyWorld";
import { library289 } from "./support/released";
import { parseV1 } from "./support/v1";

const notes = parseV1({ name: "notes", description: "d", utopia: { v: 1, id: "notes" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
let built: Awaited<ReturnType<typeof library289>>;
beforeAll(async () => { vi.useFakeTimers({ toFake: ["Date"], now: clock.now }); await device("a", "warm up apple river"); deviceParts(); built = await library289("a", "b"); for (const l of built.libs) l.library.syncSoon = (() => undefined) as never; }, 290_000);
afterAll(() => { built?.done(); vi.useRealTimers(); });

const save = (d: Dev, items: Row[]) => { on(d).save("notes", { ...on(d).data("notes"), items } as never); pass(20_000); };
const drop = (d: Dev, ...ids: string[]) => save(d, rows(d, "notes").filter((x) => !ids.includes(x.id)));
const back = (d: Dev) => { if (!on(d).get("notes")) on(d).untrash(on(d).trash().find((x) => x.id === "notes")!.at); pass(20_000); };
const texts = (d: Dev) => rows(d, "notes").map((x) => x.text).sort();
const open = (d: Dev) => on(d).conflicts().filter((c) => !c.done);
const told = (d: Dev) => on(d).inbox().filter((n) => n.app === "notes" && /Both versions are kept/.test(n.body ?? "")).length;
/** a removes the app while b types n3 and n4 in it; both sync, both put it back with 2.8.9; `last` is what happens before both are updated. */
async function play(last: (a: Dev, b: Dev) => void) {
  const code = "put back apple river stone"; cloud.files.clear();
  const devs = [await device("a", code), await device("b", code)] as const, [a, b] = devs, now = devs.map((d) => d.app);
  devs.forEach((d, i) => { d.disk.store.clear(); d.disk.keys.clear(); d.app = built.libs[i] as unknown as App; on(d).setSync({ relay: "folder-only", code }); });
  on(a).install(notes); pass(1000); save(a, [{ id: "one", text: "one" }, { id: "two", text: "two" }]); for (const d of [a, b, a, b]) await sync(d);
  on(a).remove("notes"); pass(20_000);
  save(b, [...rows(b, "notes"), { id: "n3", text: "three" }, { id: "n4", text: "four" }]);
  for (const d of [a, b, b, a]) await sync(d);
  back(a); back(b); last(a, b);
  devs.forEach((d, i) => { d.app = now[i]!; });
  const all = async () => { for (let i = 0; i < 4; i++) for (const d of devs) await sync(d); };
  await all();
  return { a, b, all };
}

it("asked once: not again while it is open, nor after keep, and the kept entry stays", async () => {
  const { a, b, all } = await play((_, b) => drop(b, "n3")), ids = on(b).conflicts().map((c) => c.id).sort();
  expect(open(b).length).toBeGreaterThan(0);
  await all();
  expect(on(b).conflicts().map((c) => c.id).sort()).toEqual(ids);
  expect(told(b)).toBe(1);
  on(b).settle(open(b)[0]!.id!, "keep"); // one answer settles all of the entry's questions
  await all(); await all();
  for (const d of [a, b]) { expect(open(d)).toEqual([]); expect(texts(d)).toContain("three"); }
  expect(on(b).conflicts().map((c) => c.id).sort()).toEqual(ids);
}, 290_000);
it("devices that started on this version are not asked, also when the first round got no answer", async () => {
  cloud.files.clear(); const code = "fresh river stone apple", a = await device("a", code), b = await device("b", code);
  on(b).install(notes); pass(1000); save(b, [{ id: "one", text: "one" }, { id: "n3", text: "three" }]);
  cloud.on = false; await sync(b).catch(() => undefined); cloud.on = true;
  drop(b, "n3"); for (let i = 0; i < 4; i++) for (const d of [b, a]) await sync(d);
  for (const d of [a, b]) { expect(open(d)).toEqual([]); expect(texts(d)).toEqual(["one"]); }
}, 290_000);
