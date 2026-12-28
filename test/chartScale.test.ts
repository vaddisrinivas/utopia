// Chart ticks, short date labels, heatmap month labels and the Vega theme.
import { describe, expect, it } from "vitest";
import { monthLabels, niceTicks, shortDate, vegaTheme } from "@utopia/core/chartScale";

describe("niceTicks", () => {
  it.each([[90, 100, 25, 4], [100, 100, 25, 4], [45, 50, 10, 5], [7, 8, 2, 4], [1234, 1250, 250, 5], [0.9, 1, 0.25, 4]])("%s: top %s, step %s, %s sections", (max, top, step, sections) => {
    expect(niceTicks(max)).toEqual({ max: top, step, sections });
  });
  it.each([[1, 1, 1, 1], [2, 2, 1, 2], [3, 3, 1, 3], [4, 4, 1, 4], [5, 5, 1, 5], [10, 10, 2, 5], [45, 50, 10, 5]])("counts of whole things have whole numbers on the axis: %s", (max, top, step, sections) => {
    expect(niceTicks(max, true)).toEqual({ max: top, step, sections });
  });
  it("never leaves data above the top, and nothing or junk gives a unit scale", () => {
    for (const m of [3, 13, 67, 88, 999, 12345]) expect(niceTicks(m).max).toBeGreaterThanOrEqual(m);
    expect(niceTicks(0).max).toBe(1);
    expect(niceTicks(NaN).max).toBe(1);
  });
});

describe("shortDate", () => {
  it("shortens a date and a month, leaves other labels", () => {
    expect(shortDate("2026-12-03", "en")).toBe("Dec 3");
    expect(shortDate("2026-12", "en")).toBe("Dec");
    expect(shortDate("2026-12-03T10:00:00", "en-GB")).toBe("3 Dec");
    expect(shortDate("Week 3")).toBe("Week 3");
    expect(shortDate("2026-13-45", "en")).not.toMatch(/Invalid/);
  });
});

describe("monthLabels", () => {
  it("drops a label that has no room after the previous one", () => {
    expect(monthLabels(["Jun", "", "", "", "Jul", "Aug", "", "", "", "Sep"])).toEqual(["Jun", "", "", "", "Jul", "", "", "", "", "Sep"]);
    expect(monthLabels(["Jun", "Jul", "Aug"], 1)).toEqual(["Jun", "Jul", "Aug"]);
  });
});

describe("vegaTheme", () => {
  it("is transparent, with theme text, grid and the accent for marks", () => {
    const t = vegaTheme({ text: "#fff", muted: "#999", border: "#333", accent: "#38f", series: ["#1", "#2"] });
    expect(t.background).toBe("transparent");
    expect(t.axis).toMatchObject({ labelColor: "#999", gridColor: "#333", domainColor: "#333" });
    expect(t.bar.fill).toBe("#38f");
    expect(t.range.category).toEqual(["#1", "#2"]);
  });
});
