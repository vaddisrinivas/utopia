// The next invoice number is kept beside the invoices. When two devices made some while apart, one device's "next" wins, and it can name a number the other gave out.
import { describe, expect, it } from "vitest";
import { open, shipped } from "./support/families";

const rows = (list: string, key: string, ...nums: string[]) => ({ [list]: nums.map((n, i) => ({ id: `r${i}`, [key]: n })) });
describe.each(["billable-hours", "invoice-simple-bills"])("%s", (id) => {
  const app = (next: number, ...nums: string[]) => open(shipped(id), { ...rows("invoices", "num", ...nums), settings: { from: "", currency: "USD", next } });
  it("passes over numbers another device gave out, and goes on from there", async () => {
    const a = app(1044, "1046", "1045", "1044", "1043");
    await a.act("newInvoice"); await a.act("newInvoice");
    expect([a.rows("invoices").slice(0, 2).map((r) => r.num), a.at("settings/next"), a.rt.failures]).toEqual([["1048", "1047"], 1049, []]);
  });
  it("150 numbers with letters in them hide none, and 150 in a row are passed over", async () => {
    const letters = Array.from({ length: 150 }, (_, i) => `Z-${i}`);
    const a = app(1044, ...letters, "1044"); await a.act("newInvoice"); expect(a.rows("invoices")[0].num).toBe("1045");
    const b = app(1, ...Array.from({ length: 150 }, (_, i) => String(150 - i))); await b.act("newInvoice"); expect([b.rows("invoices")[0].num, b.rt.failures]).toEqual(["151", []]);
  });
  it("with 2,000 invoices one is made, with a number not in use: 499 used among 2,499, 2,000 in a row, and a free number among 10,000", async () => {
    const run = (n: number, from = 1) => Array.from({ length: n }, (_, i) => String(from + n - 1 - i)), made = async (a: ReturnType<typeof app>) => { const n = a.rows("invoices").length; await a.act("newInvoice"); return [a.rows("invoices").length - n, a.rows("invoices")[0].num, a.rt.failures]; };
    expect(await made(app(5000, ...run(499, 5000), ...run(2000, 1)))).toEqual([1, "5499", []]);
    expect(await made(app(1, ...run(2000)))).toEqual([1, "2001", []]);
    expect(await made(app(20_261_227_001, "20261227009", "20261227001", "7-A", "A-20", "99"))).toEqual([1, "20261227010", []]);
    expect(await made(app(20_000, ...run(10_000)))).toEqual([1, "20000", []]);
  });
  it("a number set by hand stays the next one while it is free", async () => {
    const a = app(20, "1046", "19", "A-20");
    await a.act("newInvoice"); expect(a.rows("invoices")[0].num).toBe("20");
  });
});
it("studio-os: an invoice and a quote each pass over their own", async () => {
  const a = open(shipped("studio-os"), { ...rows("docs", "num", "INV-1005", "QUO-2003", "INV-1004"), clients: [], lines: [], settings: { biz: "", cur: "USD", tax: 0, nextInv: 1004, nextQuote: 2003, user: "" } });
  await a.act("make_doc", { kind: "Invoice" }); await a.act("make_doc", { kind: "Quote" });
  expect([a.rows("docs").slice(0, 2).map((r) => r.num), a.rt.failures]).toEqual([["QUO-2004", "INV-1006"], []]);
});
it("studio-os: with 2,000 documents both are made, and with 10,000 while the numbers are free", async () => {
  const world = (docs: string[], nextInv: number, nextQuote: number) => open(shipped("studio-os"), { ...rows("docs", "num", ...docs), clients: [], lines: [], settings: { biz: "", cur: "USD", tax: 0, nextInv, nextQuote, user: "" } });
  const run = (pre: string, n: number) => Array.from({ length: n }, (_, i) => `${pre}${998 + i}`); // 998, 999, 1000: one digit more
  const both = async (a: ReturnType<typeof open>) => { await a.act("make_doc", { kind: "Invoice" }); await a.act("make_doc", { kind: "Quote" }); return [...a.rows("docs").slice(0, 2).map((r) => r.num), a.rt.failures]; };
  expect(await both(world([...run("INV-", 1000), ...run("QUO-", 1000), "INV-X9", "ZINV-9999", "OLD-7"], 998, 1200))).toEqual(["QUO-1998", "INV-1998", []]);
  expect(await both(world([...run("INV-", 5000), ...run("QUO-", 5000)], 7000, 8000))).toEqual(["QUO-8000", "INV-7000", []]);
});
it("field-notebook: a new asset's label is not another asset's", async () => {
  const a = open(shipped("field-notebook"), { ...rows("assets", "code", "FN-A6", "FN-A7"), settings: { nextAsset: 6, inspector: "Sam", org: "" } });
  await a.act("new_asset"); await a.set("/draft/asset/name", "Pump"); await a.set("/draft/asset/every", 30); await a.act("save_asset");
  expect([a.rows("assets").find((r) => r.name === "Pump")?.code, a.rt.failures]).toEqual(["FN-A8", []]);
});
it("household-os: a new item's label is not another item's", async () => {
  const a = open(shipped("household-os"), { ...rows("items", "code", "HH-110", "HH-109") });
  await a.act("new_item"); await a.set("/draft/item/name", "Ladder"); await a.set("/draft/item/room", ["Garage"]); await a.act("save_item");
  expect([a.rows("items").find((r) => r.name === "Ladder")?.code, a.rt.failures]).toEqual(["HH-111", []]);
});
