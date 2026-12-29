// Plain CSV → rows keyed by the header line. Pure. Reuses the RFC-4180 reader the rest of the app uses.
import { parseCsv } from "@utopia/blocks/csvText";
import type { ImportRow } from "./formats";

/** The text without what stands in quotes. */
export const bare = (text: string) => text.replace(/"(?:[^"]|"")*"/g, "x");
/** What parts the cells: the one of , ; and tab the header line has most of. */
export const markOf = (text: string) => { const head = bare(text.trimStart()).split("\n", 1)[0]; return [",", ";", "\t"].reduce((a, b) => (head.split(b).length > head.split(a).length ? b : a)); };

/** The table in a CSV text: its own mark parts the cells; Excel's first line "sep=;" is no row. */
export const readTable = (text: string) => parseCsv(text.replace(/^\ufeff?sep=[^\n]*\n/i, ""), markOf(text));
/** First row is column names; each later row becomes an object. Empty cells are dropped so unset fields stay unset. A column named id or externalId is the source's own key for the row. */
export function parseCsvRows(text: string): ImportRow[] {
  const [head, ...rows] = readTable(text), used = new Set<string>();
  if (!head) return [];
  const cols = head.map((h) => h.trim()).map((h) => (/^(external ?id|id)$/i.test(h) ? "externalId" : h)) // a column of the source's own keys: see itemId
    .map((h) => { let c = h; for (let n = 2; h && used.has(c); n++) c = `${h} ${n}`; used.add(c); return c; }); // two columns of one name both stay
  return rows.map((r) => Object.fromEntries(cols.flatMap((c, i) => (c && (r[i] ?? "") !== "" ? [[c, r[i]]] : []))));
}
