// YNAB register export (CSV) → transaction rows. Pure. Handles both the classic (Outflow/Inflow) and the newer (Amount) layouts.
import { parseCsvRows } from "@utopia/runtime/formats/csv";
import type { ImportRow } from ".";
import { decimalMark, parseNumber } from "@utopia/util/decimal";

/** One row per transaction: name (payee), amount (inflow positive, outflow negative), date, category, notes (memo), account. An amount that cannot be read stays as the file wrote it. */
export function parseYnab(text: string, locale?: string): ImportRow[] {
  const rows = parseCsvRows(text.replace(/^\uFEFF/, "")).filter((r) => r.Date);
  const decimal = decimalMark(rows.flatMap((r) => [r.Amount, r.Inflow, r.Outflow])); // one file is read one way
  return rows.map((r) => {
    const wrote = [r.Amount, ...(r.Amount != null ? [] : [r.Inflow, r.Outflow])].map((v) => String(v ?? "").trim());
    const read = wrote.map((v) => (v ? parseNumber(v, { money: true, decimal, locale }) : 0));
    const amount = read.includes(null) ? wrote.filter(Boolean).join(" / ") : r.Amount != null ? read[0]! : Math.round((read[1]! - read[2]!) * 1e9) / 1e9;
    const row: ImportRow = { name: String(r.Payee ?? r["Payee Name"] ?? ""), date: r.Date, amount, ...(read.includes(null) ? { $unread: ["amount"] } : {}), $raw: r };
    const cat = r.Category ?? r["Category Group/Category"];
    if (cat) row.category = cat;
    if (r.Memo) row.notes = r.Memo;
    if (r.Account) row.account = r.Account;
    return row;
  });
}
