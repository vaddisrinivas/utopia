// @vitest-environment jsdom
// IN1 (ADR 0077, RELEASE §19-20): small-business and housing-society apps in short YAML, sharing, CSV export and the 2 GB phone budget.
// Acceptance: every app is short (<= 80 lines), expands, passes utopia-check and survives every button; GST math is right; the UPI and WhatsApp links are built, never sent;
// any app shares as a WhatsApp link and QR; a list exports as CSV; each app stays small enough to open fast on a budget phone.
import { render } from "@testing-library/react";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { blueprintOf, expand } from "@utopia/blocks/shortForm";
import { upiLink, waLink, csvOf } from "@utopia/blocks/india";
import { parseCsv } from "@utopia/blocks/csvText";
import { parseText } from "@utopia/blocks/yaml";
import { qrCollector } from "@utopia/blocks/qr";
import { fromLink, linkFor } from "@utopia/device/device";
import { check, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
import { fakeDevice } from "./fakeDevice";
import { walk } from "./walkApp";
beforeAll(async () => void (await loadTypes())); // the app page does this when it opens

type J = Record<string, any>;
const APPS = ["kirana-khata", "shop-orders", "shop-stock", "staff-salary", "gst-invoice", "society-maintenance", "society-desk"], file = (id: string) => `templates/short/${id}.utopia.yaml`;
const read = (id: string) => parseText(readFileSync(file(id), "utf8")) as J;
const ev = (name: string, context: J = {}) => ({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } }) as never;
/** An app running with a phone stand-in: what it asked the phone to do is in `calls`. */
const run = (id: string) => {
  const pkg = parsePackage(expand(read(id))), dev = fakeDevice(pkg.utopia.permissions, pkg.utopia.hosts, {}, pkg.utopia.connectors), toasts: string[] = [];
  const rt = new AppRuntime(pkg, undefined, { toast: (m) => toasts.push(m), native: dev.native });
  return { rt, calls: dev.calls, toasts, data: () => rt.data as J };
};
const byName = (m: ReturnType<typeof run>, name: string) => m.data().customers.find((c: J) => c.name === name);
const lastCall = (m: ReturnType<typeof run>, kind: string) => [...m.calls].reverse().find((c) => c[0] === kind)?.[1] as J;
/** Fill the draft of a list, then press Save (a new row at the top). */
const saveRow = async (m: ReturnType<typeof run>, list: string, row: J) => { m.rt.write(`/draft/${list}`, row); await m.rt.onAction(ev(`save_${list}`)); return m.data()[list][0] as J; };

describe("every India app: short, valid, every button works", () => {
  for (const id of APPS) it(`${id}`, async () => {
    const text = readFileSync(file(id), "utf8");
    expect(text.trimEnd().split("\n").length).toBeLessThanOrEqual(80);
    const app = expand(read(id));
    expect(check(app)).toEqual([]);
    expect(await walk(parsePackage(app))).toBeGreaterThan(10);
  }, 60_000);
  it("utopia-check on every file says ok", () => {
    const out = spawnSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", ...APPS.map(file)], { encoding: "utf8" });
    expect(out.stdout.match(/: ok/g)?.length, out.stdout + out.stderr).toBe(APPS.length);
    expect(out.status).toBe(0);
  }, 120_000);
  it("seed rows are demo data and equal what their formulas say", async () => {
    for (const id of APPS) for (const l of blueprintOf(read(id)).lists) {
      const calc = l.fields.filter((f) => f.calc);
      if (!calc.length) continue;
      for (const row of l.seed) {
        const m = run(id), got = await saveRow(m, l.key, row);
        for (const f of calc) expect(got[f.key], `${id}.${l.key}.${f.key} of ${JSON.stringify(row).slice(0, 60)}`).toEqual(row[f.key]);
      }
    }
  });
  it("words are rupees with lakh/crore", () => {
    const text = JSON.stringify(expand(read("society-maintenance")));
    expect(text).toContain('"currency":"INR"');
    expect(text).toContain('"locale":"en-IN"');
    expect(new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(12500000)).toBe("₹1,25,00,000");
  });
});

