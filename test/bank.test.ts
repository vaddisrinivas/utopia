// @no-shell
// Bank statements (bank.ts): CSV with maps and presets, OFX/QFX, QIF, amounts and dates, duplicates, payee rules, month reports.
// All data is made up.
import { describe, expect, it } from "vitest";
import { ageOfMoney, categorize, dateOrder, guessMap, markDupes, monthly, parseAmount, parseBankCsv, parseDate, parseOfx, parseQif, parseStatement, payee, rollover, statementColumns, statementKind, targets, upsert, worthTrend } from "@utopia/blocks/bank";
import { utopiaFunctions } from "@utopia/runtime/functions";
import { localDay } from "@utopia/util/date";

const call = (n: string, a: Record<string, unknown>): any => utopiaFunctions[n].run(a as never, undefined as never);

describe("amounts and dates", () => {
  it("reads the ways banks write money", () => {
    expect(parseAmount("$1,234.56")).toBe(1234.56);
    expect(parseAmount("-12.5")).toBe(-12.5);
    expect(parseAmount("(12.00)")).toBe(-12);
    expect(parseAmount("12.00-")).toBe(-12);
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("-1.234,56 €")).toBe(-1234.56);
    expect(parseAmount("45.10 DR")).toBe(-45.1);
    expect(parseAmount("45.10 CR")).toBe(45.1);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("n/a")).toBeNull();
  });
  it("reads dates in every order and spelled-out months", () => {
    expect(parseDate("2026-12-04")).toBe("2026-12-04");
    expect(parseDate("2026-12-04 10:31:00")).toBe("2026-12-04");
    expect(parseDate("20261204120000[-5:EST]")).toBe("2026-12-04");
    expect(parseDate("12/04/2026", "mdy")).toBe("2026-12-04");
    expect(parseDate("04/12/2026", "dmy")).toBe("2026-12-04");
    expect(parseDate("04.12.26", "dmy")).toBe("2026-12-04");
    expect(parseDate("12/4'26")).toBe("2026-12-04");
    expect(parseDate("4 Dec 2026")).toBe("2026-12-04");
    expect(parseDate("Dec 4, 2026")).toBe("2026-12-04");
    expect(parseDate("13/13/2026", "mdy")).toBeNull();
    expect(parseDate("soon")).toBeNull();
  });
  it("tells day-first files from month-first ones", () => {
    expect(dateOrder(["03/04/2026", "25/04/2026"])).toBe("dmy");
    expect(dateOrder(["03/04/2026", "04/25/2026"])).toBe("mdy");
    expect(dateOrder(["2026/04/03"])).toBe("ymd");
    expect(dateOrder(["03/04/2026"])).toBe("mdy");
  });
});

