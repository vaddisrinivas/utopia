// What an action did is taken back cell by cell, and not at all once some of it was changed again (packages/runtime/takeback.ts).
import { describe, expect, it } from "vitest";
import { takeBack } from "@utopia/runtime/takeback";

type D = Record<string, unknown>;
const was: D = { draft: { a: "text", b: "" }, rows: [{ id: "1", n: 1, t: "x" }, { id: "2", n: 2, t: "y" }] };
const did: D = { draft: { a: "", b: "" }, rows: [{ id: "1", n: 5, t: "x" }, { id: "3", n: 3, t: "z" }] }; // emptied the form, changed row 1, removed row 2, added row 3
const back = (now: D) => takeBack(now, [[was, did]]);

it("nothing else changed: exactly what was there before", () => expect(back(did)).toEqual(was));
it("what somebody typed or added beside it since stays", () => {
  const now = { draft: { a: "", b: "typed" }, rows: [{ id: "1", n: 5, t: "mine" }, { id: "3", n: 3, t: "z" }, { id: "4", n: 4, t: "added" }], other: 1 };
  expect(back(now)).toEqual({ draft: { a: "text", b: "typed" }, rows: [{ id: "1", n: 1, t: "mine" }, { id: "2", n: 2, t: "y" }, { id: "4", n: 4, t: "added" }], other: 1 });
});
it("the next entry was typed into the form it emptied: all stays, so the first entry isn't lost with its row", () => {
  const now = { ...did, draft: { a: "next", b: "" } };
  expect(back(now)).toBe(now);
});
it("the row it added was edited since: all stays, so the entry isn't in the form as well", () => {
  const now = { ...did, rows: [{ id: "1", n: 5, t: "x" }, { id: "3", n: 3, t: "edited" }] };
  expect(back(now)).toBe(now);
});
it("a row somebody removed since doesn't come back", () => expect(back({ ...did, rows: [{ id: "3", n: 3, t: "z" }] }).rows).toEqual([{ id: "2", n: 2, t: "y" }]));
it("a key the action made goes, one it removed returns", () => expect(takeBack<D>({ made: 1, c: 3 }, [[{ gone: 2 }, { made: 1 }]])).toEqual({ gone: 2, c: 3 }));
it("two stretches with a change by somebody else between them", () => expect(takeBack<D>({ a: 1, b: 2, c: 3 }, [[{}, { a: 1 }], [{ a: 1, c: 3 }, { a: 1, b: 2, c: 3 }]])).toEqual({ c: 3 }));
describe("the action empties the form only after it waited", () => {
  const typed: D = { draft: { a: "Lunch" }, rows: [] }, added: D = { draft: { a: "Lunch" }, rows: [{ id: "1", t: "Lunch" }] };
  const take = (now: D, steps: [D, D][]) => { let stays = false; return [takeBack(now, steps, () => (stays = true)), stays]; };
  it("nothing typed meanwhile: the row goes, its text is in the form", () => expect(take({ draft: { a: "" }, rows: added.rows }, [[typed, added], [added, { draft: { a: "" }, rows: added.rows }]])).toEqual([typed, false]));
  it("the next entry typed meanwhile: it comes back into the form, the first stays as its row, and that is said", () => {
    const next = { draft: { a: "Dinner" }, rows: added.rows };
    expect(take({ draft: { a: "" }, rows: added.rows }, [[typed, added], [next, { draft: { a: "" }, rows: added.rows }]])).toEqual([next, true]);
  });
  it("the same for a row it changed, a list it began, and a list that lies deeper", () => {
    const [w, d, n] = [(a: string, t: string) => ({ draft: { a }, rows: [{ id: "1", t }] }), (a: string, list?: unknown) => ({ draft: { a }, ...(list ? { rows: list } : {}) }), (a: string, list: unknown[]) => ({ draft: { a }, in: { rows: list } })];
    for (const [was, did, now] of [[w("Lunch", "old"), w("Lunch", "Lunch"), w("Dinner", "Lunch")], [d("Lunch"), d("Lunch", added.rows), d("Dinner", added.rows)], [n("Lunch", []), n("Lunch", added.rows as unknown[]), n("Dinner", added.rows as unknown[])]] as D[][]) expect(take(now, [[was, did]])).toEqual([now, true]);
  });
  it("what came later stays with the row that stays (a picture put into it)", () => {
    const pic = [{ id: "1", t: "Lunch", pic: "x" }], cleared = { draft: { a: "" }, rows: added.rows }, now = { draft: { a: "Dinner" }, rows: pic };
    expect(take(now, [[typed, cleared], [{ draft: { a: "Dinn" }, rows: added.rows }, { draft: { a: "Dinn" }, rows: pic }]])).toEqual([now, true]);
  });
  it("only a count or a removed row goes back: the next entry in the form is no reason to keep it", () => {
    expect(take({ n: 2, draft: { a: "Dinner" } }, [[{ n: 1, draft: { a: "Lunch" } }, { n: 2, draft: { a: "Lunch" } }]])).toEqual([{ n: 1, draft: { a: "Dinner" } }, false]);
    expect(take({ draft: { a: "Dinner" }, rows: [] }, [[added, typed]])).toEqual([{ draft: { a: "Dinner" }, rows: added.rows }, false]);
  });
  it("rows put in another order go back to it", () => {
    const [one, two] = [{ id: "1" }, { id: "2" }];
    expect(take({ x: 1, rows: [two, one] }, [[{ rows: [one, two] }, { rows: [two, one] }]])).toEqual([{ x: 1, rows: [one, two] }, false]);
  });
});
