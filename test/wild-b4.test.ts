// @no-shell
// TEST-WILD B4: A is killed in the middle of a sync ten times, each time at another moment, while B goes on working.
// Moments: before and after each read and write of the relay; from the fifth on B writes in between, so A is in its second or third try.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Io } from "@utopia/runtime/session/sync";
import { clock, device, mailbox, promises, random, settle, shuffled, type Device, type S } from "./support/wildRounds";

beforeEach(clock);
afterEach(() => void vi.useRealTimers());

const row = (id: string, num: number) => ({ id, text: `[${id}]`, num });
const start = { order: ["n"], apps: { n: { name: "Notes", utopia: { id: "n" } } }, data: { n: { items: [row("seed", 5), row("old", 100)] } } };

/** A's line to the relay: it dies at the k-th moment, and `others` write after A has read, as often as that moment needs. */
function dying(io: Io, k: number, others: () => Promise<void>): Io {
  let at = 0, between = Math.floor((k - 1) / 4);
  const die = () => { if (++at === k) throw new Error("killed"); };
  return {
    get: async () => {
      die();
      const got = await io.get();
      die();
      if (between > 0) { between--; await others(); }
      return got;
    },
    put: async (rev, blob) => { die(); const ok = await io.put(rev, blob); die(); return ok; },
  };
}

describe("B4: killed in the middle of a sync, ten times", () => {
  it("nothing typed is lost or doubled, what B deleted stays away, both end the same", async () => {
    const r = random(2024122404), box = mailbox(), a = device(start), b = device(start), devs: Device[] = [a, b];
    await settle(box.io, devs);
    b.change((n) => (n.items = n.items.filter((x: S) => x.id !== "old")));
    await b.sync(box.io);
    const typed: string[] = [], nums = new Map([["seed", 5]]);
    const add = (d: Device, id: string) => { const x = row(id, 1 + r(90)); d.change((n) => n.items.push(x)); typed.push(x.text); nums.set(id, x.num); };
    let extra = 0;
    for (const [i, k] of shuffled(r, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).entries()) {
      add(a, `a${i}`);
      add(b, `b${i}`);
      await b.sync(box.io);
      const others = async () => { add(b, `between${extra++}`); await b.sync(box.io); };
      await expect(a.sync(dying(box.io, k, others)), `kill ${i} at moment ${k}`).rejects.toThrow("killed");
    }
    a.change((n) => (n.items.find((x: S) => x.id === "seed").text = "[mine]"));
    b.change((n) => (n.items.find((x: S) => x.id === "seed").text = "[theirs]"));
    await settle(box.io, devs);
    promises(devs, box, [...typed, "[mine]", "[theirs]"], "after ten kills");
    const items: S[] = a.lib.data.n.items;
    expect(items.map((x) => x.id).sort()).toEqual([...nums.keys()].sort()); // "old" stays away
    expect(items.reduce((s, x) => s + x.num, 0)).toBe([...nums.values()].reduce((s, x) => s + x, 0));
  }, 120_000);
});
