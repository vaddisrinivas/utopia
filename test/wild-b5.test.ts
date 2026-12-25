// @no-shell
// TEST-WILD B5: B is away for 60 days, A makes 400 edits meanwhile, then B comes back with 50 of its own.
// A works on rows f0-f14 and its own; B on rows f15-f19 and its own. f0 is renamed by both, f14 is deleted by A and edited by B.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock, device, mailbox, pass, promises, random, settle, type Device, type S } from "./support/wildRounds";

beforeEach(clock);
afterEach(() => void vi.useRealTimers());

type Row = { id: string; text: string; num: number };
const first: Row[] = Array.from({ length: 20 }, (_, i) => ({ id: `f${i}`, text: `[f${i}]`, num: i + 1 }));
const start = { order: ["n"], apps: { n: { name: "Notes", utopia: { id: "n" } } }, data: { n: { items: first } } };

describe("B5: away for 60 days", () => {
  it("400 edits here and 50 there all count: deletes hold, rows are there once, the sum is right", async () => {
    const r = random(2024122405), box = mailbox(), a = device(start), b = device(start);
    await settle(box.io, [a, b]);
    const want = new Map(first.map((x) => [x.id, { ...x }]));
    let serial = 0;
    /** One edit by one device on rows that are its own: add, change the number, change the text or delete. */
    const edit = (d: Device, who: string, base: string[]) => {
      const mine = [...want.keys()].filter((id) => base.includes(id) || id.startsWith(who)), kind = mine.length ? r(8) : 0, id = kind < 2 ? `${who}${serial}` : mine[r(mine.length)], text = `[${who}-text${serial++}]`, num = 1 + r(90);
      if (kind < 2) { want.set(id, { id, text, num }); d.change((n) => n.items.push({ id, text, num })); }
      else if (kind === 7) { want.delete(id); d.change((n) => (n.items = n.items.filter((x: S) => x.id !== id))); }
      else { const to = kind < 5 ? { num } : { text }; Object.assign(want.get(id)!, to); d.change((n) => Object.assign(n.items.find((x: S) => x.id === id), to)); }
    };
    const own = (from: number, to: number) => first.slice(from, to).map((x) => x.id);
    for (let i = 0; i < 400; i++) {
      edit(a, "a", own(1, 14));
      pass((60 * 864e5) / 400);
      if (i % 8 === 0) edit(b, "b", own(15, 20)); // 50 edits, offline
      if (i % 10 === 9) await a.sync(box.io);
    }
    a.change((n) => { n.items.find((x: S) => x.id === "f0").text = "[f0-here]"; n.items = n.items.filter((x: S) => x.id !== "f14"); });
    await a.sync(box.io);
    b.change((n) => { n.items.find((x: S) => x.id === "f0").text = "[f0-there]"; n.items.find((x: S) => x.id === "f14").text = "[f14-there]"; });
    await settle(box.io, [b, a]);
    const sure = [...want.values()].filter((x) => x.id !== "f0" && x.id !== "f14");
    promises([a, b], box, [...sure.map((x) => x.text), "[f0-here]", "[f0-there]", "[f14-there]"], "after 60 days");
    const items: Row[] = a.lib.data.n.items, rest = items.filter((x) => x.id !== "f0" && x.id !== "f14");
    expect(rest.map((x) => x.id).sort(), "a deleted row is back, or a row is missing").toEqual(sure.map((x) => x.id).sort());
    for (const x of sure) expect(rest.find((y) => y.id === x.id)).toEqual(x);
    expect(rest.reduce((s, x) => s + x.num, 0)).toBe(sure.reduce((s, x) => s + x.num, 0));
  }, 300_000);
});