describe("CSV statements", () => {
  const chase = "Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n12/03/2026,12/04/2026,SQ *BLUE CUP #0042,Food & Drink,Sale,-4.50,\n12/02/2026,12/02/2026,PAYROLL EXAMPLE CO,,Payment,2000.00,\n";
  it("guesses a known layout from its header", () => {
    expect(guessMap(statementColumns(chase))).toMatchObject({ date: "Transaction Date", name: "Description", amount: "Amount" });
    const rows = parseBankCsv(chase);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: "2026-12-03", name: "SQ *BLUE CUP #0042", amount: -4.5 });
    expect(rows[1].amount).toBe(2000);
  });
  it("guesses columns by meaning, with debit and credit columns", () => {
    const csv = "Booking Date,Payee,Money Out,Money In,Reference\n25/11/2026,Corner Shop,12.40,,card\n26/11/2026,Friend Example,,30.00,dinner\n";
    const rows = parseBankCsv(csv);
    expect(rows.map((r) => [r.date, r.name, r.amount, r.memo])).toEqual([["2026-11-25", "Corner Shop", -12.4, "card"], ["2026-11-26", "Friend Example", 30, "dinner"]]);
  });
  it("uses a preset that flips signs, and a hand map that overrides it", () => {
    const amex = "Date,Description,Amount\n12/01/2026,EXAMPLE AIRLINES,350.00\n12/02/2026,PAYMENT THANK YOU,-350.00\n";
    expect(parseBankCsv(amex, { preset: "amex" }).map((r) => r.amount)).toEqual([-350, 350]);
    expect(parseBankCsv(amex, { preset: "amex", flip: false }).map((r) => r.amount)).toEqual([350, -350]);
    expect(parseBankCsv(amex, { amount: ["Amount"] as never, flip: true }).map((r) => r.amount)).toEqual([-350, 350]); // a picker's value is a list
  });
  it("reads a file with no header by column number", () => {
    const wf = '"12/05/2026","-23.10","*","","EXAMPLE GROCER 123"\n"12/06/2026","500.00","*","","DEPOSIT"\n';
    expect(statementColumns(wf, false)).toEqual(["#1", "#2", "#3", "#4", "#5"]);
    expect(statementColumns('"12/05/2026","-23.10","COFFEE SHOP"\n')).toEqual(["#1", "#2", "#3"]); // no header, even unasked
    expect(parseBankCsv('"12/05/2026","-23.10","COFFEE SHOP"\n').map((r) => [r.date, r.amount, r.name])).toEqual([["2026-12-05", -23.1, "COFFEE SHOP"]]);
    expect(parseBankCsv(wf, { preset: "wellsfargo" }).map((r) => [r.date, r.amount, r.name])).toEqual([["2026-12-05", -23.1, "EXAMPLE GROCER 123"], ["2026-12-06", 500, "DEPOSIT"]]);
  });
  it("reads semicolon-separated exports with decimal commas", () => {
    expect(parseBankCsv("Datum;Omschrijving;Bedrag\n04-12-2026;Example Bakker;-3,20\n05-12-2026;Salaris;1.500,00\n", { date: "Datum", name: "Omschrijving", amount: "Bedrag", dates: "dmy" }).map((r) => [r.date, r.name, r.amount])).toEqual([["2026-12-04", "Example Bakker", -3.2], ["2026-12-05", "Salaris", 1500]]);
  });
  it("skips lines with no date or amount and says when the map can't work", () => {
    expect(parseBankCsv("Date,Description,Amount\n12/01/2026,A,1\nOpening balance,,\n")).toHaveLength(1);
    expect(() => parseBankCsv("Foo,Bar\n1,2\n", { date: "Foo" })).toThrow(/date and amount/);
  });
  it("gives identical lines different stable refs, the same on a re-read", () => {
    const csv = "Date,Description,Amount\n12/01/2026,Coffee,-3\n12/01/2026,Coffee,-3\n";
    const a = parseBankCsv(csv), b = parseBankCsv(csv);
    expect(a[0].ref).not.toBe(a[1].ref);
    expect(a.map((r) => r.ref)).toEqual(b.map((r) => r.ref));
  });
});

