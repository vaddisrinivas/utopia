// @vitest-environment node
// 2.8.8 NUMBERS (audit items 8): one reader for written amounts; a wrong number is never returned in place of "not a number".
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decimalMark, localeMark, parseNumber } from "@utopia/util/decimal";
import { coerce as cell, total } from "@utopia/blocks/grid";
import { parseAmount, parseBankCsv, parseStatement } from "@utopia/blocks/bank";
import { coerce } from "@utopia/runtime/package";
import { readRows } from "@utopia/import/rows";
import { money } from "../packages/kit/components/money";

const bank: [string, string | undefined, number | null][] = [
  ["Rs. 500", undefined, 500], ["Rs.1,250", undefined, 1250], ["Rs. 1,250.00", "en-IN", 1250], ["₹1,23,456.78", "en-IN", 123456.78], ["INR 500/-", "en-IN", 500], ["kr. 100", "da-DK", 100],
  ["12,50", undefined, 12.5], ["12,50 €", "de-DE", 12.5], ["1.234,56 €", "de-DE", 1234.56], ["1 234,56", "fr-FR", 1234.56], ["1\u202f234,56\u00a0€", "fr-FR", 1234.56], ["CHF 1’234.50", "de-CH", 1234.5],
  ["$1,234.56", "en-US", 1234.56], ["US$ 12", "en-US", 12], ["R$ 1.234,00", "pt-BR", 1234], ["(45.00)", undefined, -45], ["($45.00)", undefined, -45], ["45.00-", undefined, -45], ["-₹45", undefined, -45], ["$ -45", undefined, -45],
  ["45.10 DR", undefined, -45.1], ["45.10Cr", undefined, 45.1], ["१२", "hi-IN", 12], ["१,२३,४५६.७८", "hi-IN", 123456.78], ["١٢٫٥", "ar-EG", 12.5], ["١٬٢٣٤٫٥٦ ر.س.", "ar-SA", 1234.56],
  ["1,234", "en-US", 1234], ["1,234", "de-DE", 1.23], ["1.234", "de-DE", 1234], ["1.234", undefined, 1234],
  ["", undefined, null], ["n/a", undefined, null], ["12 apples", undefined, null], ["1.2.3", undefined, null], ["12,34,5", undefined, null], ["12-05-2026", undefined, null], ["1e3", undefined, null], ["5 km", undefined, null], ["12 34", undefined, null],
];

