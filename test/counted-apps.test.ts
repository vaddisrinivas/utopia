// The shipped apps whose number several devices change: pots (an amount in or out) and pills (one off per dose taken, whoever ticks it).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apart, later, startClock } from "./support/apart";
import { open, shipped } from "./support/families";

type App = ReturnType<typeof open>;
type Clash = { path: string };
beforeEach(startClock);
afterEach(() => { vi.useRealTimers(); });
const both = <T>(x: T) => [x, x];

const POTS = [["savings-jars", "jars", "saved", { name: "Trip" }], ["savings-goals", "goals", "saved", { goal: "Trip" }], ["budget-buckets", "buckets", "spent", { name: "Food" }], ["gift-cards", "cards", "balance", { code: "GC-1" }]] as const;
describe.each(POTS)("%s", (id, list, field, name) => {
  const pkg = () => shipped(id), start = { [list]: [{ id: "a", ...name, [field]: 100 }] };
  const has = (a: App) => a.rows("view/list")[0][field];
  const put = (n: number, how = "pot_in") => async (a: App) => { await a.act("edit", { id: "a" }); await a.set("/ui/amount", n); await a.act(how); await a.act("save"); };
  const type = (n: number) => async (a: App) => { await a.act("edit", { id: "a" }); await a.set(`/draft/${field}`, n); await a.act("save"); };
  const read = (a: App, open: Clash[]) => [has(a), open.length];
  for (const first of [0, 1] as const) {
    it(`100 and two times 10 is 120, and taking off counts too (phone ${first + 1} syncs first)`, async () => {
      expect(await apart(pkg(), start, [[0, put(10)], [1, put(10)]], read, first)).toEqual(both([120, 0]));
      expect(await apart(pkg(), start, [[0, put(10)], [1, put(25.5, "pot_out")]], read, first)).toEqual(both([84.5, 0]));
    });
    it(`a number typed over is a set, and two different ones are a question (phone ${first + 1} syncs first)`, async () => {
      expect(await apart(pkg(), start, [[0, put(10)], [1, type(300)], [0, put(5)]], read, first)).toEqual(both([305, 0]));
      expect(await apart(pkg(), start, [[0, type(300)], [1, type(200)]], (_, open: Clash[]) => open.map((c) => c.path), first)).toEqual(both([`${id}/${list}/a/counted`]));
      expect(await apart(pkg(), start, [[0, type(300)], [1, type(300)]], read, first)).toEqual(both([300, 0]));
    });
  }
  it("shows what 2.8.7 saved, and an amount followed by Save is counted once", async () => {
    const a = open(pkg(), structuredClone(start));
    expect(has(a)).toBe(100);
    later(); await a.act("edit", { id: "a" }); await a.set("/ui/amount", 10); await a.act("pot_in");
    expect([a.at(`draft/${field}`), a.at("ui/amount")]).toEqual([110, 0]);
    await a.act("save");
    expect([has(a), a.rows(list)[0][field], a.rows(list)[0].counted, a.rt.failures]).toEqual([110, 100, undefined, []]);
    later(); await put(150, "pot_out")(a);
    expect(has(a)).toBe(-40); // more out than was in: the pot says so
  });
  it("the table shows the number as it is now and does not let it be typed over", () => {
    const text = JSON.stringify(pkg().messages);
    expect(text).toContain(`"field":"${field}"`);
    expect(text).not.toMatch(new RegExp(`"field":"${field}"[^}]*"editable"`));
  });
});

describe("med-daily-doses", () => {
  const pkg = () => shipped("med-daily-doses");
  const dose = { id: "d", name: "Statin", mg: 20, time: "Morning", clock: "08:00", days: [], person: "Me", stock: 30, refillAt: 7, remind: false, notes: "", taken: false, last: "" }, start = { doses: [dose], log: [], people: [] };
  const row = (a: App) => a.rows("view/list")[0], left = (a: App) => row(a).stock;
  const tick = (a: App) => a.act("take", row(a));
  const type = (n: number) => async (a: App) => { await a.act("edit", { id: "d" }); await a.set("/draft/stock", n); await a.act("save"); };
  const read = (a: App, open: Clash[]) => [left(a), open.filter((c) => !c.path.includes("/log/")).length];
  for (const first of [0, 1] as const) {
    it(`two people tick the same dose: one pill (phone ${first + 1} syncs first)`, async () => {
      expect(await apart(pkg(), start, [[0, tick], [1, tick]], read, first)).toEqual(both([29, 0]));
    });
    it(`a tick here and a refill there both stand (phone ${first + 1} syncs first)`, async () => {
      expect(await apart(pkg(), start, [[1, type(60)], [0, tick]], read, first)).toEqual(both([59, 0]));
    });
    it(`two different counts are a question (phone ${first + 1} syncs first)`, async () => {
      expect(await apart(pkg(), start, [[0, type(60)], [1, type(50)]], (_, open: Clash[]) => open.map((c) => c.path), first)).toEqual(both(["med-daily-doses/doses/d/counted"]));
    });
  }
  it("a tick taken back gives the pill back, also one 2.8.7 took off", async () => {
    const a = open(pkg(), structuredClone(start));
    await tick(a); expect(left(a)).toBe(29); later(); await tick(a); expect(left(a)).toBe(30);
    const old = open(pkg(), { doses: [{ ...dose, stock: 29, taken: true, last: "2026-12-23" }], log: [{ id: "d-2026-12-23", at: "2026-12-23T07:00:00.000Z", dose: "d", name: "Statin", date: "2026-12-23", slot: "Morning", status: "Taken", person: "Me" }], people: [] });
    expect(left(old)).toBe(29); await tick(old); expect(left(old)).toBe(30); later(); await tick(old); expect([left(old), old.rt.failures]).toEqual([29, []]);
  });
});