describe("GST math", () => {
  const inv = (o: J) => ({ number: "T-1", date: "2026-12-15", customer: "X", gstin: "36AABCS1234F1Z5", item: "Rice", hsn: "1006", qty: 1, rate: 0, gst_rate: 5, inter: false, paid: false, ...o });
  it("within the state: CGST and SGST are half each, no IGST", async () => {
    const r = await saveRow(run("gst-invoice"), "invoices", inv({ qty: 40, rate: 1450, gst_rate: 5 }));
    expect(r).toMatchObject({ taxable: 58000, cgst: 1450, sgst: 1450, igst: 0, total: 60900 });
  });
  it("across states: all IGST, no CGST or SGST", async () => {
    const r = await saveRow(run("gst-invoice"), "invoices", inv({ qty: 500, rate: 220, gst_rate: 12, inter: true }));
    expect(r).toMatchObject({ taxable: 110000, cgst: 0, sgst: 0, igst: 13200, total: 123200 });
  });
  it("rounds to paise; the parts add up to the total", async () => {
    const r = await saveRow(run("gst-invoice"), "invoices", inv({ qty: 3, rate: 333.33, gst_rate: 18 }));
    expect(r.taxable).toBe(999.99);
    expect(r.cgst).toBe(90);
    expect(r.cgst).toBe(r.sgst);
    expect(Math.round((r.taxable + r.cgst + r.sgst + r.igst) * 100) / 100).toBe(r.total);
  });
  it("0% items (exempt) add no tax", async () => {
    expect(await saveRow(run("gst-invoice"), "invoices", inv({ qty: 2, rate: 50, gst_rate: 0 }))).toMatchObject({ taxable: 100, cgst: 0, sgst: 0, igst: 0, total: 100 });
  });
  it("the invoice PDF has GSTIN, HSN, the three taxes and the total", async () => {
    const m = run("gst-invoice");
    await m.rt.onAction(ev("edit_invoices", { id: m.data().invoices.find((r: J) => r.number === "INV-101").id }));
    await m.rt.onAction(ev("go_invoices_pdf"));
    const pdf = lastCall(m, "pdf");
    expect(pdf.title).toBe("Tax invoice INV-101");
    for (const s of ["GSTIN 36AABCS1234F1Z5", "HSN 1006", "CGST ₹1,450.00", "SGST ₹1,450.00", "IGST ₹0.00", "Total ₹60,900.00"]) expect(pdf.text, s).toContain(s);
  });
});

describe("UPI and WhatsApp links are built, never sent", () => {
  it("upiLink: payee, amount, note; no amount when it is 0; refuses a bad id", () => {
    expect(upiLink("shop@upi", 2450, "Kirana khata", "Khata Sharma ji")).toBe("upi://pay?pa=shop@upi&pn=Kirana%20khata&am=2450&cu=INR&tn=Khata%20Sharma%20ji");
    expect(upiLink("shop@upi", 0)).toBe("upi://pay?pa=shop@upi&cu=INR");
    expect(upiLink("12.5", 10)).toBe("");
    expect(upiLink("a b@upi", 10)).toBe("");
  });
  it("waLink: country code added, text encoded (Hindi too), no number opens the chat list", () => {
    expect(waLink("98100 00001", "Namaste")).toBe("https://wa.me/919810000001?text=Namaste");
    expect(waLink("+91 98100-00001")).toBe("https://wa.me/919810000001");
    expect(waLink("09810000001", "₹18,250 बाकी")).toBe(`https://wa.me/919810000001?text=${encodeURIComponent("₹18,250 बाकी")}`);
    expect(waLink("", "Notice")).toBe("https://wa.me/?text=Notice");
    expect(waLink("12345", "x")).toBe("");
    expect([waLink("+65 8123 4567"), waLink("0065 8123 4567"), waLink("+1 415 555 0100")]).toEqual(["https://wa.me/6581234567", "https://wa.me/6581234567", "https://wa.me/14155550100"]); // its own country code
  });
  it("kirana: Pay opens the UPI link, Remind opens WhatsApp with the amount in lakh style; both go through openUrl and nothing else", async () => {
    const m = run("kirana-khata");
    await m.rt.onAction(ev("edit_customers", { id: byName(m, "Meena Devi").id }));
    await m.rt.onAction(ev("go_customers_pay"));
    expect(lastCall(m, "openUrl").url).toBe("upi://pay?pa=shop@upi&pn=Kirana%20khata&am=18250&cu=INR&tn=Khata%20Meena%20Devi");
    await m.rt.onAction(ev("go_customers_remind"));
    const wa = new URL(lastCall(m, "openUrl").url);
    expect(wa.origin + wa.pathname).toBe("https://wa.me/919810000002");
    expect(wa.searchParams.get("text")).toBe("Namaste Meena Devi ji, aapka ₹18,250.00 udhaar baaki hai. Kripya jaldi chuka dein. Dhanyavad.");
    expect(m.calls.map((c) => c[0]).filter((k) => !["openUrl", "haptic"].includes(k))).toEqual([]); // no sms, no call, no fetch
    expect(m.toasts.filter((t) => /needs a|not available/.test(t))).toEqual([]);
  });
  it("a pay link has a QR on the open row, empty until there is an amount", () => {
    const edit = (parsePackage(expand(read("kirana-khata"))).messages as J[]).find((m) => m.createSurface.surfaceId === "edit_customers")!.createSurface.components;
    const qr = edit.find((c: J) => c.component === "QR");
    expect(qr.value["@call"]).toBe("if");
    expect(qr.value.args.then["@call"]).toBe("upiLink");
  });
  it("the live total shows on an invoice as it is typed", async () => {
    const add = (parsePackage(expand(read("gst-invoice"))).messages as J[]).find((x) => x.createSurface.surfaceId === "add_invoices")!;
    expect(JSON.stringify(add)).toContain("Total (₹): ");
  });
});

