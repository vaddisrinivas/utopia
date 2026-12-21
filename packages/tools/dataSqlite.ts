// SQLite through sql.js (SQLite compiled to WebAssembly, inlined in the bundle): open a database, read its
// schema, dump it, check it, and write new single-table databases (CSV/JSON → SQLite).
import { UserError } from "@utopia/util/say";
import initInline from "sql.js/dist/sql-asm.js";
import type initSqlJs from "sql.js";
import type { Database, SqlJsStatic, SqlValue as V } from "sql.js";
import { sqlId } from "./dataLib";

export type SqlValue = V;
export type SchemaRow = { type: string; name: string; tbl_name: string; rootpage: number; sql: string | null };

/** The engine loads asynchronously; await this before the first SqliteDb (tools do). */
const init = initInline as typeof initSqlJs;
let SQL: SqlJsStatic | undefined;
export const sqlReady = init().then((s) => (SQL = s));
const engine = () => { if (!SQL) throw new UserError("The SQLite engine is still loading; try again in a moment"); return SQL; };
const closer = new FinalizationRegistry<Database>((d) => d.close());
const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;

export class SqliteDb {
  readonly db: Database; readonly schema: SchemaRow[]; readonly pageSize: number; readonly pageCount: number;
  constructor(b: Uint8Array) {
    if (b.length < 100 || new TextDecoder().decode(b.subarray(0, 15)) !== "SQLite format 3") throw new UserError("Not a SQLite 3 database");
    this.db = new (engine().Database)(b);
    closer.register(this, this.db);
    this.db.run("PRAGMA query_only = 1");
    this.schema = this.all("SELECT type, name, tbl_name, rootpage, sql FROM sqlite_master") as SchemaRow[];
    this.pageSize = Number(Object.values(this.all("PRAGMA page_size")[0])[0]);
    this.pageCount = Number(Object.values(this.all("PRAGMA page_count")[0])[0]);
  }
  all(sql: string): Record<string, SqlValue>[] {
    const s = this.db.prepare(sql), out: Record<string, SqlValue>[] = [];
    try { while (s.step()) out.push(s.getAsObject()); } finally { s.free(); }
    return out;
  }
  tables() { return this.schema.filter((s) => s.type === "table"); }
  table(name: string) {
    const t = this.schema.find((s) => s.type === "table" && s.name.toLowerCase() === String(name ?? "").trim().replace(/^["[`]|["\]`]$/g, "").toLowerCase());
    if (!t) throw new UserError("{m}", { m: `No table "${name}". Tables: ${this.tables().map((x) => x.name).join(", ") || "(none)"}` });
    return t;
  }
  /** Rows of a table as column→value objects. */
  tableRows(name: string) { const t = this.table(name); return t.rootpage ? this.all(`SELECT * FROM ${qid(t.name)}`) : []; }
  count(name: string) { const t = this.table(name); return t.rootpage ? Number(this.all(`SELECT count(*) AS n FROM ${qid(t.name)}`)[0].n) : 0; }
}

/** `.dump`-style SQL for the whole database. */
export function dumpSql(db: SqliteDb): string {
  const out = ["PRAGMA foreign_keys=OFF;", "BEGIN TRANSACTION;"];
  const inserts = (name: string, into: string) => {
    const cols = db.all(`PRAGMA table_info(${qid(name)})`).map((c) => qid(String(c.name)));
    for (const r of db.all(`SELECT ${cols.map((c) => `quote(${c})`).join("||','||")} AS v FROM ${qid(name)}`)) out.push(`INSERT INTO ${into} VALUES(${r.v});`);
  };
  for (const t of db.tables()) {
    if (t.name === "sqlite_sequence") { out.push("DELETE FROM sqlite_sequence;"); inserts(t.name, t.name); }
    if (t.name.startsWith("sqlite_")) continue;
    out.push(`${t.sql};`);
    if (t.rootpage) inserts(t.name, sqlId(t.name));
  }
  for (const s of db.schema.filter((x) => x.type !== "table" && x.sql).sort((a, b) => b.type.localeCompare(a.type))) out.push(`${s.sql};`);
  return [...out, "COMMIT;"].join("\n");
}

/** PRAGMA integrity_check over the file. Returns ["ok"] when sound. */
export function integrity(bytes: Uint8Array): string[] {
  try { return new SqliteDb(bytes).all("PRAGMA integrity_check").map((r) => String(Object.values(r)[0])); } catch (e) { return [(e as Error).message]; }
}

export const createSql = (name: string, cols: { name: string; type: string }[]) => `CREATE TABLE ${sqlId(name)} (${cols.map((c) => `${sqlId(c.name)} ${c.type}`).join(", ")});`;

/** A new single-table database file. */
export function writeSqlite(table: string, cols: { name: string; type: string }[], rows: SqlValue[][]): Uint8Array {
  const db = new (engine().Database)();
  try {
    db.run(createSql(table, cols));
    db.run("BEGIN");
    const s = db.prepare(`INSERT INTO ${sqlId(table)} VALUES (${cols.map(() => "?").join(",")})`);
    for (const r of rows) s.run(r);
    s.free();
    db.run("COMMIT");
    return db.export();
  } finally { db.close(); }
}
