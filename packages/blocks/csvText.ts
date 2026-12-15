// CSV text in and out (RFC 4180). Core: CSV import/export uses it; the data tools build on it. Parsing is papaparse.
import Papa from "papaparse";

/** RFC 4180 CSV: quoted fields may hold delimiters, quotes ("") and newlines. Blank lines are skipped. */
export function parseCsv(src: string, d = ","): string[][] {
  const r = Papa.parse<string[]>(String(src ?? ""), { delimiter: d, skipEmptyLines: true });
  if (r.errors.some((e) => e.code === "MissingQuotes")) throw new Error("Unclosed quote at end of CSV");
  return r.data;
}

const needsQuote = (v: string, d: string) => v.includes(d) || /["\r\n]/.test(v) || /^\s|\s$/.test(v);
/** @public used by the tools branch (packages/tools/dataLib), outside this tree */
export const csvCell = (v: unknown, d = ",") => { const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return needsQuote(s, d) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows: unknown[][], d = ",") => rows.map((r) => r.map((v) => csvCell(v, d)).join(d)).join("\n");