describe("written amounts", () => {
  it("reads real bank inputs per locale, or says it is not a number", () => {
    expect(bank.map(([t, l]) => [t, l, parseAmount(t, undefined, l)])).toEqual(bank);
  });
  it("reads a column one way", () => {
    expect(decimalMark(["1,234", "12,50"])).toBe(",");
    expect(decimalMark(["1,234", "12.50"])).toBe(".");
    expect(decimalMark(["1,234", "1,234,567"])).toBe(".");
    expect(decimalMark(["1,234"])).toBeUndefined();
    expect(decimalMark(["12,50", "12.50"])).toBeNull();
    expect(parseBankCsv("Date;Description;Amount\n01/12/2026;A;1,234\n02/12/2026;B;12,50\n").map((r) => r.amount)).toEqual([1.23, 12.5]);
    expect(parseBankCsv('Date,Description,Amount\n12/01/2026,A,"1,234"\n12/02/2026,B,12.50\n').map((r) => r.amount)).toEqual([1234, 12.5]);
  });
  it("counts the bank lines it could not read instead of guessing them", () => {
    const skipped: { line: number; text: string }[] = [];
    expect(parseBankCsv("Date,Description,Amount\n12/01/2026,A,12 apples\n12/02/2026,B,Rs. 5\n", {}, skipped).map((r) => r.amount)).toEqual([5]);
    expect(skipped).toEqual([{ line: 2, text: "12/01/2026, A, 12 apples" }]);
  });
  it("the statement function says which lines it could not read", async () => {
    const { utopiaFunctions } = await import("@utopia/runtime/functions");
    const run = (skipped?: boolean) => utopiaFunctions.statement.run({ text: "Date,Description,Amount\n12/01/2026,A,twelve\n", skipped }, {} as never);
    expect([run(), run(true)]).toEqual([[], [{ line: 2, text: "12/01/2026, A, twelve" }]]);
  });
  it("YNAB keeps the text it could not read", () => {
    const rows = readRows("ynab", 'Date,Payee,Outflow,Inflow\n2026-01-02,A,"Rs. 500",\n2026-01-03,B,twelve,\n2026-01-04,C,,"(45.00)"\n2026-01-05,D,0.1,0.3\n');
    expect(rows.map((r) => r.amount)).toEqual([-500, "twelve", -45, 0.2]);
  });
  it("a number field takes a written amount and leaves the rest as typed", () => {
    expect(["Rs. 500", "१२.५", "12,50", "1.250,00", "007", "12 apples"].map((v) => coerce(v, "number"))).toEqual([500, 12.5, 12.5, 1250, "007", "12 apples"]);
  });
  it("a grid cell accepts 12. then 12.0 then 12.05", () => {
    expect(["1", "12", "12.", "12.0", "12.05", "12.50", "-", "abc", ""].map((t) => cell("number", t))).toEqual([1, 12, "12.", 12, 12.05, 12.5, "-", "abc", ""]);
    expect([cell("number", "12,50", "."), cell("number", "1.250", ","), cell("number", "1.250", ".")]).toEqual([12.5, 1250, 1.25]);
    expect(total(["12,50", 1, "x"], "sum")).toBe(13.5);
  });
  it("money text on screen is not multiplied", () => {
    expect(money("12,50", "EUR", "en-US")).toContain("12.50");
  });
  it("round-trips what Intl writes, in many locales", () => {
    const locales = ["en-US", "en-IN", "de-DE", "de-CH", "fr-FR", "es-ES", "pt-BR", "nl-NL", "sv-SE", "ru-RU", "hi-IN-u-nu-deva", "bn-IN-u-nu-beng", "te-IN-u-nu-telu", "ar-EG", "ar-SA", "fa-IR"];
    fc.assert(fc.property(fc.integer({ min: -2_000_000_000, max: 2_000_000_000 }), fc.integer({ min: 0, max: 3 }), fc.constantFrom(...locales), (i, d, l) => {
      const n = i / 10 ** d, text = new Intl.NumberFormat(l, { maximumFractionDigits: 3 }).format(n);
      expect([text, l, parseNumber(text, { decimal: localeMark(l) })]).toEqual([text, l, n]);
    }), { numRuns: 1500 });
    const cur: [string, string][] = [["en-US", "USD"], ["en-IN", "INR"], ["de-DE", "EUR"], ["de-CH", "CHF"], ["fr-FR", "EUR"], ["pt-BR", "BRL"], ["ja-JP", "JPY"], ["sv-SE", "SEK"], ["da-DK", "DKK"], ["pl-PL", "PLN"], ["cs-CZ", "CZK"], ["hu-HU", "HUF"], ["ru-RU", "RUB"], ["ar-EG", "EGP"], ["ar-SA", "SAR"], ["en-GB", "GBP"], ["ko-KR", "KRW"], ["zh-CN", "CNY"], ["th-TH", "THB"], ["he-IL", "ILS"], ["tr-TR", "TRY"]];
    fc.assert(fc.property(fc.integer({ min: -2_000_000_000, max: 2_000_000_000 }), fc.constantFrom(...cur), (i, [l, currency]) => {
      const f = new Intl.NumberFormat(l, { style: "currency", currency }), n = i / 10 ** f.resolvedOptions().maximumFractionDigits!, text = f.format(n);
      expect([text, parseNumber(text, { money: true, locale: l })]).toEqual([text, n]);
    }), { numRuns: 1500 });
  });
});

describe("statement dates: one order per column", () => {
  const days = (dates: string[], locale?: string) => parseBankCsv(`Date,Description,Amount\n${dates.map((d) => `${d},A,1`).join("\n")}\n`, { locale }).map((r) => r.date);
  it("a value above 12 decides for every row; else the locale", () => {
    expect(days(["03/04/2026", "25/04/2026"], "en-US")).toEqual(["2026-04-03", "2026-04-25"]);
    expect(days(["03/04/2026"], "en-IN")).toEqual(["2026-04-03"]);
    expect(days(["03/04/2026"], "en-US")).toEqual(["2026-03-04"]);
    expect(days(["03/04/2026"])).toEqual(["2026-03-04"]);
    expect(days(["०३/०४/२०२६"], "hi-IN")).toEqual(["2026-04-03"]);
  });
  it("QIF apostrophe years count as evidence", () => {
    expect(parseStatement("!Type:Bank\nD3/ 4'26\nT1\n^\nD25/ 4'26\nT1\n^\n").map((r) => r.date)).toEqual(["2026-04-25", "2026-04-03"]);
  });
});