describe("OFX / QFX", () => {
  const sgml = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>0000000000</BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261203120000[-5:EST]<TRNAMT>-42.17<FITID>T1001<NAME>EXAMPLE MARKET &amp; DELI<MEMO>POS PURCHASE
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261201<TRNAMT>1500.00<FITID>T1002<NAME>PAYROLL
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  it("reads SGML with open tags and never the account number", () => {
    expect(statementKind(sgml)).toBe("ofx");
    const rows = parseOfx(sgml);
    expect(rows).toEqual([
      { date: "2026-12-03", name: "EXAMPLE MARKET & DELI", amount: -42.17, memo: "POS PURCHASE", ref: "oT1001" },
      { date: "2026-12-01", name: "PAYROLL", amount: 1500, ref: "oT1002" },
    ]);
    expect(JSON.stringify(rows)).not.toContain("0000000000");
  });
  it("reads OFX 2 XML (and QFX, which is the same)", () => {
    const xml = `<?xml version="1.0"?><?OFX OFXHEADER="200"?><OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261130</DTPOSTED><TRNAMT>-9.99</TRNAMT><FITID>X9</FITID><NAME>STREAMING EXAMPLE</NAME></STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;
    expect(parseStatement(xml)).toEqual([{ date: "2026-11-30", name: "STREAMING EXAMPLE", amount: -9.99, ref: "oX9" }]);
  });
});

describe("QIF", () => {
  const qif = `!Type:Bank
D12/03'26
T-64.20
PEXAMPLE GROCER
MWeekly shop
LGroceries
^
D12/04/2026
T-100.00
PEXAMPLE STORE
SHousehold
$-60.00
SClothing:Kids
$-40.00
EShoes
^
D12/05/2026
U250.00
PRefund Example
^
`;
  it("reads payee, memo, category and splits", () => {
    expect(statementKind(qif)).toBe("qif");
    const rows = parseQif(qif);
    expect(rows.map((r) => [r.date, r.name, r.amount, r.cat ?? ""])).toEqual([["2026-12-03", "EXAMPLE GROCER", -64.2, "Groceries"], ["2026-12-04", "EXAMPLE STORE", -100, ""], ["2026-12-05", "Refund Example", 250, ""]]);
    expect(rows[0].memo).toBe("Weekly shop");
    expect(rows[1].splits).toEqual([{ cat: "Household", amount: -60 }, { cat: "Clothing", amount: -40, memo: "Shoes" }]);
  });
  it("sorts any statement newest first", () => {
    expect(parseStatement(qif).map((r) => r.date)).toEqual(["2026-12-05", "2026-12-04", "2026-12-03"]);
    expect(parseStatement("   ")).toEqual([]);
  });
});

describe("duplicates", () => {
  const rows = [
    { date: "2026-12-03", name: "BLUE CUP", amount: -4.5, ref: "c1" },
    { date: "2026-12-03", name: "BLUE CUP", amount: -4.5, ref: "c2" },
    { date: "2026-12-10", name: "RENT", amount: -900, ref: "c3" },
    { date: "2026-12-01", name: "PAYROLL", amount: 1500, ref: "oT1002" },
  ];
  const existing = [
    { id: "e1", name: "Coffee", amount: 4.5, date: "2026-12-02" }, // typed by hand a day early, spending kept positive
    { id: "e2", name: "Rent", amount: 900, date: "2026-11-30" }, // ten days off: not the same
    { id: "i1", name: "Pay", amount: 1500, date: "2026-11-20", ref: "oT1002" }, // the same bank id, any date
  ];
  it("matches by ref, else amount within a few days, each existing item once", () => {
    const out = markDupes(rows, existing);
    expect(out.map((r) => [r.dup, r.dupOf])).toEqual([[true, "e1"], [false, ""], [false, ""], [true, "i1"]]);
    expect(markDupes(rows, existing, { within: 15 })[2].dup).toBe(true);
  });
  it("a second import of the same file is all duplicates", () => {
    const csv = "Date,Description,Amount\n12/01/2026,Coffee,-3\n12/01/2026,Coffee,-3\n12/02/2026,Lunch,-11\n";
    const first = parseBankCsv(csv).map((r, i) => ({ ...r, id: `x${i}` }));
    expect(markDupes(parseBankCsv(csv), first).every((r) => r.dup)).toBe(true);
    expect(call("dedupe", { list: parseBankCsv(csv), against: first.slice(0, 1) }).filter((r: { dup: boolean }) => !r.dup)).toHaveLength(2);
  });
});

describe("payee rules", () => {
  it("normalises card-terminal noise away", () => {
    expect(payee("SQ *BLUE CUP #0042 OAKLAND")).toBe("blue cup oakland");
    expect(payee("POS EXAMPLE MARKET 1234")).toBe("example market");
    expect(payee("Coffee")).toBe("coffee");
  });
  const history = [
    { name: "Blue Cup Oakland", cat: "Food", date: "2026-11-01" },
    { name: "BLUE CUP OAKLAND", cat: "Fun", date: "2026-11-20" }, // edited later: the newer category wins
    { name: "Gym Example", cat: ["Health"], date: "2026-11-02" }, // a picker's list
  ];
  it("learns the last category used for a payee, and a rule beats it", () => {
    const rows = [{ name: "SQ *BLUE CUP #9 OAKLAND", amount: -4 }, { name: "GYM EXAMPLE 0099", amount: -40 }, { name: "NEW PLACE", amount: -5, cat: "Dining" }];
    expect(categorize(rows, history).map((r) => r.cat)).toEqual(["Fun", "Health", "Dining"]);
    expect(categorize(rows, history, [], { cats: ["Food"] })[2].cat).toBe(""); // a bank's own category only if the app has it
    const ruled = categorize(rows, history, [{ match: "blue cup", cat: "Food", rename: "Blue Cup" }]);
    expect(ruled[0]).toMatchObject({ cat: "Food", name: "Blue Cup", rule: true });
  });
  it("the longest matching rule wins", () => {
    const rules = [{ match: "amazon", cat: "Shopping" }, { match: "amazon prime", cat: "Fun" }];
    expect(categorize([{ name: "AMAZON PRIME*AB12", amount: -15 }], [], rules)[0].cat).toBe("Fun");
  });
  it("tells transfers, income and spending apart", () => {
    expect(categorize([{ name: "ONLINE TRANSFER TO SAVINGS", amount: -200 }, { name: "PAYROLL", amount: 900 }, { name: "SHOP", amount: -1 }]).map((r) => r.kind)).toEqual(["transfer", "income", "expense"]);
  });
  it("an edit becomes a rule: upsert replaces the rule for the same payee, else adds one", () => {
    let rules: Record<string, unknown>[] = [{ id: "r1", match: "blue cup", cat: "Food" }];
    let n = 0;
    rules = upsert(rules, "match", { match: "BLUE CUP #12", cat: "Fun" }, () => `n${++n}`);
    expect(rules).toEqual([{ id: "r1", match: "BLUE CUP #12", cat: "Fun" }]);
    rules = upsert(rules, "match", { match: "Gym", cat: "Health" }, () => `n${++n}`);
    expect(rules).toHaveLength(2);
    expect(rules[1]).toEqual({ id: "n1", match: "Gym", cat: "Health" });
  });
});

describe("reports", () => {
  const spent = [{ amount: 10, date: "2026-12-02" }, { amount: 5, date: "2026-12-20" }, { amount: 20, date: "2026-11-05" }];
  const income = [{ amount: 100, date: "2026-12-01" }];
  it("sums per month for the last N months", () => {
    expect(monthly({ list: spent, months: 3, to: "2026-12" })).toEqual([{ label: "Oct", month: "2026-10", value: 0 }, { label: "Nov", month: "2026-11", value: 20 }, { label: "Dec", month: "2026-12", value: 15 }]);
    expect(monthly({ series: { in: income, out: spent }, months: 2, to: "2026-12-10" })).toEqual([{ label: "Nov", month: "2026-11", in: 0, out: 20 }, { label: "Dec", month: "2026-12", in: 100, out: 15 }]);
  });
  it("net: the first series less the second", () => {
    expect(monthly({ series: { in: income, out: spent }, months: 1, to: "2026-12", net: true })).toEqual([{ label: "Dec", month: "2026-12", in: 100, out: 15, value: 85 }]);
  });
  it("goals by a date: what to put aside each month", () => {
    const goals = [{ name: "Trip", goal: 1200, by: "2027-05-15" }, { name: "Fund", goal: 500 }, { name: "Late", goal: 100, by: "2026-01-01" }];
    const from = [{ envelope: "Trip", amount: 200 }, { envelope: "Trip", amount: 100 }, { envelope: "Late", amount: 40 }];
    expect(targets({ list: goals, from, today: "2026-12-10" }).map((g) => [g.saved, g.left, g.pct, g.monthly])).toEqual([[300, 900, 25, 150], [0, 500, 0, 0], [40, 60, 40, 60]]);
    expect(targets({ list: [{ target: 300, saved: 100, by: "2026-12-31" }], goal: "target", saved: "saved", today: "2026-12-01" })[0]).toMatchObject({ left: 200, monthly: 200 });
  });
  it("rolls what's left into the next month, never below zero, from the first month with spending", () => {
    const spentL = [{ cat: "Food", amount: 80, date: "2026-10-05" }, { cat: "Food", amount: 130, date: "2026-11-05" }, { cat: "Food", amount: 30, date: "2026-12-02" }];
    // Oct: 100-80 = 20 left; Nov: 20+100-130 = -10 → 0; Dec: carry 0, 100 - 30 = 70 available
    expect(rollover({ list: [{ cat: "Food", limit: 100 }, { cat: "Fun", limit: 50 }], spent: spentL, today: "2026-12-10" })).toEqual([
      { cat: "Food", limit: 100, carry: 0, spent: 30, available: 70 }, { cat: "Fun", limit: 50, carry: 100, spent: 0, available: 150 }]);
    expect(rollover({ list: [{ name: "Food", budget: 100 }], spent: spentL.slice(0, 1).map((t) => ({ ...t, envelope: "Food" })), key: "name", match: "envelope", limit: "budget", today: "2026-12-10" })[0]).toMatchObject({ carry: 120, available: 220 });
  });
  it("age of money: first in, first out, over the last spends", () => {
    const inc = [{ amount: 100, date: "2026-11-01" }, { amount: 100, date: "2026-11-21" }];
    expect(ageOfMoney({ income: inc, spent: [{ amount: 50, date: "2026-11-11" }, { amount: 100, date: "2026-11-21" }] })).toBe(10); // 10 days; then half 20 days old, half 0 → 10
    expect(ageOfMoney({ income: [], spent: [{ amount: 5, date: "2026-11-11" }] })).toBe(0);
  });
  it("walks net worth back by each month's net", () => {
    const w = worthTrend({ worth: 1000, income: [{ amount: 100, date: localDay() }], spent: [], months: 2 });
    expect(w.map((r) => r.value)).toEqual([900, 1000]);
  });
});

describe("as app functions", () => {
  it("statement never throws into a screen, and columns and presets come as picker options", () => {
    expect(call("statement", { text: "Foo,Bar\n1,2\n", map: { date: "Foo" } })).toEqual([]);
    expect(call("statement", { text: "Date,Description,Amount\n12/01/2026,A,-1\n", preset: ["auto"] })).toHaveLength(1);
    expect(call("statementColumns", { text: "Date,Description,Amount\n" })).toEqual([{ label: "Date", value: "Date" }, { label: "Description", value: "Description" }, { label: "Amount", value: "Amount" }]);
    expect(call("bankPresets", {})[0]).toEqual({ label: "Guess from the columns", value: "auto" });
    expect(call("payee", { value: "SQ *X #1" })).toBe("x");
  });
});
