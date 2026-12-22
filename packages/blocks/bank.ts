// Bank statements (budget apps): CSV with a column map or a saved/known layout, OFX/QFX, QIF → one row shape; duplicates against
// what is already there; payee → category rules, learned from past edits; month sums for reports. Pure: apps call these as functions.
import Papa from "papaparse";
import { pad2 } from "@utopia/util/date";
import { hash32 } from "@utopia/util/hash";

/** CSV rows by papaparse: the delimiter is detected, so semicolon and tab exports from European banks read too. */
const parseCsv = (text: string): string[][] => Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: "greedy" }).data;

/** One statement line. amount < 0 is money out. ref is the bank's id (OFX FITID) or, for CSV/QIF, a stable hash so a re-import is caught. */
export type Txn = { date: string; name: string; amount: number; memo?: string; ref: string; cat?: string; splits?: { cat: string; amount: number; memo?: string }[] };

/** Columns by header name (any case) or "#n" (1-based) for files with no header row. Either amount, or debit and/or credit. */
export type BankMap = { date?: string; name?: string; amount?: string; debit?: string; credit?: string; memo?: string; cat?: string; dates?: "auto" | "mdy" | "dmy" | "ymd"; flip?: boolean; header?: boolean };

/** Common export layouts. flip: the bank writes charges as positive. A layout picked here is only a starting map; any column can be changed. */
export const BANK_PRESETS: ({ id: string; label: string } & BankMap)[] = [
  { id: "auto", label: "Guess from the columns" },
  { id: "chase", label: "Chase", date: "Transaction Date", name: "Description", amount: "Amount", memo: "Memo", dates: "mdy" },
  { id: "bofa", label: "Bank of America", date: "Date", name: "Description", amount: "Amount", dates: "mdy" },
  { id: "capitalone", label: "Capital One", date: "Transaction Date", name: "Description", debit: "Debit", credit: "Credit", dates: "ymd" },
  { id: "citi", label: "Citi", date: "Date", name: "Description", debit: "Debit", credit: "Credit", dates: "mdy" },
  { id: "amex", label: "American Express", date: "Date", name: "Description", amount: "Amount", dates: "mdy", flip: true },
  { id: "discover", label: "Discover", date: "Trans. Date", name: "Description", amount: "Amount", dates: "mdy", flip: true },
  { id: "wellsfargo", label: "Wells Fargo (no header)", header: false, date: "#1", amount: "#2", name: "#5", dates: "mdy" },
  { id: "monzo", label: "Monzo", date: "Date", name: "Name", amount: "Amount", memo: "Notes and #tags", dates: "dmy" },
  { id: "revolut", label: "Revolut", date: "Completed Date", name: "Description", amount: "Amount", dates: "ymd" },
  { id: "starling", label: "Starling", date: "Date", name: "Counter Party", amount: "Amount (GBP)", memo: "Reference", dates: "dmy" },
];

const ALIAS: Record<"date" | "name" | "amount" | "debit" | "credit" | "memo" | "cat", string[]> = {
  date: ["date", "transaction date", "trans. date", "posted date", "posting date", "booking date", "completed date", "value date", "started date"],
  name: ["payee", "description", "name", "merchant", "counter party", "counterparty", "details", "narrative", "transaction description"],
  amount: ["amount", "amount (gbp)", "amount (usd)", "amount (eur)", "transaction amount", "value"],
  debit: ["debit", "debit amount", "withdrawal", "withdrawals", "money out", "paid out", "outflow"],
  credit: ["credit", "credit amount", "deposit", "deposits", "money in", "paid in", "inflow"],
  memo: ["memo", "notes", "note", "reference", "notes and #tags", "extended description"],
  cat: ["category"],
};

const isOfx = (s: string) => /<OFX>|OFXHEADER|<STMTTRN>/i.test(s);
const isQif = (s: string) => /^\s*!(Type|Account|Option)/im.test(s) || /^\^\s*$/m.test(s) && /^D/m.test(s) && /^T/m.test(s);
export const statementKind = (text: string): "ofx" | "qif" | "csv" => (isOfx(text) ? "ofx" : isQif(text) ? "qif" : "csv");

