// @no-shell
import { beforeAll, describe, expect, it } from "vitest";
import { utopiaFunctions as U } from "@utopia/runtime/functions";
import { graphemes, loadTypes, typeCallProblems } from "@utopia/runtime/typefns";

const run = (name: string, args: Record<string, unknown> = {}, locale = "en-US") => U[name].run(args, { locale } as never);
beforeAll(async () => { await loadTypes(); });

describe("money", () => {
  it("adds exactly (0.1 + 0.2)", () => {
    expect(run("moneyAdd", { a: "0.1", b: "0.2" })).toBe("0.3");
    expect(run("moneySub", { a: "1", b: "0.9" })).toBe("0.1");
    expect(run("moneyMul", { a: "19.99", b: "3" })).toBe("59.97");
  });
  it("sums a list path, skipping empty values", () => {
    expect(run("moneySum", { list: [{ p: "0.1" }, { p: "0.2" }, { p: "" }, {}, { p: "1,000.05" }], field: "p" })).toBe("1000.35");
    expect(run("moneySum", { list: ["0.1", "0.2"] })).toBe("0.3");
    expect(run("moneySum", { list: undefined })).toBe("0");
  });
  it("rounds half-even by default", () => {
    expect(run("moneyRound", { value: "2.345" })).toBe("2.34");
    expect(run("moneyRound", { value: "2.355" })).toBe("2.36");
    expect(run("moneyRound", { value: "2.345", mode: "up" })).toBe("2.35");
    expect(run("moneyRound", { value: "-2.5", digits: 0 })).toBe("-2");
    expect(run("moneyRound", { value: "2.341", mode: "ceil" })).toBe("2.35");
  });
  it("formats with a currency through Intl, to the currency's own digits", () => {
    expect(run("moneyFormat", { value: "1234.5", currency: "USD" })).toBe("$1,234.50");
    expect(run("moneyFormat", { value: "1234.565", currency: "USD" })).toBe("$1,234.56");
    expect(run("moneyFormat", { value: "1234.5", currency: "JPY" })).toBe("¥1,234");
    expect(run("moneyFormat", { value: "1234.5", locale: "en-GB" })).toBe("£1,234.50"); // none named: the device's own, as formatCurrency's "auto"
    expect(run("moneyFormat", { value: "1234.5", currency: "auto", locale: "de-DE" })).toContain("€");
    expect(run("moneyFormat", { value: "1234567.5", currency: "INR", locale: "en-IN" })).toBe("₹12,34,567.50");
  });
  it("refuses what is not an amount", () => {
    expect(() => run("moneyAdd", { a: "abc", b: "1" })).toThrow(/not an amount/);
    expect(() => run("moneyAdd", { a: "Infinity", b: "1" })).toThrow(/not an amount/);
    expect(() => run("moneyRound", { value: "1", mode: "sideways" })).toThrow(/mode must be/);
  });
  it("keeps huge amounts exact", () => expect(run("moneyAdd", { a: "9007199254740993", b: "0.01" })).toBe("9007199254740993.01"));
});

