// A number several devices change is worked out from what was there and every entry since (catalog/parts/counted.json): nothing stores the
// result, so no device overwrites another's. A count ("there are 12 on the shelf") is an entry too: it replaces what came before it.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { heldCounts, recount } from "@utopia/blocks/bank";
import { apart, startClock } from "./support/apart";
import { make, open } from "./support/families";

type App = ReturnType<typeof open>;
const till = () => make(JSON.parse(readFileSync("catalog/variants/shop/shop-till.json", "utf8")));
const shelf = (stock = 12) => ({ products: [{ id: "mug", name: "Mug", price: 8.5, stock, low: 4 }], sales: [], closes: [] });
const mug = (a: App) => a.rows("view/list").find((r) => r.id === "mug")?.stock;
const sell = async (a: App, n: number) => { for (let i = 0; i < n; i++) await a.act("sell", { id: "mug" }); await a.act("take", { pay: "Cash" }); };
const count = async (a: App, n: number) => { await a.act("edit", { id: "mug" }); await a.set("/ui/counted", n); await a.act("count_set"); };
const back = (a: App) => a.act("take_back", { id: a.rows("sales").find((s) => s.kind === "Sale")!.id });
beforeEach(startClock);
afterEach(() => { vi.useRealTimers(); });

for (const first of [0, 1] as const) {
  it(`two tills, one stock, both sell without a connection (till ${first + 1} syncs first)`, async () => {
    expect(await apart(till(), shelf(), [[0, (a) => sell(a, 2)], [1, (a) => sell(a, 3)]], mug, first)).toEqual([7, 7]);
  });
  it(`the same with a thing taken back and a count in between (till ${first + 1} syncs first)`, async () => {
    // 12, less 2 and 3; one comes back: 8. Then somebody counts 9 on the shelf, and each till sells one more.
    const work: Parameters<typeof apart>[2] = [[0, (a) => sell(a, 2)], [1, (a) => sell(a, 3)], [0, back], [1, (a) => count(a, 9)], [0, (a) => sell(a, 1)], [1, (a) => sell(a, 1)]];
    expect(await apart(till(), shelf(), work, mug, first)).toEqual([7, 7]);
  });
  it(`both tills count the same shelf: it is counted once (till ${first + 1} syncs first)`, async () => {
    expect(await apart(till(), shelf(5), [[0, (a) => count(a, 12)], [1, (a) => count(a, 12)]], mug, first)).toEqual([12, 12]);
  });
  it(`two tills count different numbers without knowing of each other: that is a question, not a winner (till ${first + 1} syncs first)`, async () => {
    const asks = (_: App, open: { path: string; other: string; keep: string }[]) => open.map((c) => [c.path, [c.other, c.keep].sort()]);
    expect(await apart(till(), shelf(5), [[0, (a) => count(a, 12)], [1, (a) => count(a, 7)]], asks, first)).toEqual([[["shop-till/products/mug/counted", ["12", "7"]]], [["shop-till/products/mug/counted", ["12", "7"]]]]);
    expect(await apart(till(), shelf(5), [[0, (a) => count(a, 12)], [1, (a) => count(a, 12)]], asks, first)).toEqual([[], []]);
    // counted 12 before; one counts 12 again, the other 7
    const again = { ...shelf(5), products: [{ ...shelf(5).products[0], counted: "12" }], tally: [{ id: "c", at: "2026-12-23T08:00:00.000Z", item: "mug", amount: 0, to: 12, date: "2026-12-23" }] };
    expect(await apart(till(), again, [[0, (a) => sell(a, 2)], [0, (a) => count(a, 12)], [1, (a) => count(a, 7)]], (_, open) => open.length, first)).toEqual([1, 1]);
  });
  it(`a sale made before a count is covered by it, also when it syncs after (till ${first + 1} syncs first)`, async () => {
    expect(await apart(till(), shelf(5), [[0, (a) => sell(a, 2)], [1, (a) => count(a, 3)]], (a, open) => [mug(a), open.length], first)).toEqual([[3, 0], [3, 0]]);
  });
}

it("the same thing done on two devices counts once: the later of the two", () => {
  const add = [{ id: "a", at: "1", item: "m", amount: -14, once: "fill-1" }, { id: "b", at: "3", item: "m", amount: -14, once: "fill-1" }, { id: "c", at: "2", item: "m", amount: 0, to: 40 }, { id: "d", at: "1", item: "n", amount: -7, once: "fill-1" }];
  expect(heldCounts({ list: [{ id: "m", stock: 28, counted: "40" }, { id: "n", stock: 28 }], field: "stock", add }).map((m) => m.stock)).toEqual([26, 21]);
});

it("settling two counts picks one, and what was sold after that count still counts", () => {
  const tally = [{ id: "a", at: "1", item: "mug", amount: 0, to: 7 }, { id: "b", at: "2", item: "mug", amount: 0, to: 12 }], less = [{ id: "s", at: "3", item: "mug", amount: 1 }];
  const now = (is: string) => heldCounts({ list: [{ id: "mug", stock: 5, counted: is }], field: "stock", add: tally, less })[0].stock;
  expect([now("7"), now("12"), now("12 (2)"), now("10")]).toEqual([6, 11, 11, 9]); // 10: typed while settling
  expect([recount(undefined, 12), recount("7", 12), recount("12", 12), recount("12 (2)", 12)]).toEqual(["12", "12", "12 (2)", "12 (3)"]);
});
