import { UserError } from "@utopia/util/say";
import { file, lines, tool, type Field, type Inputs, type Tool } from "./kit";
import { parseCsv } from "./text-business-doc";
import { hexColor, isPdf, Pdf, pdfText, type RGB } from "./text-business-pdf";

// Small-business money tools. Invoice maths is exact decimal (BigInt micro-units) with half-up rounding.
const U = 1_000_000n;
const div = (n: bigint, d: bigint) => { const s = n < 0n !== d < 0n ? -1n : 1n, a = n < 0n ? -n : n, b = d < 0n ? -d : d; return s * ((a * 2n + b) / (2n * b)); };
/** Decimal string/number → micro-units, rounded half-up past 6 places. */
export const dec = (v: unknown): bigint => {
  const m = String(v ?? "0").trim().replace(/[,\s]/g, "").match(/^([-+]?)(\d*)(?:\.(\d*))?$/);
  if (!m || (!m[2] && !m[3])) throw new UserError("Not a number: {a0}", { a0: String(v) });
  const frac = (m[3] ?? "").padEnd(7, "0"), n = BigInt(m[2] || "0") * U + BigInt(frac.slice(0, 6)) + (Number(frac[6]) >= 5 ? 1n : 0n);
  return m[1] === "-" ? -n : n;
};
const mul = (a: bigint, b: bigint) => div(a * b, U);
const cents = (a: bigint) => div(a, 10_000n) * 10_000n;
const pct = (a: bigint, rate: bigint) => cents(div(a * rate, 100n * U));
export const money = (a: bigint, dp = 2) => { const neg = a < 0n, r = div(neg ? -a : a, 10n ** BigInt(6 - dp)), s = r.toString().padStart(dp + 1, "0"), int = s.slice(0, s.length - dp).replace(/\B(?=(\d{3})+(?!\d))/g, ","); return `${neg ? "-" : ""}${int}${dp ? `.${s.slice(-dp)}` : ""}`; };
const SYM: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", AUD: "A$", CAD: "C$", NZD: "NZ$" };
const cur = (code: string) => (a: bigint) => { const s = SYM[code.toUpperCase()]; const m = money(a < 0n ? -a : a); return `${a < 0n ? "-" : ""}${s ?? `${code.toUpperCase()} `}${m}`; };
const r2 = (x: number) => Math.round(+(x * 100).toPrecision(12)) / 100; // toPrecision undoes float noise like 14126.4999999


type Item = { description: string; quantity: unknown; unit_price: unknown; tax_rate?: unknown };
type Invoice = { number?: string; date?: string; due?: string; currency?: string; from?: string; to?: string; items: Item[]; tax_rate?: unknown; discount?: unknown; discount_percent?: unknown; shipping?: unknown; amount_paid?: unknown; notes?: string; terms?: string };
/** Line totals, discount (spread over the tax bases), per-rate tax, total and balance. */
export function computeInvoice(inv: Invoice) {
  if (!Array.isArray(inv.items) || !inv.items.length) throw new UserError("The invoice needs at least one item");
  const items = inv.items.map((it) => { const qty = dec(it.quantity ?? 1), price = dec(it.unit_price ?? 0), rate = dec(it.tax_rate ?? inv.tax_rate ?? 0); return { description: String(it.description ?? ""), qty, price, rate, amount: cents(mul(qty, price)) }; });
  const subtotal = items.reduce((s, i) => s + i.amount, 0n);
  const discount = inv.discount !== undefined ? cents(dec(inv.discount)) : inv.discount_percent !== undefined ? pct(subtotal, dec(inv.discount_percent)) : 0n;
  const bases = new Map<bigint, bigint>();
  for (const i of items) bases.set(i.rate, (bases.get(i.rate) ?? 0n) + i.amount);
  const taxes = [...bases].filter(([r]) => r !== 0n).map(([rate, base]) => { const b = subtotal ? div(base * (subtotal - discount), subtotal) : 0n; return { rate, base: b, tax: pct(b, rate) }; });
  const shipping = cents(dec(inv.shipping ?? 0)), total = subtotal - discount + taxes.reduce((s, t) => s + t.tax, 0n) + shipping, paid = cents(dec(inv.amount_paid ?? 0));
  return { items, subtotal, discount, taxes, shipping, total, paid, balance: total - paid };
}

