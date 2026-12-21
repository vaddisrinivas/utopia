// Plain CSV → rows keyed by the header line. Pure. Reuses the RFC-4180 reader the rest of the app uses.
import { parseCsv } from "@utopia/blocks/csvText";
import type { ImportRow } from "./formats";

/** First row is column names; each later row becomes an object. Empty cells are dropped so unset fields stay unset. A column named id or externalId is the source's own key for the row. */
export function parseCsvRows(text: string): ImportRow[] {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  const cols = head.map((h) => h.trim()).map((h) => (/^(external ?id|id)$/i.test(h) ? "externalId" : h)); // a column of the source's own keys: see itemId
  return rows.map((r) => Object.fromEntries(cols.flatMap((c, i) => (c && (r[i] ?? "") !== "" ? [[c, r[i]]] : []))));
}
