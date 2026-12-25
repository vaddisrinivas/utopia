// @no-shell
import { beforeAll, describe, expect, it } from "vitest";
import { ageOfMoney, markDupes, monthly, parseDate, rollover, targets } from "@utopia/blocks/bank";
import { loadTypes, typeFunctions } from "@utopia/runtime/typefns";
import { valueFor } from "@utopia/blocks/notionEdit";

describe("numbers and dates written as text (NUMBERS-rest)", () => {
  it("monthly, targets and rollover count 1,200 and 12,50", () => {
    expect(monthly({ list: [{ date: "2026-12-02", amount: "1,200" }, { date: "2026-12-03", amount: "12,50" }], months: 1, to: "2026-12" })[0].value).toBe(1212.5);
    expect(targets({ list: [{ name: "a", goal: "$1,000", saved: "250" }], today: "2026-12-01" })[0]).toMatchObject({ left: 750, pct: 25 });
    expect(rollover({ list: [{ cat: "a", limit: "1,000" }], spent: [{ cat: "a", date: "2026-12-02", amount: "12,50" }], today: "2026-12-05" })[0]).toMatchObject({ available: 987.5 });
  });
  it("a day the month doesn't have is not a date", () => {
    expect(parseDate("31/02/2026", "dmy")).toBeNull();
    expect(parseDate("2026-04-31")).toBeNull();
    expect(parseDate("29 Feb 2027")).toBeNull();
    expect(parseDate("29/02/2028", "dmy")).toBe("2028-02-29");
  });
});
describe("Notion cells", () => {
  it("12,50 is a number, not a cleared cell", () => {
    expect(valueFor({ id: "n", name: "n", type: "number" } as never, "12,50")).toEqual({ type: "number", number: 12.5 });
  });
});

beforeAll(async () => { await loadTypes(); });

describe('a stored "1.234" is a decimal', () => {
  const on = (amount: unknown) => [{ date: "2026-12-02", amount }];
  it("in every money function", () => {
    expect(monthly({ list: on("1.234"), months: 1, to: "2026-12" })[0].value).toBe(1.23);
    expect(targets({ list: [{ name: "a", goal: "99.999", saved: "1.234" }], today: "2026-12-01" })[0]).toMatchObject({ saved: 1.23, left: 98.77 });
    expect(rollover({ list: [{ cat: "a", limit: "99.999" }], spent: [{ cat: "a", date: "2026-12-02", amount: "1.234" }], today: "2026-12-05" })[0]).toMatchObject({ available: 98.77 });
    expect(ageOfMoney({ income: [{ date: "2026-12-01", amount: "1.234" }, { date: "2026-12-11", amount: 100 }], spent: [{ date: "2026-12-21", amount: 2 }] })).toBeLessThan(17);
    expect(markDupes([{ date: "2026-12-02", amount: -1.23 }], on("1.234"))[0].dup).toBe(true);
  });
  it("monthly and moneySum agree on written amounts", () => {
    const list = ["1,200", "12,50", "$1,200", "1.234", 7.5, "99.999", "€3"].map((amount) => ({ date: "2026-12-02", amount }));
    const sum = Number(typeFunctions.moneySum.run({ list, field: "amount" }, {} as never));
    expect(monthly({ list, months: 1, to: "2026-12" })[0].value).toBe(Math.round(sum * 100) / 100);
    expect(sum).toBeCloseTo(2524.233, 6);
  });
  it('"(12)" is a negative amount to both', () => {
    expect(Number(typeFunctions.moneySum.run({ list: ["(12)"] }, {} as never))).toBe(-12);
    expect(targets({ list: [{ name: "a", goal: 0, saved: "(12)" }], today: "2026-12-01" })[0].saved).toBe(-12);
  });
});