describe("low stock and the daily alert", () => {
  it("an item under its minimum is Low, a rise clears it", async () => {
    const m = run("shop-stock"), base = { item: "Salt", unit: "kg", supplier: "A", supplier_phone: "", min_qty: 10, price: 20 };
    expect((await saveRow(m, "items", { ...base, qty: 4 })).low).toBe(true);
    expect((await saveRow(m, "items", { ...base, qty: 40 })).low).toBe(false);
  });
  it("it is an Automation: a daily 9 am schedule that notifies only when something is low", async () => {
    const app = expand(read("shop-stock")) as J;
    expect(app.utopia.schedule).toEqual([{ run: "low_stock", every: "day", at: "09:00" }]);
    expect(app.utopia.permissions.grants ?? app.utopia.permissions).toContain("notify");
    const m = run("shop-stock");
    await m.rt.onAction(ev("low_stock"));
    expect(lastCall(m, "notify").title).toBe("2 items are low on stock. Open Shop stock.");
    const none = run("shop-stock");
    for (const it of none.data().items) none.rt.write("/items", none.data().items.map((x: J) => ({ ...x, low: false })));
    await none.rt.onAction(ev("low_stock"));
    expect(none.calls.filter((c) => c[0] === "notify")).toEqual([]);
  });
  it("salary works itself out from days present", async () => {
    const r = await saveRow(run("staff-salary"), "payroll", { staff: "Ravi", month: "Dec 2026", salary: 15000, working_days: 26, present_days: 20, upi_id: "ravi@upi", paid: false });
    expect(r.payable).toBe(11538);
  });
});

describe("share: any app as a WhatsApp link and a QR; any list as CSV", () => {
  it("the app link round-trips, goes into a wa.me message, and its QR code reads back", () => {
    for (const id of APPS) {
      const pkg = parsePackage(expand(read(id))), link = linkFor(pkg), wa = waLink("", `${pkg.name}\n${link}`);
      expect(fromLink(link).pkg.utopia.id, id).toBe(pkg.utopia.id);
      expect(wa.startsWith("https://wa.me/?text="), id).toBe(true);
      expect(decodeURIComponent(wa.slice(20))).toContain(link);
      expect(qrCollector()(link).done, id).toBe(link);
    }
  });
  it("Export is a CSV file, not a text list: header of labels, one row per item, commas and Indian words intact", async () => {
    const m = run("kirana-khata");
    await saveRow(m, "customers", { name: "Sharma, Ravi ji", phone: "9810000009", balance: 1250.5, last_visit: "2026-12-15", status: ["Regular"] });
    await m.rt.onAction(ev("export_customers"));
    const f = lastCall(m, "shareFile");
    expect(f).toMatchObject({ name: "kirana-khata-customers.csv", mime: "text/csv" });
    const [head, ...rows] = parseCsv(f.text);
    expect(head).toEqual(["Name", "Phone", "Balance (₹)", "Last visit", "Status"]);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual(["Sharma, Ravi ji", "9810000009", "1250.5", "2026-12-15", "Regular"]);
    expect(csvOf([{ n: "राम", a: 'say "hi"' }], ["n", "a"], ["नाम", "A"])).toBe('नाम,A\nराम,"say ""hi"""');
  });
  it("every list of every app exports", async () => {
    for (const id of APPS) for (const l of blueprintOf(read(id)).lists) {
      const m = run(id);
      await m.rt.onAction(ev(`export_${l.key}`));
      expect(parseCsv(lastCall(m, "shareFile").text).length, `${id}.${l.key}`).toBe(l.seed.length + 1);
    }
  });
});

describe("budget: opens fast on a 2 GB phone over slow data", () => {
  it("each app's file is small: expanded JSON <= 64 KB, gzipped <= 8 KB, the share link <= 12 KB", () => {
    for (const id of APPS) {
      const app = expand(read(id)), json = JSON.stringify(app), link = linkFor(parsePackage(app));
      expect(json.length, `${id} json`).toBeLessThanOrEqual(64 * 1024);
      expect(gzipSync(json).length, `${id} gzip`).toBeLessThanOrEqual(8 * 1024);
      expect(link.length, `${id} link`).toBeLessThanOrEqual(12 * 1024);
    }
  });
  it("the first screen is light: at most 90 components, drawn in under 1.5 s with at most 600 elements", () => {
    for (const id of APPS) {
      const pkg = parsePackage(expand(read(id))), home = (pkg.messages as J[]).find((m) => m.createSurface?.surfaceId === "home")!.createSurface;
      expect(home.components.length, `${id} components`).toBeLessThanOrEqual(90);
      const rt = new AppRuntime(pkg, undefined, { toast: () => undefined, native: fakeDevice(pkg.utopia.permissions).native }), t0 = performance.now(), v = render(<AppView runtime={rt} />), ms = performance.now() - t0;
      expect(ms, `${id} first render`).toBeLessThan(1500);
      expect(v.container.querySelectorAll("*").length, `${id} elements`).toBeLessThanOrEqual(600);
      v.unmount();
    }
  });
});
