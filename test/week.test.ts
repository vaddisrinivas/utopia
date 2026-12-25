// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sinceWeekStart, weekStart } from "@utopia/util/week";

afterEach(() => localStorage.clear());
const d = (s: string) => new Date(`${s}T12:00`);
describe("week conventions (U017)", () => {
  it("defaults to Sunday first", () => {
    expect([weekStart(), sinceWeekStart(d("2026-12-13"))]).toEqual([0, 0]);
  });
  it("a chosen Monday start moves the week; Sunday is then the sixth day", () => {
    localStorage.setItem("utopia:weekStart", "1");
    expect([sinceWeekStart(d("2026-12-14")), sinceWeekStart(d("2026-12-13"))]).toEqual([0, 6]);
  });
  it("junk is ignored", () => {
    localStorage.setItem("utopia:weekStart", "9");
    expect(weekStart()).toBe(0);
  });
});
