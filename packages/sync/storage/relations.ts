// ADR 0066: relations, joins and the Rich adapter (schema + join) shared by every backend.
import type { Adapter, Doc, JoinPage, Joined, Page, Query, Schema } from "../../../spec/v3/storage";

type Relation = Schema["relations"][number];
export type { Joined, JoinPage };
/** An Adapter that knows its schema (relations, indexes) and can join. */
export type Rich = Adapter & { schema?: Schema; setSchema(s: Schema): Promise<void>; join(collection: string, q: Query | undefined, field: string): Promise<JoinPage> };

const ids = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string");
const CHUNK = 500;

/** Rows of `from` (per q), each with the docs of `to` its relation field names. One `$in` query per 500 ids, so it works across backends. */
export async function joinRows(from: Adapter, to: Adapter, rel: Relation, q?: Query, toCollection = rel.to.split("/").pop()!): Promise<JoinPage> {
  const page: Page = await from.query(rel.from.split("/").pop()!, q);
  const want = [...new Set(page.rows.flatMap((d) => ids(d[rel.field])))], got = new Map<string, Doc>();
  for (let i = 0; i < want.length; i += CHUNK) for (const d of (await to.query(toCollection, { where: { id: { $in: want.slice(i, i + CHUNK) } } })).rows) got.set(d.id, d);
  return { rows: page.rows.map((doc) => ({ doc, to: ids(doc[rel.field]).map((i) => got.get(i)).filter((d): d is Doc => !!d) })), ...(page.cursor ? { cursor: page.cursor } : {}) };
}

const busy = new WeakMap<Adapter, Set<string>>();
/** Before `c/id` goes: docs that point at it are kept, deleted (cascade, through `a.del`) or have the field cleared (null). A cycle stops where it started. */
export async function cascade(a: Adapter, s: Schema, c: string, id: string) {
  const live = busy.get(a) ?? busy.set(a, new Set()).get(a)!, key = `${c}/${id}`;
  if (live.has(key)) return;
  live.add(key);
  try {
    for (const r of s.relations) {
      if (r.to !== c || r.onDelete === "keep") continue;
      for (const d of (await a.query(r.from)).rows) {
        const v = d[r.field];
        if (!(Array.isArray(v) ? v.includes(id) : v === id)) continue;
        if (r.onDelete === "cascade") await a.del(r.from, d.id);
        else {
          const { [r.field]: _gone, ...rest } = d;
          await a.put(r.from, (Array.isArray(v) && v.length > 1 ? { ...rest, [r.field]: v.filter((x) => x !== id) } : rest) as Doc);
        }
      }
    }
  } finally {
    live.delete(key);
  }
}
