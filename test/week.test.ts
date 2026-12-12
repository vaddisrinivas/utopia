// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { fiscalYear, isWeekend, sinceWeekStart, weekend, weekStart } from "../src/renderer/week";

afterEach(() => localStorage.clear());
const d = (s: string) => new Date(`${s}T12:00`);
describe("week conventions (U017)", () => {
  it("defaults: Sunday first, Saturday and Sunday weekend, January fiscal start", () => {
    expect([weekStart(), weekend(), sinceWeekStart(d("2026-12-13")), fiscalYear(d("2026-12-13"))]).toEqual([0, [0, 6], 0, 2026]);
  });
  it("a chosen Monday start moves the week; Sunday is then the sixth day", () => {
    localStorage.setItem("utopia:weekStart", "1");
    expect([sinceWeekStart(d("2026-12-14")), sinceWeekStart(d("2026-12-13"))]).toEqual([0, 6]);
  });
  it("a Friday–Saturday weekend; junk is ignored", () => {
    localStorage.setItem("utopia:weekend", "5,6,x,9");
    expect([isWeekend(d("2026-12-11")), isWeekend(d("2026-12-13"))]).toEqual([true, false]);
    localStorage.setItem("utopia:weekStart", "9");
    expect(weekStart()).toBe(0);
  });
  it("a fiscal year starting in April is named by the year it ends in", () => {
    localStorage.setItem("utopia:fiscalStart", "4");
    expect([fiscalYear(d("2026-03-31")), fiscalYear(d("2026-04-01"))]).toEqual([2026, 2027]);
  });
});
