// ADR 0066: one on-device index across all apps. Docs hash to one of N minisearch shards (N=1 on desktop, several on phones so each
// stays ~10-30k docs); shards are persisted and loaded lazily on first query/write; a query fans out to the shards and merges by score.
import MiniSearch from "minisearch";
import type { Adapter, Change, Doc, Search, SearchHit } from "../../spec/v3/storage";
import { cosine, hashEmbedder, type Embedder } from "./embed";
export { hashEmbedder, type Embedder } from "./embed";

/** Where shards live (kv, files, sqlite blob...). Values are strings. */
export interface Persist { get(key: string): Promise<string | undefined>; set(key: string, v: string): Promise<void>; del?(key: string): Promise<void> }
export const memoryPersist = (m = new Map<string, string>()): Persist & { m: Map<string, string> } => ({ m, get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k) });

export type Options = {
  shards?: number; // 1 on desktop; ceil(expected / 30k) on phones
  persist?: Persist;
  prefix?: string; // persist key prefix
  embedder?: Embedder;
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const SEP = "\u0000";
const text = (doc: Doc, fields: string[]) => fields.map((f) => doc[f]).filter((v) => typeof v === "string" || typeof v === "number").map(String);
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const mk = () => new MiniSearch<{ k: string; t: string; b: string }>({ idField: "k", fields: ["t", "b"], processTerm: (t) => fold(t), searchOptions: { prefix: true, boost: { t: 2 } } });

const b64 = (u: Int8Array) => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...new Uint8Array(u.buffer, u.byteOffset + i, Math.min(8192, u.length - i))); return btoa(s); };
const unb64 = (s: string) => { const r = atob(s), u = new Int8Array(r.length); for (let i = 0; i < r.length; i++) u[i] = r.charCodeAt(i); return u; };

type Shard = { ms: MiniSearch<{ k: string; t: string; b: string }>; vec: Map<string, Int8Array>; dirty: boolean };

export class ShardedSearch implements Search {
  private shards: (Shard | Promise<Shard> | undefined)[];
  private n: number; private persist?: Persist; private prefix: string; private emb: Embedder;
  constructor(o: Options = {}) { this.n = Math.max(1, o.shards ?? 1); this.shards = new Array(this.n); this.persist = o.persist; this.prefix = o.prefix ?? "search/"; this.emb = o.embedder ?? hashEmbedder; }

  /** How many shards are in memory (lazy loading is observable). */
  get loaded() { return this.shards.filter((s) => s && !(s instanceof Promise)).length; }
  private slot = (k: string) => hash(k) % this.n;

  private shard(i: number): Promise<Shard> | Shard {
    const cur = this.shards[i];
    if (cur) return cur;
    const p = (async () => {
      const raw = await this.persist?.get(`${this.prefix}${i}`);
      if (raw) {
        try {
          const j = JSON.parse(raw) as { ms: string; emb: string; keys: string[]; vec: string };
          if (j.emb === this.emb.id) {
            const flat = unb64(j.vec), d = this.emb.dim, vec = new Map<string, Int8Array>();
            j.keys.forEach((k, x) => vec.set(k, flat.subarray(x * d, (x + 1) * d)));
            return { ms: MiniSearch.loadJSON(j.ms, { idField: "k", fields: ["t", "b"], processTerm: (t: string) => fold(t), searchOptions: { prefix: true, boost: { t: 2 } } }) as Shard["ms"], vec, dirty: false };
          }
        } catch { /* corrupt shard: start empty, the next build refills it */ }
      }
      return { ms: mk(), vec: new Map(), dirty: false } as Shard;
    })().then((s) => (this.shards[i] = s));
    this.shards[i] = p;
    return p;
  }

  async index(collection: string, doc: Doc, fields: string[]): Promise<void> {
    const k = collection + SEP + doc.id, s = await this.shard(this.slot(k)), v = text(doc, fields);
    const rec = { k, t: v[0] ?? "", b: v.slice(1).join(" ") };
    if (s.ms.has(k)) s.ms.replace(rec); else s.ms.add(rec);
    s.vec.set(k, await this.emb.embed(v.join(" ")));
    s.dirty = true;
  }