/** FNV-1a, 8 hex: a short stable id from a line's own text. */
const hash = (s: string) => hash32(s).toString(16).padStart(8, "0");
/** Refs for lines without a bank id: same date, amount and payee get #1, #2 in file order, so two real coffees stay two. */
const withRefs = (rows: Omit<Txn, "ref">[], tag: string): Txn[] => {
  const seen = new Map<string, number>();
  return rows.map((r) => { const k = `${r.date}|${r.amount}|${payee(r.name)}`, n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return { ...r, ref: `${tag}${hash(`${k}|${n}`)}` }; });
};

/** "$1,234.56", "(12.00)", "12.00-", "1.234,56", "12.00 DR" → a number; "" or junk → null. */
export function parseAmount(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v ?? "").trim();
  if (!s) return null;
  let neg = /^\(.*\)$/.test(s) || /-\s*$/.test(s) || /\bDR\b/i.test(s) || /^-|^[^\d]*-/.test(s);
  if (/\bCR\b/i.test(s)) neg = false;
  s = s.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;
  const lc = s.lastIndexOf(","), ld = s.lastIndexOf(".");
  if (lc > ld && s.length - lc - 1 <= 2) s = s.replace(/\./g, "").replace(",", "."); // 1.234,56
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); // 1.234 is thousands: money has no third decimal
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round((neg ? -n : n) * 100) / 100 : null;
}

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const yr = (y: number) => (y < 100 ? 2000 + y : y);
const ok = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${yr(y)}-${pad2(m)}-${pad2(d)}` : null);

/** A statement date → YYYY-MM-DD. order picks between 03/04 meaning March 4 (mdy) and 3 April (dmy); "ymd" for 2026/03/04. */
export function parseDate(v: unknown, order: "mdy" | "dmy" | "ymd" = "mdy"): string | null {
  const s = String(v ?? "").trim().replace(/'/g, "/");
  let m = /^(\d{4})(\d{2})(\d{2})/.exec(s); // OFX 20261204[120000…]
  if (m && !/^\d{4}[-/.]/.test(s)) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/. ,]+(\d{2,4})/.exec(s); // 4 Dec 2026, 04-Dec-26
  if (m && MON.includes(m[2].toLowerCase())) return ok(+m[3], MON.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = /^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{2,4})/.exec(s); // Dec 4, 2026
  if (m && MON.includes(m[1].toLowerCase())) return ok(+m[3], MON.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
  if (!m) return null;
  return order === "dmy" ? ok(+m[3], +m[2], +m[1]) : order === "ymd" ? ok(+m[1], +m[2], +m[3]) : ok(+m[3], +m[1], +m[2]);
}

/** Whether a file writes day first: any a/b/c date with a > 12 says dmy, b > 12 says mdy; a 4-digit first part says ymd. */
export function dateOrder(values: unknown[]): "mdy" | "dmy" | "ymd" {
  for (const v of values) {
    const m = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(String(v ?? "").trim());
    if (!m) continue;
    if (m[1].length === 4) return "ymd";
    if (+m[1] > 12) return "dmy";
    if (+m[2] > 12) return "mdy";
  }
  return "mdy";
}

/** A payee for matching: lower case, card-terminal noise and numbers gone. "SQ *BLUE BOTTLE #123 OAKLAND" → "blue bottle oakland". */
export function payee(v: unknown): string {
  return String(v ?? "").toLowerCase()
    .replace(/^(pos|debit card purchase|card purchase|purchase|recurring payment|direct debit|dd|ach|visa|mc|checkcard)\b[\s:-]*/g, "")
    .replace(/\b(sq|tst|sp|pp|paypal|amzn mktp|ext)\s*\*\s*/g, "")
    .replace(/[#*]\s*\w*\d\w*/g, " ").replace(/\b\w*\d\w*\b/g, " ").replace(/[^\p{L}\s&']/gu, " ")
    .replace(/\s+/g, " ").trim();
}

/** The header row of a CSV statement, for a column-mapping picker. A file with no header gives "#1", "#2", … */
export function statementColumns(text: string, header = true): string[] {
  if (statementKind(text) !== "csv") return [];
  const [first] = parseCsv(text);
  if (!first) return [];
  const isHeader = first.some((c) => /[A-Za-z]/.test(c) && parseAmount(c) === null) && !first.some((c) => parseDate(c)); // a data row always has a date
  return header && isHeader ? first.map((c) => c.trim()) : first.map((_, i) => `#${i + 1}`);
}