const KIND: Record<string, [string, string]> = { invoice: ["INVOICE", "Bill to"], receipt: ["RECEIPT", "Received from"], quote: ["QUOTE", "Prepared for"], proforma: ["PROFORMA INVOICE", "Bill to"], "credit-note": ["CREDIT NOTE", "Credit to"], bill: ["BILL", "Bill to"], "purchase-order": ["PURCHASE ORDER", "Vendor"] };
const pctStr = (r: bigint) => `${money(r, 6).replace(/\.?0+$/, "")}%`;
/** Renders an invoice-like document. `brand` colours the band, title and table header. */
export function invoicePdf(inv: Invoice, kind = "invoice", paper: "a4" | "letter" = "a4", brand?: { name?: string; color: RGB; extra?: [string, string][] }) {
  const c = computeInvoice(inv), f = cur(inv.currency ?? "USD"), [title, toLabel] = KIND[kind] ?? KIND.invoice, d = new Pdf(paper, `${title} ${inv.number ?? ""}`.trim());
  const accent: RGB = brand?.color ?? [0.13, 0.13, 0.13], right = d.W - d.M, gray: RGB = [0.45, 0.45, 0.45];
  if (brand) (d.rect(0, 0, d.W, 14, brand.color), (d.y = 40));
  if (brand?.name) d.text(d.M, d.y, brand.name, 13, true, accent);
  d.text(right, d.y, title, 22, true, accent, "right");
  const meta = ([["No.", inv.number ?? ""], ["Date", inv.date ?? ""], [kind === "quote" ? "Valid until" : "Due", inv.due ?? ""], ...(brand?.extra ?? [])] as [string, string][]).filter(([, v]) => v);
  meta.forEach(([k, v], i) => d.text(right, d.y + 30 + i * 13, `${k}: ${v}`, 9.5, false, gray, "right"));
  d.y += 32;
  const blocks: [string, string][] = [["From", inv.from ?? ""], [toLabel, inv.to ?? ""]];
  const top = Math.max(d.y, d.y + meta.length * 13 - 20);
  let h = 0;
  blocks.forEach(([label, body], i) => {
    if (!body) return;
    const x = d.M + i * 200, ls = d.wrap(body, 185, 10);
    d.text(x, top + 14, label.toUpperCase(), 8, true, gray);
    ls.forEach((l, k) => d.text(x, top + 28 + k * 13, l, 10, k === 0));
    h = Math.max(h, 28 + ls.length * 13);
  });
  d.y = top + Math.max(h, 20) + 20;
  d.table(
    [{ label: "Description", w: 0.46 }, { label: "Qty", w: 0.1, align: "right" }, { label: "Unit price", w: 0.16, align: "right" }, { label: "Tax", w: 0.1, align: "right" }, { label: "Amount", w: 0.18, align: "right" }],
    c.items.map((i) => [i.description, money(i.qty, 6).replace(/\.?0+$/, ""), f(i.price), i.rate ? pctStr(i.rate) : "–", f(i.amount)]),
    brand ? brand.color : undefined, brand ? [1, 1, 1] : undefined,
  );
  const rows: [string, string, boolean?][] = [["Subtotal", f(c.subtotal)]];
  if (c.discount) rows.push([`Discount${inv.discount_percent !== undefined && inv.discount === undefined ? ` (${pctStr(dec(inv.discount_percent))})` : ""}`, f(-c.discount)]);
  for (const t of c.taxes) rows.push([`Tax ${pctStr(t.rate)} on ${f(t.base)}`, f(t.tax)]);
  if (c.shipping) rows.push(["Shipping", f(c.shipping)]);
  rows.push(["Total", f(c.total), true]);
  if (kind === "receipt") rows.push(["Paid", f(c.paid || c.total)]);
  else if (kind !== "quote" && kind !== "purchase-order" && c.paid) rows.push(["Paid", f(-c.paid)], ["Balance due", f(c.balance), true]);
  d.y += 10;
  for (const [k, v, bold] of rows) { d.need(18); if (bold) d.line(right - 220, d.y - 2, right, d.y - 2, 0.5); d.text(right - 110, d.y + 2, k, bold ? 11 : 10, !!bold, bold ? accent : gray, "right"); d.text(right, d.y + 2, v, bold ? 11 : 10, !!bold, undefined, "right"); d.y += bold ? 20 : 16; }
  for (const [k, v] of [["Notes", inv.notes], ["Terms", inv.terms]] as const) if (v) { d.y += 14; d.need(30); d.text(d.M, d.y, k.toUpperCase(), 8, true, gray); d.y += 14; d.para(v, 9.5); }
  return { pdf: d.bytes(), calc: c };
}

