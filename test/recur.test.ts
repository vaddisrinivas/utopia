// @no-shell
// One calendar for everything that repeats (ADR 0159). Each case is a difference there was between the copies.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { due as agentsDue, type Agent } from "@utopia/runner/agents";
import { makeLedger } from "@utopia/runner/runs";
import { utopiaFunctions as functions } from "@utopia/runtime/functions";
import { compile } from "@utopia/blocks/notionCalc";
import { nextAfter } from "@utopia/util/recur";

const zone = process.env.TZ;
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
beforeEach(() => void (process.env.TZ = "America/New_York"));

const at = (s: string) => new Date(s).getTime();
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as Storage; };
const dueAt = (every: string, last: string, now: string) => {
  const ledger = makeLedger(store());
  ledger.add({ source: "agent", agent: "A", at: at(last), ok: true, text: "Done" } as never);
  return agentsDue([{ name: "A", on: true, every } as Agent], ledger, at(now)).length === 1;
};

describe("an agent's turn", () => {
  it("monthly is a calendar month, not 30 days", () => {
    expect(dueAt("Monthly", "2026-02-01T09:00", "2026-03-01T09:00")).toBe(true); // 28 days
    expect(dueAt("Monthly", "2026-01-01T09:00", "2026-01-31T10:00")).toBe(false); // 30 days, still January
    expect(dueAt("Monthly", "2026-01-31T09:00", "2026-02-28T09:00")).toBe(true);
  });
  it("daily stays daily across a daylight-saving change", () => {
    expect(dueAt("Daily", "2026-03-07T09:00", "2026-03-08T09:00")).toBe(true); // 23 hours
  });
  it("a tick a little early in its minute doesn't cost a turn", () => {
    expect(dueAt("Hourly", "2026-12-09T10:00:40", "2026-12-09T11:00:20")).toBe(true);
    expect(dueAt("Hourly", "2026-12-09T10:00:40", "2026-12-09T10:20:00")).toBe(false);
    expect(dueAt("Daily", "2026-12-09T10:00:40", "2026-12-10T10:00:20")).toBe(true);
    expect(dueAt("Weekly", "2026-12-02T10:00:40", "2026-12-08T10:00:20")).toBe(false);
  });
});

it("a formula's month ends on the last day there is", () => {
  const f = (e: string) => compile(e)({ page: { object: "page", id: "a", properties: { Due: { type: "date", date: { start: "2026-01-31", end: null, time_zone: null } } } } as never, schema: {}, now: 0 });
  expect(f('formatDate(dateAdd(prop("Due"), 1, "months"), "YYYY-MM-DD")')).toBe("2026-02-28");
  expect(f('formatDate(dateSubtract(prop("Due"), 2, "months"), "YYYY-MM-DD")')).toBe("2025-11-30");
});

it("a weekday series doesn't come before its first date", () => {
  const next = (date: string, every: unknown, from: string) => functions.nextDate.run({ date, every, from }, undefined as never);
  expect(next("2026-12-21", ["mon", "thu"], "2026-12-08")).toBe("2026-12-21");
  expect(next("2026-12-22", ["mon", "thu"], "2026-12-08")).toBe("2026-12-24"); // the first date isn't a listed day
});

it("a year on keeps its clock time when the 1st of that month skips it", () => {
  process.env.TZ = "Australia/Lord_Howe"; // 1 October 2017: 02:00 to 02:30 never was
  const next = functions.nextDate.run({ date: new Date("2016-10-20T02:14").toISOString(), every: "year" }, undefined as never) as string;
  expect([new Date(next).getHours(), new Date(next).getMinutes()]).toEqual([2, 14]);
});

it("a series past the last date there is ends, it doesn't hang", () => {
  expect(functions.nextDate.run({ date: "2026-01-01", every: "300000 years" }, undefined as never)).toBe("");
});
it("a series on weekdays from no real date has no next time, and doesn't hang", () => expect(nextAfter({ start: NaN, every: [1] }, 0)).toBeNaN());
