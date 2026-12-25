// @no-shell
// Recurring-date functions in local time, under three zones, across daylight-saving changes and a leap day.
// Node re-reads process.env.TZ on assignment, so one file loops over zones.
import { afterAll, describe, expect, it, vi } from "vitest";
import { utopiaFunctions as U } from "@utopia/runtime/functions";

const call = (name: string, args: Record<string, unknown>) => U[name].run(args, undefined as never);
const next = (date: unknown, every: unknown, from?: unknown) => call("nextDate", { date, every, from });
const p2 = (n: number) => String(n).padStart(2, "0");
const local = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`; };

const zone = process.env.TZ;
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

for (const tz of ["America/New_York", "Asia/Kolkata", "Australia/Lord_Howe"]) {
  describe(`dates in ${tz}`, () => {
    const set = () => { process.env.TZ = tz; };

    it("steps days, weeks and N-unit words", () => {
      set();
      expect(next("2026-12-07", "day")).toBe("2026-12-08");
      expect(next("2026-12-07", "week")).toBe("2026-12-14");
      expect(next("2026-12-07", "2 weeks")).toBe("2026-12-21");
      expect(next("2026-12-07", "3 days")).toBe("2026-12-10");
      expect(next("2026-12-07", "Weeks")).toBe("2026-12-14");
      expect(next("2026-12-07", "fortnight")).toBe("");
      expect(next("2026-12-07", "0 days")).toBe("");
      expect(next("nope", "day")).toBe("");
    });

    it("clamps month ends and keeps the anchor day", () => {
      set();
      expect(next("2026-01-31", "month")).toBe("2026-02-28");
      expect(next("2028-01-31", "month")).toBe("2028-02-29");
      expect(next("2026-01-31", "month", "2026-02-28")).toBe("2026-03-31"); // from the anchor, not from Feb 28
      expect(next("2026-01-31", "2 months")).toBe("2026-03-31");
      expect(next("2026-11-30", "3 months")).toBe("2027-02-28");
      expect(next("2026-12-31", "month")).toBe("2027-01-31");
    });

    it("handles a leap day", () => {
      set();
      expect(next("2028-02-29", "year")).toBe("2029-02-28");
      expect(next("2028-02-29", "year", "2029-03-01")).toBe("2030-02-28");
      expect(next("2028-02-29", "year", "2031-03-01")).toBe("2032-02-29"); // back on the 29th in a leap year
      expect(next("2028-02-28", "day")).toBe("2028-02-29");
      expect(next("2028-02-29", "day")).toBe("2028-03-01");
      expect(next("2027-02-28", "day")).toBe("2027-03-01");
    });

    it("catches up past from, strictly after", () => {
      set();
      expect(next("2026-01-01", "week", "2026-12-07")).toBe("2026-12-10");
      expect(next("2026-01-01", "day", "2026-12-07")).toBe("2026-12-08");
      expect(next("2026-12-07", "day", "2026-12-07")).toBe("2026-12-08");
      expect(next("2026-12-07", "day", "2020-01-01")).toBe("2026-12-07"); // a series that hasn't started yet: its first date
      expect(next("2000-01-31", "month", "2026-12-07")).toBe("2026-12-31");
      expect(next("1990-02-28", "year", "2026-12-07")).toBe("2027-02-28");
    });

    it("lists weekdays", () => {
      set();
      expect(next("2026-12-07", ["mon", "thu"])).toBe("2026-12-10"); // 7 Dec 2026 is a Monday
      expect(next("2026-12-10", ["mon", "thu"])).toBe("2026-12-14");
      expect(next("2026-12-07", ["Monday"])).toBe("2026-12-14");
      expect(next("2026-12-07", ["sun"], "2026-12-20")).toBe("2026-12-27");
      expect(next("2026-12-07", ["xyz"])).toBe("");
      expect(next("2026-12-07", [])).toBe("");
    });

    it("keeps the clock time across a daylight-saving change", () => {
      set();
      // 9:00 stays 9:00 local on both sides of each zone's change (Mar 2026 US, Apr and Oct Lord Howe; Kolkata has none)
      for (const [start, every, end] of [
        ["2026-03-07T09:00", "day", "2026-03-08T09:00"], ["2026-03-08T09:00", "day", "2026-03-09T09:00"], ["2026-03-01T09:00", "week", "2026-03-08T09:00"],
        ["2026-03-04T09:00", "week", "2026-03-11T09:00"], ["2026-04-04T09:00", "day", "2026-04-05T09:00"], ["2026-04-05T09:00", "day", "2026-04-06T09:00"],
        ["2026-10-03T09:00", "day", "2026-10-04T09:00"], ["2026-10-04T09:00", "day", "2026-10-05T09:00"], ["2026-10-31T09:00", "day", "2026-11-01T09:00"],
        ["2026-11-01T09:00", "day", "2026-11-02T09:00"], ["2026-02-08T09:00", "month", "2026-03-08T09:00"], ["2026-03-08T09:00", "month", "2026-04-08T09:00"],
      ] as const) {
        expect(local(next(new Date(start).toISOString(), every) as string)).toBe(end);
      }
      expect(local(next(new Date("2026-03-01T09:00").toISOString(), "day", new Date("2026-03-20T12:00").toISOString()) as string)).toBe("2026-03-21T09:00");
    });

    it("bare dates give bare dates, datetimes give ISO", () => {
      set();
      expect(next("2026-12-07", "day")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(next("2026-12-07T10:30:00.000Z", "day")).toBe("2026-12-08T10:30:00.000Z");
    });

    it("startOf week (the app names Monday), month, year", () => {
      set();
      const s = (date: string, unit: string) => call("startOf", { date, unit, weekStart: "Mon" });
      expect(s("2026-12-07", "week")).toBe("2026-12-07");
      expect(s("2026-12-13", "week")).toBe("2026-12-07"); // Sunday
      expect(s("2026-12-14", "week")).toBe("2026-12-14");
      expect(s("2026-03-01", "week")).toBe("2026-02-23"); // across a month end
      expect(s("2024-03-01", "week")).toBe("2024-02-26"); // across a leap day
      expect(s("2026-03-08", "week")).toBe("2026-03-02"); // a week with a daylight-saving day
      expect(s("2026-03-15", "week")).toBe("2026-03-09");
      expect(s("2026-12-07", "month")).toBe("2026-12-01");
      expect(s("2028-02-29", "month")).toBe("2028-02-01");
      expect(s("2028-02-29", "year")).toBe("2028-01-01");
      expect(s("2026-01-01", "week")).toBe("2025-12-29");
      expect(s("2026-12-07", "decade")).toBe("");
      expect(s("nope", "week")).toBe("");
    });

    it("startOf week follows the person's setting, Sunday unless chosen", () => {
      set();
      const s = (date: string, weekStart?: string) => call("startOf", { date, unit: "week", weekStart });
      expect([s("2026-12-13"), s("2026-12-12")]).toEqual(["2026-12-13", "2026-12-06"]);
      vi.stubGlobal("localStorage", { getItem: () => "6" });
      expect([s("2026-12-13"), s("2026-12-13", "monday")]).toEqual(["2026-12-12", "2026-12-07"]);
      vi.unstubAllGlobals();
    });

    it("startOf reads a datetime in local time", () => {
      set();
      expect(call("startOf", { date: new Date(2026, 11, 1, 0, 30).toISOString(), unit: "month" })).toBe("2026-12-01");
      expect(call("startOf", { date: new Date(2026, 10, 30, 23, 30).toISOString(), unit: "month" })).toBe("2026-11-01");
    });

    it("weekday names", () => {
      set();
      expect(call("weekday", { date: "2026-12-07" })).toBe("mon");
      expect(call("weekday", { date: "2026-12-13" })).toBe("sun");
      expect(call("weekday", { date: "2028-02-29" })).toBe("tue");
      expect(call("weekday", { date: new Date(2026, 11, 7, 23, 30).toISOString() })).toBe("mon");
      expect(call("weekday", { date: "nope" })).toBe("");
    });

    it("formatDate: short, long, time; patterns still work; empty is empty", () => {
      set();
      const iso = new Date(2026, 11, 7, 15, 5).toISOString();
      expect(call("formatDate", { value: "2026-12-07", format: "short" })).toMatch(/7/);
      expect(call("formatDate", { value: "2026-12-07", format: "long" })).toMatch(/2026/);
      expect(call("formatDate", { value: iso, format: "time" })).toMatch(/(3|15).05/);
      expect(call("formatDate", { value: "2026-12-07", format: "yyyy-MM-dd" })).toBe("2026-12-07");
      expect(call("formatDate", { value: "", format: "short" })).toBe("");
      expect(call("formatDate", { value: "nope", format: "long" })).toBe("");
    });
  });
}
