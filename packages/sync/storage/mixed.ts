// ADR 0066: mixed per workspace. One Adapter for an app whose collections live on different backends, by Placement
// (workspace, then app, then collection: the most specific one wins). Relations, joins and cascades work across backends.
import { Placement as Placement_, Schema, type Adapter, type Agg, type Backend, type Change, type Doc, type Placement, type Query, type Where } from "../../../spec/v3/storage";
import { cascade, joinRows, type JoinPage, type Rich } from "./relations";

/** Which placement serves (workspace, app, collection): the narrowest match; a later one wins a tie. */
export function place(ps: Placement[], workspace: string, app: string, collection: string): number {
  let best = -1, score = -1;
  ps.forEach((p, i) => {
    if (p.workspace !== workspace || (p.app && p.app !== app) || (p.collection && p.collection !== collection)) return;
    const s = (p.app ? 1 : 0) + (p.collection ? 2 : 0);
    if (s >= score) [best, score] = [i, s];
  });
  return best;
}

class Mixed implements Rich {
  schema?: Schema;
  private subs = new Set<(c: Change) => void>();
  private offs: (() => void)[] = [];
  constructor(private ps: Placement[], private backends: Rich[], private scope: { workspace: string; app: string }) {
    this.offs = backends.map((b) => b.subscribe((c) => this.subs.forEach((f) => f(c))));
  }
  get backend(): Backend { return this.backends[place(this.ps, this.scope.workspace, this.scope.app, "")]?.backend ?? this.backends[0]?.backend ?? "tinybase"; }
  private at = (c: string): Rich => {
    const i = place(this.ps, this.scope.workspace, this.scope.app, c);
    if (i < 0) throw new Error(`Nothing is set up to keep "${c}" here.`);
    return this.backends[i];
  };
  get = async (c: string, id: string) => this.at(c).get(c, id);
  put = async (c: string, d: Doc) => this.at(c).put(c, d);
  async del(c: string, id: string): Promise<void> {
    if (this.schema?.relations.some((r) => r.to === c) && !this.open) return this.tx(() => this.del(c, id));
    if (this.schema) await cascade(this, this.schema, c, id);
    await this.at(c).del(c, id);
  }
  query = async (c: string, q?: Query) => this.at(c).query(c, q);
  aggregate = async (c: string, w: Where | undefined, agg: Agg) => this.at(c).aggregate(c, w, agg);
  private open = false;
  private lock: Promise<unknown> = Promise.resolve();
  /** One at a time, with a transaction open on every backend: a throw puts back what was changed on all of them. `fn` gets a view whose own `tx` just joins this one. */
  tx<T>(fn: (a: Adapter) => Promise<T>): Promise<T> {
    const view = Object.create(this, { tx: { value: <U,>(f: (a: Adapter) => Promise<U>) => f(view) } }) as Adapter;
    const go = async () => {
      this.open = true;
      try {
        const nest = (i: number): Promise<T> => (i < this.backends.length ? this.backends[i].tx(() => nest(i + 1)) : fn(view));
        return await nest(0);
      } finally {
        this.open = false;
      }
    };
    const p = this.lock.then(go, go);
    this.lock = p.catch(() => undefined);
    return p;
  }
  async setSchema(s: Schema) {
    this.schema = Schema.parse(s);
    // Relations are applied here (they may cross backends); each backend only gets the indexes of its own collections.
    await Promise.all(this.backends.map((b, i) => b.setSchema({ ...this.schema!, relations: [], indexes: this.schema!.indexes.filter((x) => place(this.ps, this.scope.workspace, this.scope.app, x.collection) === i) })));
  }
  join(c: string, q: Query | undefined, field: string): Promise<JoinPage> {
    const rel = this.schema?.relations.find((r) => r.from === c && r.field === field);
    if (!rel) return Promise.reject(new Error(`"${field}" isn't linked to anything.`));
    if (rel.to.includes("/")) return Promise.reject(new Error("That link goes to another app: ask through a shared connection."));
    return joinRows(this.at(c), this.at(rel.to), rel, q, rel.to);
  }
  subscribe(fn: (c: Change) => void) {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  }
  private files = () => this.backends.filter((b) => b.writeFile);
  writeFile = async (bytes: Uint8Array) => {
    const f = this.files()[0];
    if (!f) throw new Error("Nothing here keeps files.");
    return f.writeFile!(bytes);
  };
  readFile = async (ref: string, range?: [number, number]) => {
    for (const f of this.files()) try { return await f.readFile!(ref, range); } catch { /* try the next */ }
    throw new Error("That file isn't here.");
  };
  async close() {
    this.offs.forEach((o) => o());
    await Promise.all(this.backends.map((b) => b.close()));
  }
}

/** Opens one backend per placement of this workspace/app (`make` builds it, e.g. SQLite for big tables, remote for a runner) and routes by collection. */
export async function mixedAdapter(placements: Placement[], make: (p: Placement) => Rich | Promise<Rich>, scope: { workspace: string; app: string }): Promise<Rich> {
  const ps = placements.map((p) => Placement_.parse(p));
  const used = ps.filter((p) => p.workspace === scope.workspace && (!p.app || p.app === scope.app));
  const backends = await Promise.all(used.map((p) => make(p)));
  return new Mixed(used, backends, scope);
}

