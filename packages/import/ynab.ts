// YNAB register export (CSV) → transaction rows. Pure. Handles both the classic (Outflow/Inflow) and the newer (Amount) layouts.
import { parseCsvRows } from "@utopia/runtime/formats/csv";
import type { ImportRow } from ".";
import { decimalText } from "@utopia/util/decimal";

const num = (v: unknown) => Number(decimalText(String(v ?? "").replace(/[^\d.,-]/g, ""))) || 0;

/** One row per transaction: name (payee), amount (inflow positive, outflow negative), date, category, notes (memo), account. */
export function parseYnab(text: string): ImportRow[] {
  return parseCsvRows(text.replace(/^﻿/, "")).filter((r) => r.Date).map((r) => {
    const row: ImportRow = { name: String(r.Payee ?? r["Payee Name"] ?? ""), date: r.Date, amount: r.Amount != null ? num(r.Amount) : num(r.Inflow) - num(r.Outflow), $raw: r };
    const cat = r.Category ?? r["Category Group/Category"];
    if (cat) row.category = cat;
    if (r.Memo) row.notes = r.Memo;
    if (r.Account) row.account = r.Account;
    return row;
  });
}