const N = (name: string, label: string, value?: number, hint?: string): Field => ({ name, label, kind: "number", ...(value !== undefined && { value }), ...(hint && { hint }) });
const n = (i: Inputs, k: string, d = 0) => { const v = i[k]; return v === undefined || v === "" || v === null ? d : Number(v); };
const PAPER: Field = { name: "paper", kind: "choice", options: ["a4", "letter"], value: "a4" };
const pdfHas = (...want: string[]) => (o: unknown) => { const b = (o as { data: Uint8Array }).data; const t = pdfText(b); return isPdf(b) && want.every((w) => t.includes(`(${w})`)); };
const addDays = (iso: string, days: number) => { const d = new Date(`${iso}T00:00:00Z`); if (Number.isNaN(+d)) return ""; d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
/** "Description | qty | price" or "qty x description @ price" lines. */
const parseItems = (s: string): Item[] => lines(s).filter((l) => l.trim()).map((l) => {
  const m = l.match(/^\s*(\d+(?:\.\d+)?)\s*[x×*]\s+(.+?)\s*@\s*([\d.,]+)\s*$/i);
  if (m) return { description: m[2], quantity: m[1], unit_price: m[3].replace(/,/g, "") };
  const p = l.split(/\s*[|\t]\s*|\s*,\s*(?=[\d.]+\s*(?:,|$))/);
  return { description: p[0].trim(), quantity: p[1] || "1", unit_price: (p[2] ?? "0").replace(/[^\d.-]/g, "") || "0" };
});

const calc = (id: string, name: string, summary: string, fields: Field[], run: (i: Inputs) => Record<string, unknown> | string, tests: [Inputs, Record<string, unknown> | string][]): Tool =>
  tool({ id, name, summary, group: "business", in: fields, run, tests });
const IBAN_LEN: Record<string, number> = Object.fromEntries("AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BI27 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DJ27 DK18 DO28 EE20 EG29 ES24 FI18 FK18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HN28 HR21 HU28 IE22 IL23 IQ23 IS26 IT27 JO30 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 LY25 MC27 MD24 ME22 MK19 MN20 MR27 MT31 MU30 NI28 NL18 NO15 OM23 PK24 PL28 PS29 PT25 QA29 RO24 RS22 RU33 SA24 SC31 SD18 SE24 SI19 SK24 SM27 SO23 ST25 SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20 YE30".split(" ").map((x) => [x.slice(0, 2), +x.slice(2)]));
export const ibanValid = (s: string) => { const t = s.replace(/[\s-]/g, "").toUpperCase(); if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(t) || IBAN_LEN[t.slice(0, 2)] !== t.length) return false; let r = 0; for (const c of t.slice(4) + t.slice(0, 4)) for (const d of /\d/.test(c) ? c : String(c.charCodeAt(0) - 55)) r = (r * 10 + +d) % 97; return r === 1; };

