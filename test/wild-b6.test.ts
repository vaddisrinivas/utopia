// @no-shell
// TEST-WILD B6: B's clock is one day ahead, C's one year behind. All three edit offline, one deletes, all sync, in any order of coming back.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { clock, device, mailbox, promises, type Device, type S } from "./support/wildRounds";

beforeEach(clock);
afterEach(() => void vi.useRealTimers());

const DAY = 864e5;
const row = (id: string, text: string, num = 1) => ({ id, text, num });
const start = { order: ["n"], apps: { n: { name: "Lists", utopia: { id: "n" } } }, data: { n: { items: [row("p", "[first]"), row("q", "[second]")] } } };

describe("B6: clocks a day ahead and a year behind", () => {
  it.each([0, 1, 2])("device %i deletes and has the last word: nothing lost, nothing back, all the same, the sum right", async (who) => {
    let now = Date.now();
    const SKEW = [0, DAY, -365 * DAY];
    const box = mailbox(), devs = [device(start), device(start), device(start)], kept = devs.map((): crdt.Kept => ({ made: new Set(), ws: {} }));
    /** What a device does, it does at its own time and as itself. */
    const on = async <T>(i: number, f: (d: Device) => T | Promise<T>) => {
      vi.setSystemTime((now += 5000) + SKEW[i]!);
      crdt.identify(`device${i}`, `Device ${i}`, kept[i]!);
      return f(devs[i]!);
    };
    const change = (i: number, f: (items: S[]) => S[]) => on(i, (d) => d.change((n) => (n.items = f(n.items))));
    const rename = (id: string, text: string) => (items: S[]) => items.map((x) => (x.id === id ? { ...x, text } : x));
    const settle = async () => { for (const i of [0, 1, 2, 0, 1, 2]) await on(i, (d) => d.sync(box.io)); };
    await settle();
    for (const i of [0, 1, 2]) { await change(i, rename("p", `[renamed by ${i}]`)); await change(i, (items) => [...items, row(`new${i}`, `[added by ${i}]`)]); }
    await change(who, (items) => items.filter((x) => x.id !== "q"));
    await settle();
    now += 2 * DAY; // what a clock ahead wrote waits for its time
    SKEW[2] = 0; // a clock a year behind gets nothing until it is set right (crdt.ts holds what is ahead of it, and says so)
    await settle();
    await change(who, (items) => items.map((x) => (x.id === "p" ? { ...x, num: 7 } : x))); // made after seeing everything
    await settle();
    now += 2 * DAY; // made on the clock a day ahead, it waits too
    await settle();

    crdt.identify("reader", "Reader", { made: new Set(), ws: {} });
    promises(devs, box, [0, 1, 2].flatMap((i) => [`[renamed by ${i}]`, `[added by ${i}]`]), `device ${who} deletes`); // 1, 3, nothing twice, the relay reads nothing
    const items = devs[0]!.lib.data.n.items as S[];
    expect(items.map((x) => x.id).sort(), "the deleted row stays away").toEqual(["new0", "new1", "new2", "p"]); // 2
    expect(items.reduce((s, x) => s + x.num, 0), "the sum").toBe(10); // 6
    for (const d of devs) expect(d.clashes().length).toBe(devs[0]!.clashes().length); // 3
  }, 60_000);
});
