// ADR 0066: one on-device index across all apps, in memory: a minisearch index for words and misspellings, vectors for near spellings.
import { fold } from "@utopia/util/text";
import MiniSearch from "minisearch";
import type { Doc, Search, SearchHit } from "../../spec/v3/storage";
import { cosine, hashEmbedder } from "./embed";
export { hashEmbedder } from "./embed";

const SEP = "\u0000";
const text = (doc: Doc, fields: string[]) => fields.map((f) => doc[f]).filter((v) => typeof v === "string" || typeof v === "number").map(String);
const mk = () => new MiniSearch<{ k: string; t: string; b: string }>({ idField: "k", fields: ["t", "b"], processTerm: (t) => fold(t), searchOptions: { prefix: true, boost: { t: 2 } } });

export class ShardedSearch implements Search {
  private ms = mk(); private vec = new Map<string, Int8Array>();

  async index(collection: string, doc: Doc, fields: string[]): Promise<void> {
    const k = collection + SEP + doc.id, v = text(doc, fields);
    const rec = { k, t: v[0] ?? "", b: v.slice(1).join(" ") };
    if (this.ms.has(k)) this.ms.replace(rec); else this.ms.add(rec);
    this.vec.set(k, hashEmbedder.embed(v.join(" ")));
  }

  async remove(collection: string, id: string): Promise<void> {
    const k = collection + SEP + id;
    if (this.ms.has(k)) { this.ms.discard(k); this.vec.delete(k); }
  }

  async query(q: string, opts: { collections?: string[]; limit?: number; fuzzy?: boolean; semantic?: boolean } = {}): Promise<SearchHit[]> {
    const limit = opts.limit ?? 20, cols = opts.collections && new Set(opts.collections), needle = fold(q.trim());
    if (!needle) return [];
    const filter = cols ? (r: { id: string }) => cols.has(r.id.slice(0, r.id.indexOf(SEP))) : undefined;
    const hits = new Map<string, number>();
    for (const r of this.ms.search(needle, { prefix: true, fuzzy: opts.fuzzy === false ? false : 0.2, filter: filter as never }).slice(0, limit * 2)) hits.set(r.id, r.score);
    let out = [...hits];
    if (opts.semantic) {
      const qv = hashEmbedder.embed(needle), sem = new Map<string, number>();
      for (const [k, v] of this.vec) { if (cols && !cols.has(k.slice(0, k.indexOf(SEP)))) continue; const c = cosine(qv, v); if (c > 0.3) sem.set(k, c); }
      const top = [...sem].sort((a, b) => b[1] - a[1]).slice(0, limit * 2), mx = Math.max(1e-9, ...out.map((x) => x[1]));
      const all = new Map<string, number>(out.map(([k, sc]) => [k, 0.7 * (sc / mx)]));
      for (const [k, c] of top) all.set(k, (all.get(k) ?? 0) + 0.3 * c);
      out = [...all];
    }
    return out.sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k, score]) => { const x = k.indexOf(SEP); return { collection: k.slice(0, x), id: k.slice(x + 1), score }; });
  }

  /** Forget everything. */
  unload() { this.ms = mk(); this.vec = new Map(); }
}