/** A map guessed from the header: a known layout when one fits, else column names by meaning. */
export function guessMap(cols: string[]): BankMap {
  const low = cols.map((c) => c.toLowerCase());
  const fits = BANK_PRESETS.find((p) => p.id !== "auto" && p.header !== false && [p.date, p.name, p.amount ?? p.debit].every((c) => c && low.includes(c.toLowerCase())));
  if (fits) { const { id: _i, label: _l, ...map } = fits; return map; }
  const pick = (k: keyof typeof ALIAS) => { const i = low.findIndex((c) => ALIAS[k].includes(c)); return i < 0 ? undefined : cols[i]; };
  const map: BankMap = { date: pick("date"), name: pick("name"), amount: pick("amount"), memo: pick("memo"), cat: pick("cat") };
  if (!map.amount) Object.assign(map, { debit: pick("debit"), credit: pick("credit") });
  if (cols.length && cols[0].startsWith("#")) return { header: false, date: "#1", amount: "#2", name: `#${cols.length}` };
  return map;
}

/** CSV statement → lines. Missing map keys are guessed; a preset id (`preset`) fills the rest. Rows without a date or amount are skipped. */
export function parseBankCsv(text: string, given: BankMap & { preset?: string } = {}): Txn[] {
  const preset = BANK_PRESETS.find((p) => p.id === given.preset && p.id !== "auto");
  const header = (given.header ?? preset?.header) !== false;
  const cols = statementColumns(text, header);
  const clean = Object.fromEntries(Object.entries(given).filter(([, v]) => v !== "" && v != null && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const map: BankMap = { ...guessMap(cols), ...(preset ? (({ id: _i, label: _l, ...m }) => m)(preset) : {}), ...clean };
  const rows = parseCsv(text).slice(cols[0]?.startsWith("#") ? 0 : 1);
  const at = (c?: string) => (c ? (c.startsWith("#") ? Number(c.slice(1)) - 1 : cols.findIndex((x) => x.toLowerCase() === c.toLowerCase())) : -1);
  const [iD, iN, iA, iDb, iCr, iM, iC] = [map.date, map.name, map.amount, map.debit, map.credit, map.memo, map.cat].map(at);
  if (iD < 0 || (iA < 0 && iDb < 0 && iCr < 0)) throw new Error("Pick the date and amount columns");
  const order = !map.dates || map.dates === "auto" ? dateOrder(rows.map((r) => r[iD])) : map.dates;
  const out: Omit<Txn, "ref">[] = [];
  for (const r of rows) {
    const date = parseDate(r[iD], order);
    let amount = iA >= 0 ? parseAmount(r[iA]) : null;
    if (amount === null && (iDb >= 0 || iCr >= 0)) {
      const db = parseAmount(r[iDb]), cr = parseAmount(r[iCr]);
      amount = db === null && cr === null ? null : (cr ?? 0) - Math.abs(db ?? 0);
    }
    if (!date || amount === null) continue;
    const memo = iM >= 0 ? String(r[iM] ?? "").trim() : "";
    out.push({ date, name: String(r[iN] ?? "").trim() || memo || "—", amount: map.flip ? -amount : amount, ...(memo ? { memo } : {}), ...(iC >= 0 && r[iC] ? { cat: r[iC].trim() } : {}) });
  }
  return withRefs(out, "c");
}

/** OFX 1 (SGML, tags may stay open) and OFX 2 (XML); QFX is OFX with an Intuit header. Account numbers are never read. */
export function parseOfx(text: string): Txn[] {
  const tag = (b: string, t: string) => { const m = new RegExp(`<${t}>([^<\\r\\n]*)`, "i").exec(b); return m ? m[1].trim().replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">") : ""; };
  return [...text.matchAll(/<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>|<\/BANKTRANLIST>))/gi)].flatMap(([, b]) => {
    const date = parseDate(tag(b, "DTPOSTED") || tag(b, "DTUSER")), amount = parseAmount(tag(b, "TRNAMT"));
    if (!date || amount === null) return [];
    const name = tag(b, "NAME") || tag(b, "PAYEE") || tag(b, "MEMO") || "—", memo = tag(b, "MEMO");
    return [{ date, name, amount, ...(memo && memo !== name ? { memo } : {}), ref: tag(b, "FITID") ? `o${tag(b, "FITID")}` : `o${hash(b)}` }];
  });
}

