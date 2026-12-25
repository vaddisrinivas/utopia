// One device already has this version while the other still works on 2.8.7, with 2.8.7's own app files, and is updated before it syncs
// (ADR 0173: 2.8.7 itself no longer syncs with this version). Everything here can happen once per device.
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { apart, startClock } from "./support/apart";
import { open, shipped } from "./support/families";

type App = ReturnType<typeof open>;
type Work = Parameters<typeof apart>[2];
const old = (id: string) => parsePackage(JSON.parse(execFileSync("git", ["show", `v2.8.7:apps/${id}.utopia.json`], { encoding: "utf8", maxBuffer: 1e8 })), true);
/** What both show in the end, whichever syncs first: device 0 has this version, device 1 had 2.8.7. */
const mix = async (id: string, start: object, work: Work, read: (a: App) => unknown, want: unknown) => {
  for (const first of [0, 1] as const) expect(await apart(shipped(id), start, work, (a, c) => [read(a), c.length], first, [shipped(id), old(id)])).toEqual([want, want]);
};
beforeEach(startClock);
afterEach(() => { vi.useRealTimers(); });

const POTS = [["savings-jars", "jars", "saved", { name: "Trip" }], ["savings-goals", "goals", "saved", { goal: "Trip" }], ["budget-buckets", "buckets", "spent", { name: "Food" }], ["gift-cards", "cards", "balance", { code: "GC-1" }]] as const;
describe.each(POTS)("%s", (id, list, field, name) => {
  const start = { [list]: [{ id: "a", ...name, [field]: 100 }] }, has = (a: App) => a.rows("view/list")[0][field], asked = (a: App) => a.rows("view/apart").map((x) => [x[field], x.other]);
  const put = async (a: App) => { await a.act("edit", { id: "a" }); await a.set("/ui/amount", 20); await a.act("pot_in"); await a.act("save"); };
  const type = (n: number) => async (a: App) => { await a.act("edit", { id: "a" }); await a.set(`/draft/${field}`, n); await a.act("save"); };
  it("an amount added here and a number typed on 2.8.7 both stand", () => mix(id, start, [[0, put], [1, type(130)]], has, [150, 0]));
  it("a number typed here and another typed on 2.8.7 are a question in the app; the answer settles it on both", async () => {
    await mix(id, start, [[0, type(50)], [1, type(130)]], asked, [[[50, 130]], 0]);
    const a = open(shipped(id), { [list]: [{ id: "a", ...name, [field]: 130, counted: "50" }], tally: [{ id: "t", item: "a", amount: 0, to: 50, was: 100, at: "2026-12-23T08:00:00.000Z" }] });
    expect(asked(a)).toEqual([[50, 130]]); await a.act("count_is", { id: "a", to: 130 }); expect([asked(a), has(a), a.rt.failures]).toEqual([[], 130, []]);
  });
  it("two devices with this version ask nothing here", async () => { expect(await apart(shipped(id), start, [[0, put], [1, type(130)]], (a) => asked(a), 0)).toEqual([[], []]); });
});

describe("med-daily-doses", () => {
  const start = { doses: [{ id: "m", name: "Iron", stock: 30, taken: false, last: "", time: "Morning", days: [] }], log: [] };
  const left = (a: App) => a.rows("view/counted")[0].stock, take = (a: App) => a.act("take", (a.rows("view/counted")[0] ?? a.rows("doses")[0]) as object);
  const count = async (a: App) => { await a.act("edit", { id: "m" }); await a.set("/draft/stock", 20); await a.act("save"); };
  it("a dose taken on 2.8.7 only is one pill", () => mix("med-daily-doses", start, [[1, take]], left, [29, 0]));
  const asked = (a: App) => a.rows("view/apart").map((x) => [x.stock, x.other]);
  it("no question when only one of them took a dose", async () => { await mix("med-daily-doses", start, [[1, take]], asked, [[], 0]); await mix("med-daily-doses", start, [[0, take]], asked, [[], 0]); });
  it("the same dose ticked on both: 28 or 29", () => mix("med-daily-doses", start, [[0, take], [1, take]], asked, [[[28, 29]], 1]));
  it("a count here and a dose on 2.8.7: 20 or 29", () => mix("med-daily-doses", start, [[0, count], [1, take]], asked, [[[20, 29]], 0]));
});

it("pill-organizer: a box filled on both: 0 or 14 left", () => mix("pill-organizer", { days: [], meds: [{ id: "m", name: "Statin", perDose: 1, slots: ["Morning", "Night"], person: "Me", stock: 28 }], log: [], people: [] },
  [[0, (a) => a.act("fill_week")], [1, (a) => a.act("fill_week")]], (a) => a.rows("view/apart").map((x) => [x.stock, x.other]), [[[0, 14]], 0]));

it("streak-sober-days: today tapped on both: 44 or 43", () => {
  const tap = (a: App) => a.act("bump", { id: "h", v: 42 });
  return mix("streak-sober-days", { habits: [{ id: "h", habit: "Soda", days: 42, why: "" }] }, [[0, tap], [1, tap]], (a) => a.rows("view/apart").map((x) => [x.days, x.other]), [[[44, 43]], 0]);
});
