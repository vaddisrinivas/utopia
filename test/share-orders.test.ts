// @no-shell
// What the owner of a managed device leaves for it, and what it answers (ADR 0172), as the share carries them.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dueOrder, followed } from "@utopia/runtime/session/shareRules";
import { answer, joinShare, newShare, order, ordered, report, rotate, shareText, slice, syncShare, type Share, type Slice } from "@utopia/runtime/session/shared";

const lib = (t: string) => ({ order: ["g"], apps: { g: { name: "g", utopia: { id: "g" } } }, data: { g: { items: [{ id: "1", t }] } }, signers: {} }) as unknown as Slice;
let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-orders-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());
async function two() {
  const o = newShare(relay, "g"), a = joinShare(shareText(o)), b = joinShare(shareText(o));
  let base = await syncShare(o, {}, lib("Milk"));
  for (const x of [a, b]) await syncShare(x, {}, {});
  base = await syncShare(o, base, slice(base, "g"));
  base = await syncShare(o, base, { ...slice(base, "g"), members: { ...base.members, ...Object.fromEntries(Object.entries(base.asks!).map(([k, x]) => [k, { role: "editor" as const, key: x.key }])) } });
  return { o, a, b, base, who: { id: a.me, key: base.members![a.me].key } };
}

it("orders and rules reach their device only, and stay when the list changes", async () => {
  const { o, a, b, base, who } = await two();
  await order(o, base, who, () => ({ rulesText: "rules 1" }));
  await order(o, base, who, (had) => ({ ...had, orders: [...(had.orders ?? []), { id: "x", n: 1 }] }));
  await syncShare(o, base, { ...slice(base, "g"), members: { ...base.members, [b.me]: { ...base.members![b.me], role: "viewer" } } }); // tells everyone again
  expect(await ordered(a)).toEqual({ orders: [{ id: "x", n: 1 }], rulesText: "rules 1" });
  expect(await ordered(b)).toEqual({});
  expect((await syncShare(a, {}, {})).members![b.me].role).toBe("viewer");
});
it("two of the owner's devices give an order at once: both are there", async () => {
  const { o, a, base, who } = await two();
  await Promise.all(["x", "y"].map((id) => order({ ...o }, base, who, (had) => ({ ...had, orders: [...(had.orders ?? []), { id }] }))));
  expect((await ordered(a)).orders).toHaveLength(2);
});
/** One round of the owner. */
const step = async (d: { share: Share; base: Slice }) => { d.base = await syncShare(d.share, d.base, slice(d.base, "g")); return d.base.answers; };
it("a removed device still reads its order, learns no code from it, and the owner hears the answer long after", async () => {
  const { o, a, b, base, who } = await two(), d = await rotate(o, { ...slice(base, "g"), members: base.members, head: base.head }, [a.me], base);
  await order(d.share, d.base, who, () => ({ orders: [{ id: "erase" }] }));
  expect(await step(d)).toEqual({});
  await syncShare(b, {}, {});
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 40 * 864e5); // forty days offline
  try {
    expect(await ordered(a)).toEqual({ orders: [{ id: "erase" }], out: true });
    await expect(syncShare({ ...a }, {}, {})).rejects.toThrow(/removed/);
    await answer(a, "erase", "erased, 12 changes handed over");
    expect(await step(d)).toEqual({ erase: { from: a.me, text: "erased, 12 changes handed over" } });
    expect(d.share.open).toEqual([]);
    expect(await step(d)).toEqual({});
  } finally { now.mockRestore(); }
});
it("the order came first and the person is taken out before the answer: it is still heard, until the owner drops the order", async () => {
  const { o, a, base, who } = await two();
  for (const id of ["lock", "erase"]) await order(o, base, who, (had) => ({ orders: [...(had.orders ?? []), { id }] }));
  const d = await rotate(o, { ...slice(base, "g"), members: base.members, head: base.head }, [a.me], base);
  await answer(a, "lock", "locked"); await answer(a, "erase", "erased");
  const heard = [await step(d), await step(d)];
  expect(Object.assign({}, ...heard)).toEqual({ lock: { from: a.me, text: "locked" }, erase: { from: a.me, text: "erased" } });
  expect(heard.map((x) => Object.keys(x!).length)).toEqual([1, 1]); // one question a round
  await order(d.share, d.base, who, () => ({ orders: [{ id: "again" }] }));
  expect(d.share.open!.map((x) => x.order)).toEqual(["again"]);
  await order(d.share, d.base, who, () => ({ orders: [] }));
  expect(d.share.open).toEqual([]);
});
it("only the signed answer of that person to that order counts; anything else a removed device writes is ignored", async () => {
  const { o, a, b, base, who } = await two();
  await order(o, base, who, () => ({ orders: [{ id: "erase" }] }));
  const d = await rotate(o, { ...slice(base, "g"), members: base.members, head: base.head }, [a.me], base);
  await answer({ ...b, me: a.me }, "erase", "forged"); // Bob, in Ann's name
  await answer(a, "other", "not asked"); await report(a, "still here");
  expect([await step(d), d.base.reports, d.share.open!.length]).toEqual([{}, {}, 1]);
  await answer(a, "erase", "yes");
  expect(await step(d)).toEqual({ erase: { from: a.me, text: "yes" } });
});
it("the question comes every round at first and at most once a day later", () => {
  const at = 1e12, open = [{ member: "a", key: "k", order: "x", since: at }, { member: "b", key: "k", order: "y", since: at, asked: at + 5 }], day = 864e5;
  expect(dueOrder(open, at + 1)?.order).toBe("x");
  expect(dueOrder([open[1]], at + 60_000)?.order).toBe("y");
  const old = [{ ...open[1], asked: at + 60 * day }];
  expect([dueOrder(old, at + 60 * day + 36e5), dueOrder(old, at + 61 * day)?.order]).toEqual([undefined, "y"]);
  expect(dueOrder([{ ...open[1], asked: at + 60 * day }], at + 36e5)?.order, "asked under a clock that was ahead").toBe("y");
  expect(dueOrder([], at)).toBeUndefined();
});
it("a report is taken only from the person it names", async () => {
  const { o, a, b, base } = await two();
  await report({ ...b, me: a.me }, "I was erased"); // Bob writes in Ann's place
  expect((await syncShare(o, base, slice(base, "g"))).reports).toEqual({});
  await report(a, "fine");
  const got = await syncShare(o, base, slice(base, "g"));
  expect([got.reports, got.asks]).toEqual([{ [a.me]: "fine" }, {}]);
});
it("every word of the owner has a higher number, so a genuine older one shown again takes nothing back", async () => {
  const { o, a, base, who } = await two(), real = globalThis.fetch, seen = new Map<string, string>();
  await order(o, base, who, () => ({ orders: [{ id: "lock" }], rulesText: "old" }));
  globalThis.fetch = (async (u: string, i?: RequestInit) => { const r = await real(u, i); if (i?.method !== "PUT") seen.set(String(u), await r.clone().text()); return r; }) as typeof fetch;
  expect((await ordered(a)).rulesText).toBe("old");
  globalThis.fetch = real;
  await order(o, base, who, () => ({ orders: [{ id: "lock" }, { id: "erase" }], rulesText: "new" }));
  expect((await ordered(a)).orders).toHaveLength(2);
  globalThis.fetch = (async (u: string, i?: RequestInit) => (i?.method !== "PUT" && seen.has(String(u)) ? new Response(seen.get(String(u))) : real(u, i))) as typeof fetch;
  try { expect(await ordered(a)).toEqual({ old: true }); } finally { globalThis.fetch = real; } // the device keeps to what it knows
  expect((await ordered(a)).rulesText).toBe("new");
});
it("a move by the same owner keeps the number of its last word; a new owner starts its own", () => {
  const c = { code: "a", owner: "K", role: "editor", no: 7 } as unknown as Share;
  expect({ ...c, ...followed(c, { code: "b", owner: "K" }, "me", {}, 0) }.no).toBe(7);
  expect({ ...c, ...followed(c, { code: "b", owner: "L" }, "me", {}, 0) }.no).toBeUndefined();
});