/** QIF (Quicken): D date, T/U amount, P payee, M memo, L category, S/$/E split lines, ^ ends a record. */
export function parseQif(text: string): Txn[] {
  type Rec = Record<string, string[]> & { splits?: { cat: string; amount: number; memo?: string }[] };
  const lines = text.split(/\r?\n/), recs: Rec[] = [];
  let cur: Rec = {};
  for (const l of lines) {
    if (!l.trim() || l.startsWith("!")) continue;
    if (l.startsWith("^")) { if (Object.keys(cur).length) recs.push(cur); cur = {}; continue; }
    const c = l[0], v = l.slice(1).trim(), sp = (cur.splits ??= []), last = sp[sp.length - 1];
    if (c === "S") sp.push({ cat: v.split(":")[0], amount: 0 }); // a split: S category, then E memo and $ amount, either order
    else if (c === "E" && last) last.memo = v;
    else if (c === "$" && last) last.amount = parseAmount(v) ?? 0;
    else (cur[c] ??= []).push(v);
  }
  if (Object.keys(cur).length) recs.push(cur);
  const order = dateOrder(recs.map((r) => r.D?.[0]));
  return withRefs(recs.flatMap((r) => {
    const date = parseDate(r.D?.[0], order), amount = parseAmount(r.T?.[0] ?? r.U?.[0]);
    if (!date || amount === null) return [];
    const cat = (r.L?.[0] ?? "").replace(/^\[.*\]$/, "").split(":")[0];
    const splits = r.splits ?? [];
    return [{ date, name: r.P?.[0] || r.M?.[0] || "—", amount, ...(r.M?.[0] ? { memo: r.M[0] } : {}), ...(cat ? { cat } : {}), ...(splits.length ? { splits } : {}) }];
  }), "q");
}

