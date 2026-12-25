// A clock that is wrong for a while: ahead, behind, put right again. What only waits must not wait for that date, and nothing goes for good because of it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ls, mem } from "./backupWorld";
import { counted, newDay, over, since, type Days } from "@utopia/util/time";
import { localDay } from "@utopia/util/date";
import { passed } from "@utopia/util/recur";

const { library } = await import("@utopia/device/device");
const { backupText } = await import("@utopia/device/backup");
const { backupTo, due, listBackups, outOf, timedName } = await import("@utopia/device/backups");
const { due: agentsDue } = await import("@utopia/runner/agents");
const { parsePackage } = await import("@utopia/runtime/package");

const NOW = new Date(2026, 11, 23, 12).getTime(), HOUR = 36e5, DAY = 24 * HOUR;
beforeEach(() => { ls.clear(); library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")))); });
afterEach(() => vi.useRealTimers());

describe("how long ago", () => {
  it("the time passed", () => expect(since(NOW - HOUR, NOW)).toBe(HOUR));
  it("now is no time ago", () => expect(since(NOW, NOW)).toBe(0));
  it("a time that lies ahead is long ago", () => expect(since(NOW + 1, NOW)).toBe(Infinity));
});

describe("days this device was on", () => {
  const run = (...days: string[]) => days.reduce<Days | undefined>((was, d) => newDay(was, d), undefined)!;
  it("counts a date once, also after another one", () => { expect(run("2026-12-01", "2026-12-01", "2026-12-02").n).toBe(2); expect(run("2026-12-01", "2027-12-01", "2026-12-01").n).toBe(2); });
  it("a date that lay ahead counts no more once the clock is back", () => expect(Object.keys(run("2026-12-01", "2027-12-01", "2026-12-01", "2026-12-02").seen!)).toEqual(["2026-12-01", "2026-12-02"]));
  it("a restart in between changes nothing", () => expect(newDay(JSON.parse(JSON.stringify(run("2026-12-01"))), "2026-12-02")).toEqual(run("2026-12-01", "2026-12-02")));
  it("days with 23 and 25 hours count as one each", () => {
    const days = Array.from({ length: 48 }, (_, i) => localDay(new Date(2026, 9, 24).getTime() + i * HOUR)); // over the change to winter time in Europe
    expect(run(...days).n).toBe(new Set(days).size);
  });
  it("the list stays short, the count goes on", () => { const d = run(...Array.from({ length: 500 }, (_, i) => localDay(NOW + i * DAY))); expect([d.n, Object.keys(d.seen!).length]).toEqual([500, 400]); });
});

describe("over for good", () => {
  const day = (i: number) => localDay(NOW + i * DAY), span = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => day(from + i));
  /** Seen `before`, put away at `at`, seen `after`: over after 30 days? */
  const end = (before: string[], at: number, after: string[], counted = true) => { const was = before.reduce<Days | undefined>(newDay, undefined); return over({ at, ...(counted && { n: was?.n }) }, 30, [...after].reduce<Days | undefined>(newDay, was)!); };
  it("after 30 whole days on, not a day before", () => expect([end([day(0)], NOW, span(1, 30)), end([day(0)], NOW, span(1, 31))]).toEqual([false, true]));
  it("not by one date far ahead", () => expect(end([day(0)], NOW, [day(366)])).toBe(false));
  it("a wrong date at each start, ahead or behind, another one each time: never before 30 real days", () => {
    for (const [wrong, ends] of [[(i: number) => day(400 + 37 * i), true], [(i: number) => day(400 + i), true], [(i: number) => day(-400 + i), false], [() => "1970-01-01", false]] as const) { // behind at each start: it can't be told apart, so it stays
      const starts = (days: number) => span(1, days).flatMap((d, i) => [wrong(3 * i), d, wrong(3 * i + 1), d, wrong(3 * i + 2), d]);
      for (let n = 1; n <= 30; n++) expect(end([day(0)], NOW, starts(n)), `${wrong(0)} ${n}`).toBe(false);
      expect(end([day(0)], NOW, starts(31)), wrong(0)).toBe(ends);
    }
  });
  it("forty starts under dates far apart, never the right one", () => expect(end([day(0)], NOW, Array.from({ length: 40 }, (_, i) => day(400 + 37 * i)))).toBe(false));
  it("put away under a date ahead: from the last day known then, so it ends", () => expect([end([day(0)], NOW + 366 * DAY, span(1, 30)), end([day(0)], NOW + 366 * DAY, span(1, 31))]).toEqual([false, true]));
  it("put away before days were counted: from the first counted day", () => expect([end([], NOW - 29 * DAY, span(0, 30), false), end([], NOW - 29 * DAY, span(0, 31), false)]).toEqual([false, true]));
  it("one on every few days ends too", () => expect(end([day(0)], NOW, Array.from({ length: 31 }, (_, i) => day(5 * (i + 1))))).toBe(true));
});

describe("again after a while", () => {
  it("a last time that lies ahead doesn't stop it, an hour or a month", () => { for (const every of ["hour", "day", "week", "month"] as const) expect(passed(NOW + 366 * DAY, every, NOW, 0)).toBe(true); });
  it("a right clock waits as before", () => { expect(passed(NOW - HOUR, "day", NOW, 0)).toBe(false); expect(passed(NOW - 25 * HOUR, "day", NOW, 0)).toBe(true); });
  it("an agent that ran under a date ahead runs again, once", () => {
    const run = (at: number) => ({ source: "agent", agent: "Tidy", at }), at = (runs: number[]) => agentsDue([{ name: "Tidy", on: true, every: "daily" } as never], { list: () => runs.map(run) } as never, NOW).length;
    expect(at([NOW + 366 * DAY])).toBe(1);
    expect(at([NOW + 366 * DAY, NOW - 60_000])).toBe(0);
  });
});

describe("automatic backups", () => {
  const plan = (last: number, fail?: number) => ({ to: "folder" as const, every: "day" as const, keep: 10, seal: false, last: { at: last, to: "folder" }, ...(fail && { fail: { at: fail, msg: "" } }) });
  it("one made under a date a year ahead doesn't stop them for a year", () => expect(due(plan(NOW + 366 * DAY), NOW)).toBe(true));
  it("nor does a failure noted under one", () => expect(due(plan(NOW - 2 * DAY, NOW + 366 * DAY), NOW)).toBe(true));
  it("one made under a date long ago: due at once, then daily", () => { expect(due(plan(NOW - 366 * DAY), NOW)).toBe(true); expect(due(plan(NOW), NOW + 2 * HOUR)).toBe(false); });
});

describe("which backups go", () => {
  it("none while there is room", () => { expect(outOf([], [], 3)).toEqual([]); expect(outOf(["a", "b", "c"], ["a", "b", "c"], 3)).toEqual([]); });
  it("the ones written first", () => expect(outOf(["d", "a", "c", "b"], ["a", "b", "c", "d"], 2)).toEqual(["d", "a"]));
  it("only what this device wrote and what is there", () => expect(outOf(["a", "gone", "b"], ["theirs", "a", "b"], 1)).toEqual(["a"]));
  it("never the last one, even with none to keep", () => expect(outOf(["a", "b"], ["a", "b"], 0)).toEqual(["a"]));
});

describe("the backups that are kept", () => {
  const make = async (s: ReturnType<typeof mem>, keep: number, ...at: number[]) => { const out: string[] = []; for (const t of at) out.push(await backupTo(s, backupText(false), keep, new Date(t))); return out; };
  it("after as many dated ahead as are kept, each new one stays and the oldest written goes", async () => {
    const s = mem(), ahead = await make(s, 3, NOW + 366 * DAY, NOW + 367 * DAY, NOW + 368 * DAY);
    const [a] = await make(s, 3, NOW);
    expect([...s.f.keys()].sort()).toEqual([a, ahead[1], ahead[2]].sort());
    const more = await make(s, 3, NOW + DAY, NOW + 2 * DAY);
    expect([...s.f.keys()].sort()).toEqual([a, ...more].sort());
  });
  it("a clock two hours off, two kept: the one just written stays", async () => { // ahead, then right again; and right, then behind
    for (const off of [2 * HOUR, -2 * HOUR]) { const s = mem(), [, b] = await make(s, 2, NOW + Math.max(off, 0), NOW + Math.max(off, 0) + 6e4), [c] = await make(s, 2, NOW + Math.min(off, 0)); expect([...s.f.keys()].sort()).toEqual([b, c].sort()); }
  });
  it("made under a date long ago, the one just written stays", async () => {
    const s = mem(); await make(s, 2, NOW, NOW + DAY);
    const [old] = await make(s, 2, NOW - 3000 * DAY);
    expect(s.f.has(old)).toBe(true); expect(s.f.size).toBe(2);
  });
  it("only one kept: always the last one written", async () => { const s = mem(); await make(s, 1, NOW + 366 * DAY); const [a] = await make(s, 1, NOW); expect([...s.f.keys()]).toEqual([a]); });
  it("written twice in one second, it counts as the newest", async () => { const s = mem(); const [a] = await make(s, 2, NOW, NOW + DAY, NOW); expect(s.f.has(a)).toBe(true); await make(s, 2, NOW + 2 * DAY); expect(s.f.has(a)).toBe(true); });
  it("a right clock: the newest stay, another device's is left alone", async () => {
    const theirs = timedName(new Date(NOW - 99 * DAY)), s = mem({ [theirs]: "{}" }), all = await make(s, 2, NOW, NOW + DAY, NOW + 2 * DAY);
    expect(await listBackups(s)).toEqual([all[2], all[1], theirs]);
  });
});

describe("a day by the relay's clock", () => {
  const was = { day: "2026-12-23", n: 4 };
  it("counts whatever this device's own date says, and only once", () => {
    expect(counted(was, "2027-06-01", "2026-12-23", "a")).toEqual(was);
    expect(counted(was, "2026-01-01", "2026-12-24", "a")).toEqual({ day: "2026-12-24", n: 5, seen: { "2026-12-23": 1, "2026-12-24": 1 } });
  });
  it("puts a date right that was written under a wrong clock, without a day for it", () => {
    const right = counted({ day: "2030-01-01", n: 4 }, "2030-01-02", "2026-12-23", "b");
    expect(right).toEqual({ ...was, seen: { "2030-01-01": 1, "2026-12-23": 1 } }); expect(counted(right, "x", "2026-12-24", "b").n).toBe(5);
  });
});