  async remove(collection: string, id: string): Promise<void> {
    const k = collection + SEP + id, s = await this.shard(this.slot(k));
    if (s.ms.has(k)) { s.ms.discard(k); s.vec.delete(k); s.dirty = true; }
  }

  async query(q: string, opts: { collections?: string[]; limit?: number; fuzzy?: boolean; semantic?: boolean } = {}): Promise<SearchHit[]> {
    const limit = opts.limit ?? 20, cols = opts.collections && new Set(opts.collections), needle = fold(q.trim());
    if (!needle) return [];
    const shards = await Promise.all(Array.from({ length: this.n }, (_, i) => this.shard(i)));
    const filter = cols ? (r: { id: string }) => cols.has(r.id.slice(0, r.id.indexOf(SEP))) : undefined;
    const hits = new Map<string, number>();
    for (const s of shards) for (const r of s.ms.search(needle, { prefix: true, fuzzy: opts.fuzzy === false ? false : 0.2, filter: filter as never }).slice(0, limit * 2)) hits.set(r.id, r.score);
    let out = [...hits];
    if (opts.semantic) {
      const qv = await this.emb.embed(needle), sem = new Map<string, number>();
      for (const s of shards) for (const [k, v] of s.vec) { if (cols && !cols.has(k.slice(0, k.indexOf(SEP)))) continue; const c = cosine(qv, v); if (c > 0.3) sem.set(k, c); }
      const top = [...sem].sort((a, b) => b[1] - a[1]).slice(0, limit * 2), mx = Math.max(1e-9, ...out.map((x) => x[1]));
      const all = new Map<string, number>(out.map(([k, sc]) => [k, 0.7 * (sc / mx)]));
      for (const [k, c] of top) all.set(k, (all.get(k) ?? 0) + 0.3 * c);
      out = [...all];
    }
    return out.sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k, score]) => { const x = k.indexOf(SEP); return { collection: k.slice(0, x), id: k.slice(x + 1), score }; });
  }

  /** Write dirty loaded shards to `persist`. Call after a batch, on idle, or on app background. */
  async flush(): Promise<number> {
    if (!this.persist) return 0;
    let n = 0;
    for (let i = 0; i < this.n; i++) {
      const s = this.shards[i];
      if (!s || s instanceof Promise || !s.dirty) continue;
      const keys = [...s.vec.keys()], flat = new Int8Array(keys.length * this.emb.dim);
      keys.forEach((k, x) => flat.set(s.vec.get(k)!, x * this.emb.dim));
      await this.persist.set(`${this.prefix}${i}`, JSON.stringify({ ms: JSON.stringify(s.ms), emb: this.emb.id, keys, vec: b64(flat) }));
      s.dirty = false; n++;
    }
    return n;
  }

  /** Drop in-memory shards (they reload lazily). Flush first to keep changes. */
  unload() { this.shards = new Array(this.n); }
}

/** Keep `search` current from an adapter's change events (L09 subscribe); `fieldsOf` says which fields of a collection are searchable. Returns unsubscribe. */
export function follow(search: Search, adapter: Adapter, fieldsOf: (collection: string) => string[] | undefined, prefix = ""): () => void {
  let chain = Promise.resolve();
  return adapter.subscribe((c: Change) => {
    const f = fieldsOf(c.collection);
    if (!f) return;
    chain = chain.then(async () => {
      if (c.kind === "del") return search.remove(prefix + c.collection, c.id);
      const d = await adapter.get(c.collection, c.id);
      if (d) await search.index(prefix + c.collection, d, f); else await search.remove(prefix + c.collection, c.id);
    }).catch(() => undefined);
  });
}

/** Index every doc of a collection (first run); pages through `query` so a phone never holds it all. Yields to the event loop between pages. */
export async function backfill(search: Search, adapter: Adapter, collection: string, fields: string[], prefix = "", page = 500): Promise<number> {
  let cursor: string | undefined, n = 0;
  do {
    const r = await adapter.query(collection, { limit: page, cursor });
    for (const d of r.rows) { await search.index(prefix + collection, d, fields); n++; }
    cursor = r.cursor;
    await new Promise((res) => setTimeout(res, 0));
  } while (cursor);
  return n;
}