describe("dates", () => {
  it("tells the kinds apart", () => {
    const k = (v: string) => run("dateKind", { value: v });
    expect(k("2027-03-14")).toBe("date");
    expect(k("2027-03-14T09:30")).toBe("datetime");
    expect(k("2027-03-14T09:30:00Z")).toBe("instant");
    expect(k("2027-03-14T09:30:00+05:30")).toBe("instant");
    expect(k("P1DT2H")).toBe("duration");
    expect(k("2027-03")).toBe("month");
    expect(k("1990")).toBe("year");
    expect(k("~1990")).toBe("approx");
    expect(k("2027-02-30")).toBe("");
    expect(k("2027-13")).toBe("");
    expect(k("tomorrow")).toBe("");
  });
  it("adds durations and keeps the kind", () => {
    expect(run("dateAdd", { value: "2027-01-31", by: "P1M" })).toBe("2027-02-28");
    expect(run("dateAdd", { value: "2027-03-14", by: { days: 2 } })).toBe("2027-03-16");
    expect(run("dateAdd", { value: "2027-03-14T23:30", by: "PT90M" })).toBe("2027-03-15T01:00");
    expect(run("dateAdd", { value: "2027-03", by: "P10M" })).toBe("2028-01");
    expect(run("dateAdd", { value: "~1990", by: "P5Y" })).toBe("~1995");
    expect(run("dateSub", { value: "2027-03-14", by: "P1W" })).toBe("2027-03-07");
    expect(run("dateAdd", { value: "PT1H", by: "PT30M" })).toBe("PT1H30M");
    expect(() => run("dateAdd", { value: "2027-03", by: "P1D" })).toThrow(/only years and months/);
    expect(() => run("dateAdd", { value: "2027-03-14", by: "soon" })).toThrow(/not a duration/);
  });
  it("a calendar day across daylight saving is not 24 hours", () => {
    // US spring forward 2027-03-14: a day after 12:00 UTC-5 noon is noon again, 23 hours later
    expect(run("dateAdd", { value: "2027-03-13T17:00:00Z", by: "P1D", zone: "America/New_York" })).toBe("2027-03-14T16:00:00Z");
    expect(run("dateAdd", { value: "2027-03-13T17:00:00Z", by: "PT24H", zone: "America/New_York" })).toBe("2027-03-14T17:00:00Z");
  });
  it("diffs dates, instants and months", () => {
    expect(run("dateDiff", { from: "2027-03-01", to: "2027-03-15" })).toBe("P14D");
    expect(run("dateDiff", { from: "2027-03-01", to: "2027-03-15", unit: "days" })).toBe(14);
    expect(run("dateDiff", { from: "2027-01-31", to: "2027-03-31", unit: "month" })).toBe(2);
    expect(run("dateDiff", { from: "2027-03-14T09:00:00Z", to: "2027-03-14T11:30:00Z" })).toBe("PT2H30M");
    expect(run("dateDiff", { from: "2027-03-14T09:00:00Z", to: "2027-03-14T11:30:00Z", unit: "minute" })).toBe(150);
    expect(run("dateDiff", { from: "2027-01", to: "2027-04" })).toBe("P3M");
    expect(() => run("dateDiff", { from: "2027-01-01", to: "2027-01-01T10:00" })).toThrow(/same kind/);
  });
  it("makes the daylight-saving gap and overlap explicit", () => {
    const z = "America/New_York";
    expect(() => run("dateAt", { value: "2027-03-14T02:30", zone: z })).toThrow(/earlier.*later/);
    expect(run("dateAt", { value: "2027-03-14T02:30", zone: z, resolve: "earlier" })).toBe("2027-03-14T06:30:00Z"); // 01:30 EST
    expect(run("dateAt", { value: "2027-03-14T02:30", zone: z, resolve: "later" })).toBe("2027-03-14T07:30:00Z"); // 03:30 EDT
    expect(() => run("dateAt", { value: "2027-11-07T01:30", zone: z })).toThrow(/earlier.*later/); // happens twice
    expect(run("dateAt", { value: "2027-11-07T01:30", zone: z, resolve: "earlier" })).toBe("2027-11-07T05:30:00Z");
    expect(run("dateAt", { value: "2027-11-07T01:30", zone: z, resolve: "later" })).toBe("2027-11-07T06:30:00Z");
    expect(run("dateAt", { value: "2027-07-01T12:00", zone: "Asia/Kolkata" })).toBe("2027-07-01T06:30:00Z"); // no ambiguity: no resolve needed
    expect(() => run("dateAt", { value: "2027-07-01T12:00", zone: "Mars/Base" })).toThrow(/valid zone/);
  });
  it("shows an instant on the wall clock of a zone", () => expect(run("dateIn", { value: "2027-03-14T06:30:00Z", zone: "Asia/Kolkata" })).toBe("2027-03-14T12:00"));
});

describe("phone", () => {
  it("parses +91 numbers", () => {
    const p = run("phoneParse", { value: "+91 98765 43210" }) as Record<string, unknown>;
    expect(p).toMatchObject({ valid: true, e164: "+919876543210", country: "IN", ext: "", international: "+91 98765 43210" });
    expect(run("phoneFormat", { value: "09876543210", country: "IN" })).toBe("+91 98765 43210");
    expect(run("phoneFormat", { value: "9876543210", country: "in", format: "e164" })).toBe("+919876543210");
  });
  it("keeps the leading zero of a national format", () => {
    expect(run("phoneFormat", { value: "+44 20 7946 0958", format: "national" })).toBe("020 7946 0958");
    expect(run("phoneFormat", { value: "09876543210", country: "IN", format: "national" })).toBe("098765 43210");
  });
  it("keeps extensions", () => {
    const p = run("phoneParse", { value: "+1 213 373 4253 ext. 123" }) as Record<string, unknown>;
    expect(p.ext).toBe("123");
    expect(run("phoneFormat", { value: "+1 213 373 4253 ext. 123" })).toBe("+1 213 373 4253 ext. 123");
  });
  it("validates, and gives back what is not a phone", () => {
    expect(run("phoneValid", { value: "+91 12345" })).toBe(false);
    expect(run("phoneValid", { value: "+919876543210" })).toBe(true);
    expect(run("phoneValid", { value: "hello" })).toBe(false);
    expect(run("phoneParse", { value: "hello" })).toBeNull();
    expect(run("phoneFormat", { value: "hello" })).toBe("hello");
    expect(() => run("phoneFormat", { value: "9876543210", country: "ZZZ" })).toThrow(/country code/);
    expect(() => run("phoneFormat", { value: "+919876543210", format: "x" })).toThrow(/format is/);
  });
});

