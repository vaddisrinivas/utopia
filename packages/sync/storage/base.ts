// ADR 0066: what every backend shares: subscribe, tx (all or nothing, by undo log), and get/where/order/aggregate over rows.
import { Schema, type Adapter, type Agg, type Backend, type Change, type Doc, type Page, type Query, type Where } from "../../../spec/v3/storage";
import { cascade, joinRows, type JoinPage, type Rich } from "./relations";

export const same = (a: unknown, b: unknown) => (typeof a === "object" || typeof b === "object" ? JSON.stringify(a) === JSON.stringify(b) : a === b);
/** Comparison operators in a where value: `{ $lt: 5 }`, `{ $gte, $lte, $gt }`, `{ $in: [..] }`, `{ $prefix: "ab" }`. Anything else is plain equality. */
export const isOp = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => k.startsWith("$"));
const kind = (x: unknown) => (typeof x === "number" || typeof x === "string" ? typeof x : "");
const test = (x: unknown, op: string, v: unknown): boolean => {
  const ok = kind(x) !== "" && kind(x) === kind(v); // numbers against numbers, text against text; a missing value never matches
  switch (op) {
    case "$lt": return ok && (x as number) < (v as number);
    case "$lte": return ok && (x as number) <= (v as number);
    case "$gt": return ok && (x as number) > (v as number);
    case "$gte": return ok && (x as number) >= (v as number);
    case "$prefix": return typeof x === "string" && typeof v === "string" && x.startsWith(v);
    case "$in": return Array.isArray(v) && v.some((y) => same(x, y));
    default: throw new Error(`"${op}" isn't a way to compare.`);
  }
};
export const matches = (d: Doc, w?: Where) => !w || Object.entries(w).every(([k, v]) => (isOp(v) ? Object.entries(v).every(([op, a]) => test(d[k], op, a)) : same(d[k], v)));
const none = (x: unknown) => x === undefined || x === null;
/** Missing values sort last, whichever way. */
const cmp = (a: unknown, b: unknown, dir: number) => (a === b ? 0 : none(a) ? 1 : none(b) ? -1 : ((a as number) < (b as number) ? -1 : 1) * dir);

/** where / orderBy / limit / cursor (an offset) over rows already in memory. */
export function run(rows: Doc[], q: Query = {}): Page {
  let r = rows.filter((d) => matches(d, q.where));
  if (q.orderBy?.length) r = r.sort((a, b) => { for (const o of q.orderBy!) { const c = cmp(a[o.field], b[o.field], o.dir === "desc" ? -1 : 1); if (c) return c; } return 0; });
  else r = r.sort((a, b) => cmp(a.id, b.id, 1));
  const from = Number(q.cursor ?? 0), to = q.limit === undefined ? r.length : from + q.limit;
  return { rows: r.slice(from, to), ...(to < r.length ? { cursor: String(to) } : {}) };
}

export function total(rows: Doc[], agg: Agg): number {
  const v = agg.op === "count" && !agg.field ? rows.map(() => 1) : rows.map((d) => d[agg.field ?? ""]).filter((x): x is number => typeof x === "number");
  if (agg.op === "count") return v.length;
  if (!v.length) return 0;
  return agg.op === "sum" ? v.reduce((a, b) => a + b, 0) : agg.op === "avg" ? v.reduce((a, b) => a + b, 0) / v.length : agg.op === "min" ? Math.min(...v) : Math.max(...v);
}

export abstract class Base implements Rich {
  abstract readonly backend: Backend;
  protected abstract read: (c: string, id: string) => Promise<Doc | undefined>;
  protected abstract write: (c: string, d: Doc) => Promise<void>;
  protected abstract remove: (c: string, id: string) => Promise<void>;
  protected abstract all: (c: string) => Promise<Doc[]>;
  abstract close: () => Promise<void>;
  private subs = new Set<(c: Change) => void>();
  private undo?: (() => Promise<void>)[];
  schema?: Schema;
  /** Relations (onDelete) are applied here; a remote backend leaves that to its server. */
  protected cascades = true;
  private lock: Promise<unknown> = Promise.resolve();
  private emit = (c: Change) => this.subs.forEach((f) => f(c));

  get = (c: string, id: string) => this.read(c, id);
  async put(c: string, doc: Doc) {
    if (typeof doc?.id !== "string" || !doc.id) throw new Error("A saved item needs an id.");
    await this.unique(c, doc);
    const was = this.undo && (await this.read(c, doc.id));
    await this.write(c, doc);
    this.undo?.push(() => (was ? this.write(c, was) : this.remove(c, doc.id)));
    this.emit({ collection: c, id: doc.id, kind: "put" });
  }
  async del(c: string, id: string): Promise<void> {
    if (this.cascades && this.schema?.relations.some((r) => r.to === c) && !this.undo) return this.tx(() => this.del(c, id)); // one all-or-nothing step
    if (this.cascades && this.schema) await cascade(this, this.schema, c, id);
    const was = this.undo && (await this.read(c, id));
    await this.remove(c, id);
    if (was) this.undo?.push(() => this.write(c, was));
    this.emit({ collection: c, id, kind: "del" });
  }
  /** A unique index refuses a second doc with the same values. */
  private async unique(c: string, doc: Doc) {
    for (const ix of this.schema?.indexes ?? []) {
      if (!ix.unique || ix.collection !== c || ix.fields.some((f) => doc[f] === undefined || doc[f] === null)) continue;
      const hit = (await this.query(c, { where: Object.fromEntries(ix.fields.map((f) => [f, doc[f]])), limit: 2 })).rows.find((d) => d.id !== doc.id);
      if (hit) throw new Error(`Another item already has this ${ix.fields.join(" and ")}.`);
    }
  }
  /** Declares relations and indexes (idempotent). Backends add what they can: SQLite builds real indexes. */
  async setSchema(s: Schema) {
    this.schema = Schema.parse(s);
  }
  /** Each row with the docs its relation field points to, in the same collection space (see cross.ts for another app's). */
  join(c: string, q: Query | undefined, field: string): Promise<JoinPage> {
    const rel = this.schema?.relations.find((r) => r.from === c && r.field === field);
    if (!rel) return Promise.reject(new Error(`"${field}" isn't linked to anything.`));
    if (rel.to.includes("/")) return Promise.reject(new Error("That link goes to another app: ask through a shared connection."));
    return joinRows(this, this, rel, q);
  }
  async query(c: string, q?: Query): Promise<Page> {
    return run(await this.all(c), q);
  }
  async aggregate(c: string, w: Where | undefined, agg: Agg): Promise<number | Record<string, number>> {
    const rows = (await this.all(c)).filter((d) => matches(d, w));
    if (!agg.groupBy) return total(rows, agg);
    const g = new Map<string, Doc[]>();
    rows.forEach((d) => g.set(String(d[agg.groupBy!]), [...(g.get(String(d[agg.groupBy!])) ?? []), d]));
    return Object.fromEntries([...g].map(([k, v]) => [k, total(v, agg)]));
  }
  /** One at a time; a throw puts every touched doc back as it was. */
  tx<T>(fn: (a: Adapter) => Promise<T>): Promise<T> {
    if (this.undo) return fn(this); // nested: part of the outer one
    const go = async () => {
      const log: (() => Promise<void>)[] = (this.undo = []);
      try {
        return await fn(this);
      } catch (e) {
        for (const u of log.reverse()) await u();
        throw e;
      } finally {
        this.undo = undefined;
      }
    };
    const p = this.lock.then(go, go);
    this.lock = p.catch(() => undefined);
    return p;
  }
  subscribe(fn: (c: Change) => void) {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  }
}
