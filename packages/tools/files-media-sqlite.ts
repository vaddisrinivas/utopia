// SQLite schema and row counts, read with dataSqlite's reader (sql.js; await `sqlReady` before the first call).
import { UserError } from "@utopia/util/say";
import { SqliteDb } from "./dataSqlite";
export { sqlReady } from "./dataSqlite";

export type SchemaRow = { type: string; name: string; table: string; rootpage: number; sql: string };

export function isSqlite(d: Uint8Array) { return d.length >= 100 && new TextDecoder("latin1").decode(d.subarray(0, 16)) === "SQLite format 3\0"; }
const open = (d: Uint8Array) => { if (!isSqlite(d)) throw new UserError("Not a SQLite database"); return new SqliteDb(d); };

/** Tables, indexes, views and triggers from sqlite_master. */
export const sqliteSchema = (d: Uint8Array): SchemaRow[] => open(d).schema.map((s) => ({ type: s.type, name: s.name, table: s.tbl_name, rootpage: s.rootpage, sql: s.sql ?? "" }));

/** Row count of each table. */
export function sqliteCounts(d: Uint8Array) {
  const x = open(d), counts: Record<string, number> = {};
  for (const t of x.schema) if (t.type === "table" && t.rootpage) counts[t.name] = x.count(t.name);
  return { counts, pageSize: x.pageSize, pages: x.pageCount };
}
