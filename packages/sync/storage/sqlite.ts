// ADR 0066: SQLite backend (expo-sqlite; large tables). One `docs` table, the doc as JSON; where / order / aggregates run in SQL.
import type { Agg, Doc, Page, Query, Schema, Where } from "../../../spec/v3/storage";
import { Base, isOp } from "./base";

/** The slice of expo-sqlite's SQLiteDatabase used here (openDatabaseAsync(...) satisfies it). */
export type Db = { execAsync(sql: string): Promise<unknown>; runAsync(sql: string, params: unknown[]): Promise<unknown>; getAllAsync<T>(sql: string, params: unknown[]): Promise<T[]> };

const path = (f: string) => {
  if (!/^[\w.]+$/.test(f)) throw new Error(`"${f}" can't be searched on.`);
  return `json_extract(json, '$.${f}')`;
};
const val = (v: unknown) => (typeof v === "boolean" ? +v : typeof v === "object" && v !== null ? JSON.stringify(v) : v);
/** One where entry in SQL. Ranges compare like with like (numbers to numbers, text to text), as the in-memory backends do. */
const term = (k: string, v: unknown, ps: unknown[]): string => {
  const f = path(k);
  if (v === null || v === undefined) return `${f} IS NULL`;
  if (!isOp(v)) return (ps.push(val(v)), typeof v === "object" ? `${f} = json(?)` : `${f} = ?`);
  return Object.entries(v).map(([op, a]) => {
    const ty = typeof a === "number" ? `typeof(${f}) IN ('integer','real')` : `typeof(${f}) = 'text'`, sym = { $lt: "<", $lte: "<=", $gt: ">", $gte: ">=" }[op];
    if (sym) { if (typeof a !== "number" && typeof a !== "string") return "0"; ps.push(a); return `(${ty} AND ${f} ${sym} ?)`; }
    if (op === "$prefix") { if (typeof a !== "string") return "0"; ps.push(a, a); return `(typeof(${f}) = 'text' AND substr(${f}, 1, length(?)) = ?)`; }
    if (op === "$in") { const xs = Array.isArray(a) ? a : []; if (!xs.length) return "0"; ps.push(...xs.map(val)); return `${f} IN (${xs.map(() => "?").join(",")})`; }
    throw new Error(`"${op}" isn't a way to compare.`);
  }).join(" AND ");
};
const cond = (c: string, w?: Where) => {
  const ps: unknown[] = [c];
  const sql = Object.entries(w ?? {}).map(([k, v]) => term(k, v, ps));
  return { where: ["c = ?", ...sql].join(" AND "), ps };
};

class Sqlite extends Base {
  readonly backend = "sqlite" as const;
  constructor(private db: Db) { super(); }
  protected read = async (c: string, id: string) => { const [r] = await this.db.getAllAsync<{ json: string }>("SELECT json FROM docs WHERE c = ? AND id = ?", [c, id]); return r ? (JSON.parse(r.json) as Doc) : undefined; };
  protected write = async (c: string, d: Doc) => void (await this.db.runAsync("INSERT OR REPLACE INTO docs (c, id, json) VALUES (?, ?, ?)", [c, d.id, JSON.stringify(d)]));
  protected remove = async (c: string, id: string) => void (await this.db.runAsync("DELETE FROM docs WHERE c = ? AND id = ?", [c, id]));
  protected all = async (c: string) => (await this.db.getAllAsync<{ json: string }>("SELECT json FROM docs WHERE c = ?", [c])).map((r) => JSON.parse(r.json) as Doc);
  close = async () => {};
  /** A real SQL index per declared index: (collection, field values), so equality and range queries don't scan. */
  async setSchema(s: Schema) {
    await super.setSchema(s);
    for (const ix of this.schema!.indexes) {
      const name = `ix_${ix.collection.replace(/\W/g, "_")}_${ix.fields.join("_").replace(/\W/g, "_")}`;
      await this.db.execAsync(`CREATE INDEX IF NOT EXISTS ${name} ON docs (c, ${ix.fields.map(path).join(", ")})`);
    }
  }
  async query(c: string, q: Query = {}): Promise<Page> {
    const { where, ps } = cond(c, q.where);
    const order = [...(q.orderBy ?? []).map((o) => `${path(o.field)} IS NULL, ${path(o.field)} ${o.dir === "desc" ? "DESC" : "ASC"}`), "id ASC"].join(", ");
    const from = Number(q.cursor ?? 0), n = q.limit === undefined ? -1 : q.limit + 1; // one extra row says whether there is a next page
    const rows = (await this.db.getAllAsync<{ json: string }>(`SELECT json FROM docs WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`, [...ps, n, from])).map((r) => JSON.parse(r.json) as Doc);
    const more = q.limit !== undefined && rows.length > q.limit;
    return { rows: more ? rows.slice(0, q.limit) : rows, ...(more ? { cursor: String(from + q.limit!) } : {}) };
  }
  async aggregate(c: string, w: Where | undefined, a: Agg): Promise<number | Record<string, number>> {
    const { where, ps } = cond(c, w);
    const f = a.field ? path(a.field) : "1", num = `CASE WHEN typeof(${f}) IN ('integer','real') THEN ${f} END`;
    const expr = a.op === "count" ? (a.field ? `COUNT(${num})` : "COUNT(*)") : `COALESCE(${a.op.toUpperCase()}(${num}), 0)`;
    if (!a.groupBy) return Number((await this.db.getAllAsync<{ v: number }>(`SELECT ${expr} AS v FROM docs WHERE ${where}`, ps))[0]?.v ?? 0);
    const rows = await this.db.getAllAsync<{ g: unknown; v: number }>(`SELECT ${path(a.groupBy)} AS g, ${expr} AS v FROM docs WHERE ${where} GROUP BY g`, ps);
    return Object.fromEntries(rows.map((r) => [String(r.g), Number(r.v)]));
  }
}
/** Creates the table if it isn't there. */
export async function sqliteAdapter(db: Db) {
  await db.execAsync("CREATE TABLE IF NOT EXISTS docs (c TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (c, id))");
  return new Sqlite(db);
}