describe("pill-organizer", () => {
  const pkg = () => shipped("pill-organizer");
  const med = { id: "m", name: "Statin", strength: "20 mg", perDose: 1, slots: ["Morning", "Night"], person: "Me", stock: 28, refillAt: 7, code: "", notes: "" }, start = { days: [], meds: [med], log: [], people: [] };
  const left = (a: App) => a.rows("view/meds")[0].stock, fill = (a: App) => a.act("fill_week");
  const type = (n: number) => async (a: App) => { await a.act("medit", { id: "m" }); await a.set("/mdraft/stock", n); await a.act("msave"); };
  const read = (a: App, open: Clash[]) => [left(a), open.length];
  for (const first of [0, 1] as const) {
    it(`two people fill the same box: the week's pills go once (phone ${first + 1} syncs first)`, async () => {
      expect(await apart(pkg(), start, [[0, fill], [1, fill]], read, first)).toEqual(both([14, 0]));
    });
    it(`a box filled here and a refill there both stand (phone ${first + 1} syncs first)`, async () => {
      expect(await apart(pkg(), start, [[1, type(56)], [0, fill]], read, first)).toEqual(both([42, 0]));
    });
  }
});

describe("streak-sober-days", () => {
  const pkg = () => shipped("streak-sober-days"), start = { habits: [{ id: "h", habit: "Soda", days: 42, why: "" }] };
  const days = (a: App) => a.rows("view/list")[0].days, tap = (a: App) => a.act("bump", { id: "h", v: days(a) });
  for (const first of [0, 1] as const) it(`today tapped on two phones is one day (phone ${first + 1} syncs first)`, async () => {
    expect(await apart(pkg(), start, [[0, tap], [1, tap]], (a, open: Clash[]) => [days(a), open.length], first)).toEqual(both([43, 0]));
  });
  it("a second tap today says so, tomorrow counts again, and a number typed over stands", async () => {
    const a = open(pkg(), structuredClone(start));
    await tap(a); await tap(a); expect([days(a), a.said]).toEqual([43, ["Today is already counted"]]);
    vi.setSystemTime(Date.parse("2026-12-24T09:00:00Z")); await tap(a); expect(days(a)).toBe(44);
    vi.setSystemTime(Date.parse("2026-12-25T09:00:00Z")); await a.act("edit", { id: "h" }); await a.set("/draft/days", 10); await a.act("save");
    vi.setSystemTime(Date.parse("2026-12-26T09:00:00Z")); await tap(a); expect([days(a), a.rt.failures]).toEqual([11, []]);
  });
});

it("a focus round logged on two devices for the same task is two rounds", async () => {
  const log = async (a: App) => { await a.set("/ui/task", "t"); await a.act("log"); }, start = { tasks: [{ id: "t", name: "Essay", tag: "Study", done: false, rounds: 4 }], sessions: [] };
  for (const first of [0, 1] as const) expect(await apart(shipped("deep-focus"), start, [[0, log], [1, log]], (a, open: Clash[]) => [a.rows("view/counted")[0].rounds, a.rows("sessions").length, open.length], first)).toEqual(both([6, 2, 0]));
});

it.each(["live-hub", "live-hub-pro"])("%s: two people who like the same message are two likes, on top of what 2.8.7 counted", async (id) => {
  const start = { rooms: [{ id: "g1", name: "Home" }], messages: [{ id: "m", room: "g1", from: "Ana", text: "Dinner?", kind: "text", up: 3 }], reactions: [] };
  const like = (how: string) => (a: App) => a.act(how, { id: "m", n: 3 }), seen = (a: App, open: Clash[]) => { const m = a.rows("view/msgs")[0]; return [m.up, m.heart, open.length]; };
  for (const first of [0, 1] as const) expect(await apart(shipped(id), start, [[0, like("react_up")], [1, like("react_up")], [1, like("react_heart")]], seen, first)).toEqual(both([5, 1, 0]));
});
