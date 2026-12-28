// 2.8.7 FIXDATA (HUNT-E E4/E5): a comma decimal is never read as a hundred times the amount.
import { describe, expect, it } from "vitest";
import { parseQuick } from "@utopia/util/quickadd";
import { coerce } from "@utopia/runtime/package";
import { readRows } from "@utopia/import/rows";
import { parseAmount } from "@utopia/blocks/bank";

describe("comma decimals", () => {
  it("quick add", () => {
    for (const t of ["coffee €4,50", "Kaffee 4,50 EUR"]) expect(parseQuick(t, new Date(), "de").amount).toBe("4.50");
    expect(parseQuick("rent €1.234,50").amount).toBe("1234.50");
    expect(parseQuick("rent $1,200").amount).toBe("1200");
  });
  it("number fields", () => {
    expect(["12,50", "1.234,56", "1,200", "1,234.5", "1,000,000", "0,125", "3.141", "007", "1.2.3"].map((v) => coerce(v, "number"))).toEqual([12.5, 1234.56, 1200, 1234.5, 1000000, 0.125, 3.141, "007", "1.2.3"]);
  });
  it("YNAB and bank amounts", () => {
    expect(readRows("ynab", 'Date,Payee,Outflow,Inflow\n2026-01-02,Cafe,"12,50€","0,00€"')[0].amount).toBe(-12.5);
    expect([parseAmount("1.234"), parseAmount("12.50"), parseAmount("0.125")]).toEqual([1234, 12.5, 0.13]);
  });
});