/** Any statement: OFX/QFX, QIF or CSV (with `map`), sorted newest first. */
export function parseStatement(text: string, map: BankMap & { preset?: string } = {}): Txn[] {
  const s = String(text ?? "").replace(/^﻿/, "");
  if (!s.trim()) return [];
  const k = statementKind(s), rows = k === "ofx" ? parseOfx(s) : k === "qif" ? parseQif(s) : parseBankCsv(s, map);
  return rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

const days = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00Z`) - Date.parse(`${b}T00:00Z`)) / 864e5;
type Item = Record<string, unknown>;

/**
 * Marks lines already in `existing`: the same ref, else the same amount (either sign: a budget keeps spending positive) within
 * `within` days (default 3; a hand-typed expense rarely has the bank's date). Each existing item matches one line at most.
 */
export function markDupes<T extends { date: string; amount: number; ref?: string }>(rows: T[], existing: Item[], o: { within?: number; date?: string; amount?: string } = {}): (T & { dup: boolean; dupOf: string })[] {
  const within = o.within ?? 3, dk = o.date ?? "date", ak = o.amount ?? "amount";
  const used = new Set<Item>(), byRef = new Map(existing.filter((e) => e.ref).map((e) => [String(e.ref), e]));
  return rows.map((r) => {
    let hit = r.ref ? byRef.get(r.ref) : undefined;
    if (hit && used.has(hit)) hit = undefined;
    hit ??= existing.find((e) => !used.has(e) && !(e.ref && r.ref && e.ref === r.ref) && Math.abs(Math.abs(Number(e[ak]) || 0) - Math.abs(r.amount)) < 0.005 && typeof e[dk] === "string" && days(String(e[dk]).slice(0, 10), r.date) <= within);
    if (hit) used.add(hit);
    return { ...r, dup: !!hit, dupOf: hit ? String(hit.id ?? "") : "" };
  });
}

export type Rule = { match: string; cat: string; rename?: string };
const TRANSFER = /\b(transfer|xfer|tfr|to savings|from savings|credit card payment|card payment|autopay)\b/i;

/**
 * Picks each line's category: a rule whose `match` is in the payee (longest match wins; it may rename the payee), else the
 * category last used for that payee in `history` (newest by date), else what the file said. Edits teach it: an edited item is
 * history, and apps add a rule when you change a category. kind: transfer / income / expense.
 */
export function categorize<T extends { name: string; amount: number; memo?: string; cat?: string }>(rows: T[], history: Item[] = [], rules: Partial<Rule>[] = [], o: { name?: string; cat?: string; date?: string; cats?: string[] } = {}): (T & { cat: string; kind: string; rule: boolean })[] {
  const nk = o.name ?? "name", ck = o.cat ?? "cat", dk = o.date ?? "date";
  const learnt = new Map<string, { cat: string; date: string }>();
  for (const h of history) {
    const c = Array.isArray(h[ck]) ? (h[ck] as unknown[])[0] : h[ck], k = payee(h[nk]), d = String(h[dk] ?? "");
    if (!k || !c) continue;
    const was = learnt.get(k);
    if (!was || d >= was.date) learnt.set(k, { cat: String(c), date: d });
  }
  const rs = rules.filter((r) => r.match && r.cat).map((r) => ({ ...r, key: payee(r.match) })).filter((r) => r.key).sort((a, b) => b.key.length - a.key.length);
  return rows.map((r) => {
    const k = payee(r.name), rule = rs.find((x) => ` ${k} `.includes(` ${x.key} `) || k.includes(x.key));
    const fromFile = r.cat && (!o.cats || o.cats.includes(r.cat)) ? r.cat : "";
    const cat = rule?.cat ?? learnt.get(k)?.cat ?? learnt.get(payee(rule?.rename))?.cat ?? fromFile ?? "";
    const kind = TRANSFER.test(`${r.name} ${r.memo ?? ""}`) ? "transfer" : r.amount < 0 ? "expense" : "income";
    return { ...r, name: rule?.rename || r.name, cat: String(cat), kind, rule: !!rule };
  });
}

/** `list` with `item` in place of the one whose `by` field matches (payee-normalised for "match"), else added. Keeps ids. */
export function upsert(list: Item[], by: string, item: Item, id: () => string): Item[] {
  const key = (v: unknown) => (by === "match" ? payee(v) : String(v ?? ""));
  const i = list.findIndex((x) => key(x[by]) === key(item[by]));
  return i < 0 ? [...list, { id: id(), ...item }] : list.map((x, j) => (j === i ? { ...x, ...item, id: x.id } : x));
}

const ym = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
/** The last `months` months as chart rows {label, month, value}: sum of `field` per month from `list`, or per key from `series` lists. */
export function monthly(o: { list?: Item[]; series?: Record<string, Item[]>; date?: string; field?: string; months?: number; to?: string; net?: boolean }): Record<string, unknown>[] {
  const n = Math.max(1, Math.min(36, Number(o.months) || 6)), dk = o.date ?? "date", fk = o.field ?? "amount";
  const end = o.to ? new Date(`${o.to.slice(0, 7)}-01T00:00`) : new Date();
  const ms = Array.from({ length: n }, (_, i) => new Date(end.getFullYear(), end.getMonth() - (n - 1 - i), 1));
  const sum = (l: Item[] | undefined, m: string) => Math.round((l ?? []).reduce((s, r) => s + (String(r[dk] ?? "").slice(0, 7) === m ? Math.abs(Number(r[fk]) || 0) : 0), 0) * 100) / 100;
  return ms.map((d) => {
    const m = ym(d), label = d.toLocaleString("en", { month: "short" });
    if (!o.series) return { label, month: m, value: sum(o.list, m) };
    const by = Object.fromEntries(Object.entries(o.series).map(([k, l]) => [k, sum(l, m)])), [a = 0, b = 0] = Object.values(by);
    return { label, month: m, ...by, ...(o.net ? { value: Math.round((a - b) * 100) / 100 } : {}) }; // net: the first series less the second
  });
}

/** Net worth at the end of each of the last `months` months, walked back from today's `worth` by what came in and went out since. */
export function worthTrend(o: { worth: number; income?: Item[]; spent?: Item[]; months?: number; date?: string; field?: string }): Record<string, unknown>[] {
  const rows = monthly({ series: { in: o.income ?? [], out: o.spent ?? [] }, months: o.months, date: o.date, field: o.field });
  let w = Number(o.worth) || 0;
  const out: Record<string, unknown>[] = [];
  for (let i = rows.length - 1; i >= 0; i--) { out.unshift({ label: rows[i].label, month: rows[i].month, value: Math.round(w * 100) / 100 }); w -= Number(rows[i].in) - Number(rows[i].out); }
  return out;
}

/**
 * Goals with a target date: each item gets saved (its own `saved` field, or what `from` holds for it by `match`), left, pct and
 * monthly: what to put aside each month from now to `by` (all of what's left when `by` is this month or past; 0 with no date).
 */
export function targets(o: { list: Item[]; goal?: string; by?: string; saved?: string; from?: Item[]; match?: string; key?: string; today?: string }): Item[] {
  const gk = o.goal ?? "goal", bk = o.by ?? "by", key = o.key ?? "name", now = (o.today ?? new Date().toISOString()).slice(0, 7);
  return o.list.map((it) => {
    const goal = Number(it[gk]) || 0;
    const saved = Math.round((o.from ? o.from.filter((t) => t[o.match ?? "envelope"] === it[key]).reduce((s, t) => s + (Number(t.amount) || 0), 0) : Number(it[o.saved ?? "saved"]) || 0) * 100) / 100;
    const left = Math.max(0, Math.round((goal - saved) * 100) / 100), by = String(it[bk] ?? "").slice(0, 7);
    const months = /^\d{4}-\d{2}$/.test(by) ? Math.max(1, (+by.slice(0, 4) - +now.slice(0, 4)) * 12 + +by.slice(5) - +now.slice(5) + 1) : 0;
    return { ...it, saved, left, pct: goal ? Math.min(100, Math.round((saved / goal) * 100)) : 0, monthly: months ? Math.ceil((left / months) * 100) / 100 : 0 };
  });
}

/**
 * Rollover: what's left in a category each month carries into the next (never below 0: overspending is the month's own).
 * Starts at the first month `spent` has, at most `months` back, with today's `limit` for every month. Adds carry, spent (this
 * month) and available = carry + limit - spent.
 */
export function rollover(o: { list: Item[]; spent: Item[]; key?: string; match?: string; limit?: string; months?: number; today?: string }): Item[] {
  const key = o.key ?? "cat", match = o.match ?? "cat", lk = o.limit ?? "limit", now = (o.today ?? new Date().toISOString()).slice(0, 7);
  const [y, m] = now.split("-").map(Number), back = Math.max(0, Math.min(36, Number(o.months) || 12));
  const first = o.spent.reduce((a, t) => { const d = String(t.date ?? "").slice(0, 7); return /^\d{4}-\d{2}$/.test(d) && d < a ? d : a; }, now);
  const months = Array.from({ length: back }, (_, i) => ym(new Date(y, m - 1 - back + i, 1))).filter((x) => x >= first);
  const sum = (name: unknown, mon: string) => o.spent.reduce((s, t) => s + (t[match] === name && String(t.date ?? "").slice(0, 7) === mon ? Number(t.amount) || 0 : 0), 0);
  return o.list.map((it) => {
    const limit = Number(it[lk]) || 0, carry = Math.round(months.reduce((b, mon) => Math.max(0, b + limit - sum(it[key], mon)), 0) * 100) / 100;
    const spent = Math.round(sum(it[key], now) * 100) / 100;
    return { ...it, carry, spent, available: Math.round((carry + limit - spent) * 100) / 100 };
  });
}

/** Age of money: on average, how many days old the money was when it was spent (first in, first out), over the last `last` spends. */
export function ageOfMoney(o: { income: Item[]; spent: Item[]; last?: number }): number {
  const day = (t: Item) => String(t.date ?? "").slice(0, 10), ok = (t: Item) => /^\d{4}-\d{2}-\d{2}$/.test(day(t)) && Math.abs(Number(t.amount)) > 0;
  const q = o.income.filter(ok).map((t) => ({ d: day(t), left: Math.abs(Number(t.amount)) })).sort((a, b) => (a.d < b.d ? -1 : 1));
  const outs = o.spent.filter(ok).sort((a, b) => (day(a) < day(b) ? -1 : 1)), ages: number[] = [];
  for (const t of outs) {
    let need = Math.abs(Number(t.amount)), age = 0, paid = 0;
    while (need > 0.004 && q.length && q[0].d <= day(t)) {
      const use = Math.min(need, q[0].left);
      age += use * days(q[0].d, day(t)); paid += use; need -= use; q[0].left -= use;
      if (q[0].left <= 0.004) q.shift();
    }
    if (paid) ages.push(age / paid);
  }
  const tail = ages.slice(-(Number(o.last) || 10));
  return tail.length ? Math.round(tail.reduce((a, b) => a + b, 0) / tail.length) : 0;
}