export const tools: Tool[] = [
  tool({
    id: "business.invoice", name: "Invoice / Receipt / Quote PDF", summary: "Make an invoice, receipt, quote, credit note or PO as a PDF from JSON; totals, discount and per-rate tax worked out exactly.", group: "business",
    in: [{ name: "json", label: "Invoice JSON", kind: "long", hint: '{"number":"INV-1","date":"2026-12-06","currency":"USD","from":"Me","to":"Client","items":[{"description":"Work","quantity":2,"unit_price":"50"}],"tax_rate":10}' },
      { name: "kind", kind: "choice", options: Object.keys(KIND), value: "invoice" }, PAPER],
    run: (i) => { let inv: Invoice; try { inv = JSON.parse(String(i.json ?? "")); } catch { throw new UserError("The invoice must be valid JSON"); } const k = String(i.kind ?? "invoice"); return file(`${k}-${String(inv.number ?? "1").replace(/[^\w-]+/g, "_")}.pdf`, invoicePdf(inv, k, i.paper === "letter" ? "letter" : "a4").pdf, "application/pdf"); },  // error-ok: the cause adds nothing for the reader, the fixed sentence is the message
    tests: [
      [{ json: JSON.stringify({ number: "INV-7", date: "2026-12-06", currency: "USD", from: "Acme Ltd\n1 Road", to: "Bob", items: [{ description: "Design", quantity: 2, unit_price: "10.00" }, { description: "Print", quantity: 1, unit_price: 5.555, tax_rate: 0 }], tax_rate: 10, discount_percent: 10, shipping: 3, amount_paid: 5 }), kind: "invoice" },
        pdfHas("INVOICE", "No.: INV-7", "$25.56", "Discount (10%)", "-$2.56", "Tax 10% on $18.00", "$1.80", "$27.80", "Balance due", "$22.80")],
      [{ json: JSON.stringify({ number: "R/1", currency: "EUR", items: [{ description: "Coffee", quantity: 3, unit_price: "2.50" }] }), kind: "receipt", paper: "letter" }, (o) => (o as { name: string }).name === "receipt-R_1.pdf" && pdfHas("RECEIPT", "€7.50", "Paid")(o) && pdfText((o as { data: Uint8Array }).data).includes("/MediaBox [0 0 612 792]")],
      [{ json: JSON.stringify({ number: "Q1", currency: "GBP", items: Array.from({ length: 60 }, (_, k) => ({ description: `Line ${k + 1}`, quantity: 1, unit_price: "1" })) }), kind: "quote" }, (o) => pdfHas("QUOTE", "Line 60", "£60.00")(o) && pdfText((o as { data: Uint8Array }).data).includes("/Count 2")],
    ],
  }),
  calc("business.vat", "VAT / GST / Sales Tax", "Add tax to a net price, or take it out of a gross price.", [N("amount", "Amount", 100), N("rate", "Rate %", 20), { name: "mode", kind: "choice", options: ["add", "remove"], value: "add" }],
    (i) => { const a = dec(i.amount), r = dec(i.rate); if (i.mode === "remove") { const net = cents(div(a * 100n * U, 100n * U + r)); return { net: money(net), tax: money(cents(a) - net), gross: money(cents(a)), rate: `${money(r, 6).replace(/\.?0+$/, "")}%` }; } const tax = pct(a, r); return { net: money(cents(a)), tax: money(tax), gross: money(cents(a) + tax), rate: `${money(r, 6).replace(/\.?0+$/, "")}%` }; },
    [[{ amount: 100, rate: 20, mode: "add" }, { net: "100.00", tax: "20.00", gross: "120.00", rate: "20%" }], [{ amount: 120, rate: 20, mode: "remove" }, { net: "100.00", tax: "20.00", gross: "120.00", rate: "20%" }], [{ amount: "19.99", rate: "7.5", mode: "add" }, { net: "19.99", tax: "1.50", gross: "21.49", rate: "7.5%" }]]),
  calc("finance.iban", "IBAN Validator", "Check an IBAN (country length and mod-97) and split it into its parts.", [{ name: "value", label: "IBAN", value: "GB82 WEST 1234 5698 7654 32" }],
    (i) => { const t = String(i.value ?? "").replace(/[\s-]/g, "").toUpperCase(), c = t.slice(0, 2), ok = ibanValid(t); return { valid: ok, country: c, checkDigits: t.slice(2, 4), bban: t.slice(4), ...(IBAN_LEN[c] ? { expectedLength: IBAN_LEN[c] } : { problem: "Unknown country code" }), length: t.length, formatted: t.replace(/(.{4})(?=.)/g, "$1 ") }; },
    [[{ value: "GB82 WEST 1234 5698 7654 32" }, { valid: true, country: "GB", checkDigits: "82", bban: "WEST12345698765432", expectedLength: 22, length: 22, formatted: "GB82 WEST 1234 5698 7654 32" }],
      [{ value: "DE89370400440532013001" }, { valid: false, country: "DE", checkDigits: "89", bban: "370400440532013001", expectedLength: 22, length: 22, formatted: "DE89 3704 0044 0532 0130 01" }],
      [{ value: "de89 3704 0044 0532 0130 00" }, { valid: true, country: "DE", checkDigits: "89", bban: "370400440532013000", expectedLength: 22, length: 22, formatted: "DE89 3704 0044 0532 0130 00" }]]),
  calc("break-even-calculator", "Break-even Calculator", "How many units you must sell to cover fixed costs.", [N("fixed", "Fixed costs", 10000), N("price", "Price per unit", 50), N("variable", "Variable cost per unit", 30)],
    (i) => { const f = n(i, "fixed"), p = n(i, "price"), v = n(i, "variable"), cm = p - v; if (cm <= 0) return "Never: the price must be higher than the variable cost per unit."; const u = f / cm; return { contributionMargin: r2(cm), contributionMarginPercent: r2((cm / p) * 100), breakEvenUnits: r2(u), unitsToSell: Math.ceil(u - 1e-9), breakEvenRevenue: r2(u * p) }; },
    [[{ fixed: 10000, price: 50, variable: 30 }, { contributionMargin: 20, contributionMarginPercent: 40, breakEvenUnits: 500, unitsToSell: 500, breakEvenRevenue: 25000 }], [{ fixed: 1000, price: 7, variable: 4 }, { contributionMargin: 3, contributionMarginPercent: 42.86, breakEvenUnits: 333.33, unitsToSell: 334, breakEvenRevenue: 2333.33 }], [{ fixed: 5, price: 3, variable: 3 }, "Never: the price must be higher than the variable cost per unit."]]),
  calc("commission-calculator", "Commission Calculator", "Commission on sales at a flat rate or tiered brackets, plus base pay.", [N("sales", "Sales", 50000), N("rate", "Rate %", 5), { name: "tiers", kind: "long", hint: "optional brackets, e.g.\n0: 5\n10000: 8\n50000: 10" }, N("base", "Base pay", 0)],
    (i) => {
      const s = n(i, "sales"), tiers = lines(String(i.tiers ?? "")).map((l) => l.match(/^\s*([\d.,]+)\s*[:=+-]?\s*([\d.]+)\s*%?\s*$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => [Number(m[1].replace(/,/g, "")), Number(m[2])] as const).sort((a, b) => a[0] - b[0]);
      const commission = tiers.length ? tiers.reduce((sum, [from, rate], k) => sum + (Math.max(0, Math.min(s, tiers[k + 1]?.[0] ?? Infinity) - from) * rate) / 100, 0) : (s * n(i, "rate")) / 100;
      return { commission: r2(commission), effectiveRate: s ? r2((commission / s) * 100) : 0, totalPay: r2(commission + n(i, "base")) };
    },
    [[{ sales: 50000, rate: 5, base: 2000 }, { commission: 2500, effectiveRate: 5, totalPay: 4500 }], [{ sales: 60000, tiers: "0: 5\n10,000: 8\n50000: 10%" }, { commission: 4700, effectiveRate: 7.83, totalPay: 4700 }]]),
  calc("conversion-rate", "Conversion Rate Calculator", "Share of visitors who converted, and value per visitor.", [N("visitors", "Visitors", 2000), N("conversions", "Conversions", 50), N("revenue", "Revenue (optional)")],
    (i) => { const v = n(i, "visitors"), c = n(i, "conversions"), rev = n(i, "revenue"); if (!v) return "Visitors must be more than 0"; return { conversionRate: r2((c / v) * 100), ...(rev && { revenuePerVisitor: r2(rev / v), revenuePerConversion: c ? r2(rev / c) : 0 }) }; },
    [[{ visitors: 2000, conversions: 50 }, { conversionRate: 2.5 }], [{ visitors: 300, conversions: 7, revenue: 420 }, { conversionRate: 2.33, revenuePerVisitor: 1.4, revenuePerConversion: 60 }], [{ visitors: 0, conversions: 1 }, "Visitors must be more than 0"]]),
  calc("cpc-calculator", "CPC Calculator", "Cost per click from ad spend and clicks.", [N("cost", "Ad spend", 250), N("clicks", "Clicks", 1000), N("impressions", "Impressions (optional)")],
    (i) => { const c = n(i, "cost"), k = n(i, "clicks"), im = n(i, "impressions"); if (!k) return "Clicks must be more than 0"; return { cpc: r2(c / k), ...(im && { ctr: r2((k / im) * 100), cpm: r2((c / im) * 1000) }) }; },
    [[{ cost: 250, clicks: 1000 }, { cpc: 0.25 }], [{ cost: 90, clicks: 120, impressions: 30000 }, { cpc: 0.75, ctr: 0.4, cpm: 3 }]]),
  calc("cpm-calculator", "CPM Calculator", "Cost per thousand impressions — or solve for cost or impressions.", [{ name: "solve", label: "Solve for", kind: "choice", options: ["cpm", "cost", "impressions"], value: "cpm" }, N("cost", "Cost", 500), N("impressions", "Impressions", 100000), N("cpm", "CPM")],
    (i) => { const c = n(i, "cost"), im = n(i, "impressions"), m = n(i, "cpm"); return i.solve === "cost" ? { cost: r2((m * im) / 1000) } : i.solve === "impressions" ? (m ? { impressions: Math.floor((c / m) * 1000) } : "CPM must be more than 0") : im ? { cpm: r2((c / im) * 1000) } : "Impressions must be more than 0"; },
    [[{ solve: "cpm", cost: 500, impressions: 100000 }, { cpm: 5 }], [{ solve: "cost", cpm: 4.5, impressions: 200000 }, { cost: 900 }], [{ solve: "impressions", cost: 100, cpm: 3 }, { impressions: 33333 }]]),
  calc("ctr-calculator", "CTR Calculator", "Click-through rate from clicks and impressions.", [N("clicks", "Clicks", 150), N("impressions", "Impressions", 10000)],
    (i) => { const im = n(i, "impressions"); return im ? { ctr: r2((n(i, "clicks") / im) * 100) } : "Impressions must be more than 0"; },
    [[{ clicks: 150, impressions: 10000 }, { ctr: 1.5 }], [{ clicks: 1, impressions: 3 }, { ctr: 33.33 }], [{ clicks: 1, impressions: 0 }, "Impressions must be more than 0"]]),
  calc("roas-calculator", "ROAS Calculator", "Return on ad spend, and the break-even ROAS for your margin.", [N("revenue", "Revenue from ads", 5000), N("spend", "Ad spend", 1000), N("margin", "Profit margin % (optional)")],
    (i) => { const r = n(i, "revenue"), s = n(i, "spend"), m = n(i, "margin"); if (!s) return "Ad spend must be more than 0"; return { roas: r2(r / s), roasPercent: r2((r / s) * 100), ...(m && { breakEvenRoas: r2(100 / m), profit: r2((r * m) / 100 - s) }) }; },
    [[{ revenue: 5000, spend: 1000 }, { roas: 5, roasPercent: 500 }], [{ revenue: 3000, spend: 1000, margin: 40 }, { roas: 3, roasPercent: 300, breakEvenRoas: 2.5, profit: 200 }]]),
  calc("markup-calculator", "Markup Calculator", "Selling price from cost and markup, with the margin it gives.", [N("cost", "Cost", 40), N("markup", "Markup %", 50)],
    (i) => { const c = n(i, "cost"), m = n(i, "markup"), p = c * (1 + m / 100); return { price: r2(p), profit: r2(p - c), margin: p ? r2(((p - c) / p) * 100) : 0 }; },
    [[{ cost: 40, markup: 50 }, { price: 60, profit: 20, margin: 33.33 }], [{ cost: 10, markup: 0 }, { price: 10, profit: 0, margin: 0 }]]),
  calc("profit-margin", "Profit Margin Calculator", "Profit, margin and markup from cost and selling price.", [N("cost", "Cost", 60), N("revenue", "Selling price / revenue", 100)],
    (i) => { const c = n(i, "cost"), r = n(i, "revenue"), p = r - c; return { profit: r2(p), margin: r ? r2((p / r) * 100) : 0, markup: c ? r2((p / c) * 100) : 0 }; },
    [[{ cost: 60, revenue: 100 }, { profit: 40, margin: 40, markup: 66.67 }], [{ cost: 120, revenue: 100 }, { profit: -20, margin: -20, markup: -16.67 }]]),
  calc("revenue-calculator", "Revenue Calculator", "Gross and net revenue from price, units sold, discounts and returns.", [N("price", "Price", 25), N("units", "Units sold", 400), N("discount", "Average discount %", 0), N("returns", "Returns %", 0)],
    (i) => { const g = n(i, "price") * n(i, "units"), afterDisc = g * (1 - n(i, "discount") / 100), ret = afterDisc * (n(i, "returns") / 100); return { gross: r2(g), discounts: r2(g - afterDisc), returns: r2(ret), net: r2(afterDisc - ret) }; },
    [[{ price: 25, units: 400 }, { gross: 10000, discounts: 0, returns: 0, net: 10000 }], [{ price: 25, units: 400, discount: 10, returns: 5 }, { gross: 10000, discounts: 1000, returns: 450, net: 8550 }]]),
  calc("calculate-service-quotes", "Service Quote Calculator", "Price a job: labour, marked-up materials, call-out fee, discount, tax and deposit.",
    [N("hours", "Labour hours", 6), N("rate", "Hourly rate", 65), N("materials", "Materials cost", 200), N("markup", "Materials markup %", 20), N("callout", "Call-out / travel fee", 0), N("discount", "Discount %", 0), N("tax", "Tax %", 0), N("deposit", "Deposit %", 0)],
    (i) => {
      const labour = r2(n(i, "hours") * n(i, "rate")), materials = r2(n(i, "materials") * (1 + n(i, "markup") / 100)), callout = r2(n(i, "callout")), subtotal = r2(labour + materials + callout);
      const discount = r2((subtotal * n(i, "discount")) / 100), tax = r2(((subtotal - discount) * n(i, "tax")) / 100), total = r2(subtotal - discount + tax);
      return { labour, materials, callout, subtotal, discount, tax, total, deposit: r2((total * n(i, "deposit")) / 100) };
    },
    [[{ hours: 6, rate: 65, materials: 200, markup: 20 }, { labour: 390, materials: 240, callout: 0, subtotal: 630, discount: 0, tax: 0, total: 630, deposit: 0 }],
      [{ hours: 2.5, rate: 80, materials: 50, markup: 10, callout: 35, discount: 10, tax: 8.25, deposit: 50 }, { labour: 200, materials: 55, callout: 35, subtotal: 290, discount: 29, tax: 21.53, total: 282.53, deposit: 141.27 }]]),
  tool({
    id: "expense-report", name: "Expense Report", summary: "Total expenses by category and month from CSV lines (date, category, amount, note), as a summary or a PDF.", group: "business",
    in: [{ name: "expenses", kind: "long", hint: "2026-12-01, Travel, 42.50, Taxi to client" }, { name: "currency", value: "USD" }, { name: "format", kind: "choice", options: ["summary", "pdf"], value: "summary" }, { name: "title", value: "Expense report" }, PAPER],
    run: (i) => {
      const rows = parseCsv(String(i.expenses ?? "").trim()).map((r) => r.map((c) => c.trim())).filter((r) => r.length >= 3 && /\d/.test(r[2]) && !Number.isNaN(Number(r[2].replace(/[^\d.-]/g, ""))));
      const es = rows.map(([date, category, amount, ...note]) => ({ date, category: category || "Other", amount: dec(amount.replace(/[^\d.-]/g, "")), note: note.join(", ") }));
      const sum = (k: (e: (typeof es)[number]) => string) => es.reduce<Record<string, bigint>>((o, e) => ((o[k(e)] = (o[k(e)] ?? 0n) + e.amount), o), {});
      const total = es.reduce((s, e) => s + e.amount, 0n), byCat = sum((e) => e.category), byMonth = sum((e) => e.date.slice(0, 7)), f = cur(String(i.currency || "USD"));
      if (i.format !== "pdf") return { count: es.length, total: money(total), byCategory: Object.fromEntries(Object.entries(byCat).sort(([, a], [, b]) => (b > a ? 1 : -1)).map(([k, v]) => [k, money(v)])), byMonth: Object.fromEntries(Object.entries(byMonth).sort().map(([k, v]) => [k, money(v)])) };
      const d = new Pdf(i.paper === "letter" ? "letter" : "a4", String(i.title || "Expense report"));
      d.text(d.M, d.y, String(i.title || "Expense report"), 20, true);
      d.y += 34;
      d.table([{ label: "Date", w: 0.16 }, { label: "Category", w: 0.2 }, { label: "Note", w: 0.44 }, { label: "Amount", w: 0.2, align: "right" }], es.map((e) => [e.date, e.category, e.note, f(e.amount)]));
      d.y += 16;
      d.table([{ label: "Category", w: 0.8 }, { label: "Total", w: 0.2, align: "right" }], [...Object.entries(byCat).map(([k, v]) => [k, f(v)]), ["Total", f(total)]]);
      return file("expense-report.pdf", d.bytes(), "application/pdf");
    },
    tests: [
      [{ expenses: "date,category,amount,note\n2026-11-30, Travel, 42.50, Taxi\n2026-12-01, Meals, 18.20, Lunch, client\n2026-12-03, Travel, 7.30, Bus\nbad line", format: "summary" }, { count: 3, total: "68.00", byCategory: { Travel: "49.80", Meals: "18.20" }, byMonth: { "2026-11": "42.50", "2026-12": "25.50" } }],
      [{ expenses: "2026-12-01,Office,0.10\n2026-12-02,Office,0.20", format: "pdf", currency: "EUR" }, pdfHas("Expense report", "€0.10", "€0.30", "Office")],
    ],
  }),
  tool({
    id: "invoice-hours", name: "Timesheet to Invoice", summary: "Turn timesheet lines (time ranges or hours) into billable totals or an invoice PDF.", group: "business",
    in: [{ name: "timesheet", kind: "long", hint: "2026-12-01 09:00-12:30 Design\n2026-12-02 2.5h Review" }, N("rate", "Hourly rate", 80), { name: "round", label: "Round each entry up to", kind: "choice", options: ["none", "6 min", "15 min", "30 min", "1 hour"], value: "none" },
      { name: "currency", value: "USD" }, { name: "format", kind: "choice", options: ["summary", "pdf"], value: "summary" }, { name: "client", kind: "long" }, { name: "from", label: "Your details", kind: "long" }, { name: "number", label: "Invoice number", value: "1" }, PAPER],
    run: (i) => {
      const step = ({ "6 min": 0.1, "15 min": 0.25, "30 min": 0.5, "1 hour": 1 } as Record<string, number>)[i.round] ?? 0, rate = n(i, "rate");
      const entries = lines(String(i.timesheet ?? "")).filter((l) => l.trim()).map((l) => {
        const date = l.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?\b/)?.[0] ?? "";
        let rest = l.replace(date, " "), hours = NaN;
        const range = rest.match(/\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?/i);
        const mins = (h: string, m: string, ap?: string) => ((+h % 12) + (ap?.toLowerCase() === "pm" ? 12 : ap ? 0 : +h >= 12 ? 12 : 0)) * 60 + +m;
        if (range) { let d = mins(range[4], range[5], range[6]) - mins(range[1], range[2], range[3]); if (d < 0) d += 1440; hours = d / 60; rest = rest.replace(range[0], " "); }
        else { const dur = rest.match(/\b(\d+):(\d{2})\b|\b(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)?\b/i); if (dur) { hours = dur[1] ? +dur[1] + +dur[2] / 60 : /^m/i.test(dur[4] ?? "") ? +dur[3] / 60 : +dur[3]; rest = rest.replace(dur[0], " "); } }
        if (Number.isNaN(hours)) throw new UserError("No hours found in: {a0}", { a0: l.trim() });
        if (step) hours = Math.ceil(hours / step - 1e-9) * step;
        hours = Math.round(hours * 100) / 100;
        return { date, hours, description: rest.replace(/^[\s,;-]+|[\s,;-]+$/g, "").replace(/\s+/g, " "), amount: r2(hours * rate) };
      });
      const totalHours = r2(entries.reduce((s, e) => s + e.hours, 0));
      if (i.format !== "pdf") return { entries, totalHours, rate, amount: r2(totalHours * rate) };
      const inv: Invoice = { number: String(i.number || "1"), date: entries[0]?.date, currency: String(i.currency || "USD"), from: i.from, to: i.client, items: entries.map((e) => ({ description: [e.date, e.description].filter(Boolean).join(" · "), quantity: e.hours, unit_price: rate })) };
      return file(`invoice-${inv.number}.pdf`, invoicePdf(inv, "invoice", i.paper === "letter" ? "letter" : "a4").pdf, "application/pdf");
    },
    tests: [
      [{ timesheet: "2026-12-01 09:00-12:30 Design work\n2026-12-02, 2.5h, Review\n2026-12-03 1:15 Call\n2026-12-04 22:00-01:00 Deploy", rate: 80, round: "none" },
        { entries: [{ date: "2026-12-01", hours: 3.5, description: "Design work", amount: 280 }, { date: "2026-12-02", hours: 2.5, description: "Review", amount: 200 }, { date: "2026-12-03", hours: 1.25, description: "Call", amount: 100 }, { date: "2026-12-04", hours: 3, description: "Deploy", amount: 240 }], totalHours: 10.25, rate: 80, amount: 820 }],
      [{ timesheet: "Mon 40 min email\n9:10am-9:20am standup", rate: 100, round: "15 min" }, { entries: [{ date: "", hours: 0.75, description: "Mon email", amount: 75 }, { date: "", hours: 0.25, description: "standup", amount: 25 }], totalHours: 1, rate: 100, amount: 100 }],
      [{ timesheet: "2026-12-01 2h Build", rate: 50, format: "pdf", number: "T-1", client: "Ann" }, pdfHas("INVOICE", "2026-12-01 · Build", "$100.00")],
    ],
  }),
  tool({
    id: "packing-slip", name: "Packing Slip", summary: "Make a packing slip PDF with ship-to address and a checklist of items.", group: "business",
    in: [{ name: "order", label: "Order number", value: "1001" }, { name: "date" }, { name: "from", label: "Ship from", kind: "long" }, { name: "to", label: "Ship to", kind: "long" }, { name: "items", kind: "long", hint: "2 x Blue mug [MUG-01]\nTea towel, 1, TT-9" }, { name: "notes", kind: "long" }, PAPER],
    run: (i) => {
      const items = lines(String(i.items ?? "")).filter((l) => l.trim()).map((l) => {
        const m = l.match(/^\s*(\d+)\s*[x×*]\s+(.+?)\s*(?:\[([^\]]+)\])?\s*$/i);
        if (m) return { qty: +m[1], name: m[2], sku: m[3] ?? "" };
        const p = l.split(/\s*[,|\t]\s*/);
        return { name: p[0], qty: Number(p[1]) || 1, sku: p[2] ?? "" };
      });
      if (!items.length) throw new UserError("Add at least one item");
      const d = new Pdf(i.paper === "letter" ? "letter" : "a4", `Packing slip ${i.order ?? ""}`), right = d.W - d.M, gray: RGB = [0.45, 0.45, 0.45];
      d.text(d.M, d.y, "PACKING SLIP", 22, true);
      [`Order: ${i.order ?? ""}`, i.date ? `Date: ${i.date}` : ""].filter(Boolean).forEach((s, k) => d.text(right, d.y + k * 13, s, 10, false, gray, "right"));
      d.y += 44;
      let h = 0;
      ([["Ship from", i.from], ["Ship to", i.to]] as const).forEach(([label, body], k) => { if (!body) return; const ls = d.wrap(String(body), 200, 10.5), x = d.M + k * 240; d.text(x, d.y, label.toUpperCase(), 8, true, gray); ls.forEach((l, j) => d.text(x, d.y + 14 + j * 14, l, 10.5, j === 0 && k === 1)); h = Math.max(h, 14 + ls.length * 14); });
      d.y += h + 20;
      d.table([{ label: "Packed", w: 0.1, align: "center" }, { label: "SKU", w: 0.2 }, { label: "Item", w: 0.55 }, { label: "Qty", w: 0.15, align: "right" }], items.map((it) => ["", it.sku, it.name, String(it.qty)]), undefined, undefined, 9.5,
        (_, y, xs, ws) => d.rect(xs[0] + ws[0] / 2 - 5, y + 2, 10, 10, [0.4, 0.4, 0.4], true));
      d.y += 14;
      d.text(right, d.y, `Total items: ${items.reduce((s, it) => s + it.qty, 0)}`, 11, true, undefined, "right");
      d.y += 24;
      if (i.notes) d.para(String(i.notes), 9.5, false, gray);
      return file(`packing-slip-${String(i.order ?? "order").replace(/[^\w-]+/g, "_")}.pdf`, d.bytes(), "application/pdf");
    },
    tests: [
      [{ order: "1001", date: "2026-12-06", from: "Shop\n1 High St", to: "Ann Lee\n5 Low Rd\nLeeds", items: "2 x Blue mug [MUG-01]\nTea towel, 3, TT-9", notes: "Fragile" }, pdfHas("PACKING SLIP", "Order: 1001", "Ann Lee", "MUG-01", "Blue mug", "TT-9", "Total items: 5", "Fragile")],
      [{ order: "A/2", to: "Bo", items: "Socks, 3\nHat", paper: "letter" }, (o) => (o as { name: string }).name === "packing-slip-A_2.pdf" && pdfHas("Socks", "Hat", "Total items: 4")(o) && pdfText((o as { data: Uint8Array }).data).includes("0.4 0.4 0.4 RG 0.8 w")],
    ],
  }),
  tool({
    id: "apply-branding-and-save-offline-quote", name: "Branded Quote PDF", summary: "Make a quote PDF in your brand colour with your business details, valid-until date and totals.", group: "business",
    in: [{ name: "business", label: "Business name", value: "My Business" }, { name: "color", label: "Brand colour (hex)", value: "#2f9e72" }, { name: "details", label: "Your details", kind: "long" }, { name: "client", kind: "long" },
      { name: "items", kind: "long", hint: "Description | qty | price\n3 x Logo design @ 120" }, N("tax", "Tax %", 0), N("discount", "Discount %", 0), { name: "currency", value: "USD" }, { name: "number", label: "Quote number", value: "Q-001" }, { name: "date", hint: "YYYY-MM-DD" }, N("valid", "Valid for (days)", 30), { name: "notes", kind: "long" }, PAPER],
    run: (i) => {
      const date = String(i.date || ""), inv: Invoice = { number: String(i.number || "Q-001"), date, due: date ? addDays(date, n(i, "valid", 30)) : "", currency: String(i.currency || "USD"), from: [i.business, i.details].filter(Boolean).join("\n"), to: i.client, items: parseItems(String(i.items ?? "")), tax_rate: n(i, "tax"), ...(n(i, "discount") && { discount_percent: n(i, "discount") }), notes: i.notes };
      return file(`quote-${inv.number!.replace(/[^\w-]+/g, "_")}.pdf`, invoicePdf(inv, "quote", i.paper === "letter" ? "letter" : "a4", { name: String(i.business || ""), color: hexColor(String(i.color || "#2f9e72")) }).pdf, "application/pdf");
    },
    tests: [
      [{ business: "Bright Co", color: "#ff0000", client: "Zed", items: "Website | 1 | 1500\n3 x Logo design @ 120\nHosting, 12, 9.99", tax: 20, number: "Q-9", date: "2026-12-06", valid: 30 },
        (o) => pdfHas("Bright Co", "QUOTE", "Valid until: 2027-01-05", "Logo design", "$1,500.00", "$360.00", "$119.88", "$1,979.88", "$395.98", "$2,375.86")(o) && pdfText((o as { data: Uint8Array }).data).includes("1 0 0 rg 0 827.89 595.28 14 re f")],
      [{ business: "B", items: "Thing | 2 | 5", discount: 50, color: "nonsense" }, pdfHas("$10.00", "-$5.00", "$5.00")],
    ],
  }),
];
