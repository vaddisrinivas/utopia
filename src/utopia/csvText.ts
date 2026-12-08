// CSV text in and out (RFC 4180). Core: CSV import/export uses it; the data tools build on it.

/** RFC 4180 CSV: quoted fields may hold delimiters, quotes ("") and newlines. Blank lines are skipped. */
export function parseCsv(src: string, d = ","): string[][] {
  const s = String(src ?? "").replace(/^﻿/, ""), out: string[][] = [];
  let row: string[] = [], f = "", i = 0, q = false, quoted = false, quotedRow = false;
  const end = () => { row.push(f); f = ""; quoted = false; };
  const line = () => { end(); if (row.length > 1 || row[0] !== "" || quotedRow) out.push(row); row = []; quotedRow = false; };
  while (i < s.length) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
      f += c; i++; continue;
    }
    if (c === '"' && f === "" && !quoted) { q = quoted = quotedRow = true; i++; continue; }
    if (s.startsWith(d, i)) { end(); i += d.length; continue; }
    if (c === "\r" || c === "\n") { line(); i += c === "\r" && s[i + 1] === "\n" ? 2 : 1; continue; }
    f += c; i++;
  }
  if (q) throw new Error("Unclosed quote at end of CSV");
  if (f !== "" || row.length || quoted) line();
  return out;
}

const needsQuote = (v: string, d: string) => v.includes(d) || /["\r\n]/.test(v) || /^\s|\s$/.test(v);
export const csvCell = (v: unknown, d = ",") => { const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return needsQuote(s, d) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows: unknown[][], d = ",") => rows.map((r) => r.map((v) => csvCell(v, d)).join(d)).join("\n");