describe("units", () => {
  it("converts", () => {
    expect(run("unitConvert", { value: 1, from: "km", to: "m" })).toBe(1000);
    expect(run("unitConvert", { value: 100, from: "C", to: "F" })).toBe(212);
    expect(run("unitConvert", { value: "2.5", from: "kg", to: "g" })).toBe(2500);
  });
  it("formats", () => {
    expect(run("unitFormat", { value: 5200, from: "m", to: "km" })).toBe("5.2 km");
    expect(run("unitFormat", { value: 1234.567, from: "g", digits: 1 })).toBe("1,234.6 g");
  });
  it("refuses incompatible units with a clear error", () => {
    expect(() => run("unitConvert", { value: 1, from: "kg", to: "m" })).toThrow(/can't convert kg \(mass\) to m \(length\)/);
    expect(() => run("unitConvert", { value: 1, from: "kg", to: "parsecs" })).toThrow(/unknown unit "parsecs"/);
    expect(() => run("unitConvert", { value: "abc", from: "kg", to: "g" })).toThrow(/not a number/);
  });
});

describe("text", () => {
  it("counts and cuts Telugu by grapheme", () => {
    expect(run("textLen", { value: "తెలుగు" })).toBe(3);
    expect("తెలుగు".length).toBe(6);
    expect(run("textCut", { value: "తెలుగు భాష", max: 2 })).toBe("తెలు…");
    expect(run("textCut", { value: "క్షమించండి", max: 1, ellipsis: "" })).toBe("క్ష"); // a conjunct is one
    expect(run("textCut", { value: "short", max: 10 })).toBe("short");
    expect(run("textCut", { value: "👨‍👩‍👧‍👦 family", max: 1 })).toBe("👨‍👩‍👧‍👦…");
  });
  it("falls back close to Intl.Segmenter when it is missing", () => {
    expect(graphemes("తెలుగు", null)).toEqual(["తె", "లు", "గు"]);
    expect(graphemes("క్ష", null)).toEqual(["క్ష"]);
    expect(graphemes("éa", null)).toEqual(["é", "a"]);
  });
  it("sorts in the language's order, numbers by value", () => {
    expect(run("textSort", { list: ["item 10", "item 2", "Item 1"] })).toEqual(["Item 1", "item 2", "item 10"]);
    expect(run("textSort", { list: [{ n: "z" }, { n: "ä" }, { n: "a" }], by: "n", locale: "de" })).toEqual([{ n: "a" }, { n: "ä" }, { n: "z" }]);
    expect(run("textSort", { list: [{ n: "z" }, { n: "ä" }, { n: "a" }], by: "n", locale: "sv" })).toEqual([{ n: "a" }, { n: "z" }, { n: "ä" }]);
    expect(run("textSort", { list: ["b", "a"], desc: true })).toEqual(["b", "a"]);
  });
});

describe("loading", () => {
  it("scans an app file for the libraries it calls", async () => {
    expect(await loadTypes({ x: { "@call": "textLen" } })).toBe(false); // nothing to load, or already loaded
  });
});

describe("utopia-check", () => {
  const call = (name: string, args: object) => ({ x: { "@call": name, args } });
  it("accepts good calls and names what is wrong in bad ones", () => {
    expect(typeCallProblems(call("moneyAdd", { a: "1", b: { "@path": "/x" } }))).toEqual([]);
    expect(typeCallProblems(call("moneyAddd", { a: "1", b: "2" }))).toEqual(["moneyAddd: no such function; did you mean moneyAdd?"]);
    expect(typeCallProblems(call("phoneFormat", { country: "IN", colour: 1 }))).toEqual(["phoneFormat: needs value", 'phoneFormat: no argument "colour" (it takes value, country, format)']);
    expect(typeCallProblems(call("dateAt", { value: "x", zone: "UTC", resolve: "sooner" }))[0]).toMatch(/resolve is earlier, later, reject/);
    expect(typeCallProblems(call("moneyRound", { value: { "@path": "/p" }, mode: "up" }))).toEqual([]);
  });
  it("leaves the app's own functions and other calls alone", () => {
    expect(typeCallProblems(call("dateLabel", { x: 1 }), ["dateLabel"])).toEqual([]);
    expect(typeCallProblems(call("sum", { list: [] }))).toEqual([]);
  });
});

describe("validators (U078)", () => {
  const call = (name: string, args: Record<string, unknown>) => run(name, args) as { valid: boolean; code?: string };
  it("ids with check digits", () => {
    const ok = (kind: string, value: string) => call("idCheck", { value, kind }).valid;
    expect([ok("luhn", "4111 1111 1111 1111"), ok("ean13", "4006381333931"), ok("isbn13", "978-0-306-40615-7"), ok("isbn10", "0-306-40615-2"), ok("iban", "GB82 WEST 1234 5698 7654 32"), ok("uuid", "123e4567-e89b-12d3-a456-426614174000")]).toEqual([true, true, true, true, true, true]);
    expect([ok("luhn", "4111111111111112"), ok("ean13", "4006381333932"), ok("isbn13", "9780306406158"), ok("isbn10", "0306406153"), ok("iban", "GB82WEST12345698765433")]).toEqual([false, false, false, false, false]);
    expect(call("idCheck", { value: "", kind: "luhn" }).valid).toBe(true); // empty is for required
    expect(() => call("idCheck", { value: "1", kind: "nope" })).toThrow(/kind is/);
  });
  it("urls, date ranges and amounts", () => {
    expect(call("urlCheck", { value: "https://example.com/a" }).valid).toBe(true);
    for (const v of ["example", "ftp://x.org", "javascript:alert(1)", "http://localhost"]) expect(call("urlCheck", { value: v }).code, v).toBe("INVALID_URL");
    expect(call("dateRangeCheck", { from: "2026-05-04", to: "2026-05-01" }).code).toBe("END_BEFORE_START");
    expect(call("dateRangeCheck", { from: "2026-05-01", to: "2026-05-02", min: 3 }).code).toBe("TOO_SHORT");
    expect(call("dateRangeCheck", { from: "2026-05-01", to: "" }).valid).toBe(true);
    expect([call("moneyCheck", { value: "12.50" }).valid, call("moneyCheck", { value: "1,200.00", max: 1000 }).code, call("moneyCheck", { value: "abc" }).code]).toEqual([true, "OUT_OF_RANGE", "NOT_AN_AMOUNT"]);
    expect(call("phoneCheck", { value: "not a phone" }).code).toBe("INVALID_PHONE");
    expect(call("phoneCheck", { value: "+1 415 555 2671" }).valid).toBe(true);
  });
});

describe("sort in a language's order (U020)", () => {
  const rows = ["zebra", "Åsa", "apple", "item 10", "item 2"].map((t) => ({ t }));
  const order = (args: Record<string, unknown>, locale = "en-US") => (U.sort.run({ list: rows, by: "t", ...args }, { locale } as never) as { t: string }[]).map((r) => r.t);
  it("keeps code order without a locale, uses the language's with one", () => {
    expect(order({})).toEqual(["apple", "item 10", "item 2", "zebra", "Åsa"]);
    expect(order({ locale: "sv" })).toEqual(["apple", "item 10", "item 2", "zebra", "Åsa"]); // Swedish puts Å after z
    expect(order({ locale: "en" })).toEqual(["apple", "Åsa", "item 10", "item 2", "zebra"]);
  });
  it("numeric reads numbers inside text by value; auto takes the person's language; desc reverses", () => {
    expect(order({ locale: "auto", numeric: true })).toEqual(["apple", "Åsa", "item 2", "item 10", "zebra"]);
    expect(order({ locale: "sv", desc: true })[0]).toBe("Åsa");
  });
});

it("sort: a row without the field sorts like a blank one, so the others stay in order (RUN-4)", () => {
  for (const none of [{}, { d: "" }]) {
    const rows = [{ d: "2026-03-01" }, none, { d: "2026-01-01" }], got = (desc: boolean) => (U.sort.run({ list: rows, by: "d", desc }, {} as never) as { d?: string }[]).map((r) => r.d || "none");
    expect(got(false)).toEqual(["none", "2026-01-01", "2026-03-01"]);
    expect(got(true)).toEqual(["2026-03-01", "2026-01-01", "none"]);
  }
});
