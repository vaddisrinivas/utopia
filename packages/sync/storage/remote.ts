// ADR 0066: remote backend. Same Adapter, served by another device or a runner over the relay: one JSON request, one JSON reply.
// Local-first: every write lands in a local cache first and goes out when it can; offline, writes queue (in order) and `flush()` sends them.
import { b64, unb64 } from "@utopia/blocks/base64";
import type { Adapter, Agg, Doc, Page, Query, Schema, Where } from "../../../spec/v3/storage";
import { Base } from "./base";
import type { Rich } from "./relations";
import { tinybaseAdapter } from "./tinybase";

export type Req = { op: "get" | "put" | "del" | "query" | "aggregate" | "schema" | "writeFile" | "readFile"; c?: string; id?: string; doc?: Doc; q?: unknown; agg?: Agg; schema?: Schema; bytes?: string; ref?: string; range?: [number, number] };
export type Res = { ok: unknown } | { error: string };
/** Carries one request to the other side. A throw means "couldn't reach it" (queued); a `{error}` reply means it was reached and said no. */
export type Transport = (req: Req) => Promise<Res>;

/** The other side: answers requests from any Adapter. Wire it to wherever the relay delivers requests; `token` is checked if set. */
export function serveAdapter(a: Rich, token?: string) {
  return async (req: Req & { token?: string }): Promise<Res> => {
    try {
      if (token && req.token !== token) return { error: "That device isn't allowed to use this storage." };
      switch (req.op) {
        case "get": return { ok: (await a.get(req.c!, req.id!)) ?? null };
        case "put": return (await a.put(req.c!, req.doc!), { ok: true });
        case "del": return (await a.del(req.c!, req.id!), { ok: true });
        case "query": return { ok: await a.query(req.c!, req.q as Query | undefined) };
        case "aggregate": return { ok: await a.aggregate(req.c!, (req.q as Where | undefined) ?? undefined, req.agg!) };
        case "schema": return (await a.setSchema(req.schema!), { ok: true });
        case "writeFile": return a.writeFile ? { ok: await a.writeFile(unb64(req.bytes!)) } : { error: "This storage doesn't keep files." };
        case "readFile": return a.readFile ? { ok: b64(await a.readFile(req.ref!, req.range)) } : { error: "This storage doesn't keep files." };
      }
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Something went wrong." };
    }
    return { error: "That request isn't understood." };
  };
}

/** Requests as POSTs of JSON to a relay or runner URL (the Placement's `remote`). */
export const httpTransport = (url: string, token?: string, f: typeof fetch = fetch): Transport => async (req) => {
  const r = await f(url, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(req) });
  if (!r.ok) throw new Error(`The storage server answered ${r.status}.`);
  return (await r.json()) as Res;
};

/** The other side answered, and said no. (Anything else thrown means it couldn't be reached.) */
class Refused extends Error {}

class Remote extends Base {
  readonly backend = "remote" as const;
  protected cascades = false; // the server applies relations
  private cache = tinybaseAdapter();
  private queue: Req[] = [];
  constructor(private send: Transport) { super(); }
  /** Writes waiting for the other side. */
  get pending() { return this.queue.length; }
  private async call(req: Req): Promise<unknown> {
    const r = await this.send(req);
    if ("error" in r) throw new Refused(r.error);
    return r.ok;
  }
  /** Sends the queue in order; stops at the first one that can't be reached, keeping the rest. A refused one is dropped (it would never succeed). Returns what is left. */
  async flush() {
    while (this.queue.length) {
      try { await this.call(this.queue[0]); } catch (e) { if (!(e instanceof Refused)) break; }
      this.queue.shift();
    }
    return this.queue.length;
  }
  private async push(req: Req) {
    if (this.queue.length) return void (this.queue.push(req), await this.flush()); // behind what's waiting, so order holds
    try { await this.call(req); } catch (e) { if (e instanceof Refused) throw e; this.queue.push(req); } // offline: waits
  }
  protected read = async (c: string, id: string) => {
    try {
      const d = (await this.call({ op: "get", c, id })) as Doc | null;
      if (d) await this.cache.put(c, d); else await this.cache.del(c, id);
      return d ?? undefined;
    } catch (e) {
      if (e instanceof Refused) throw e;
      return this.cache.get(c, id); // offline: what this device has
    }
  };
  protected write = async (c: string, d: Doc) => { await this.cache.put(c, d); await this.push({ op: "put", c, doc: d }); };
  protected remove = async (c: string, id: string) => { await this.cache.del(c, id); await this.push({ op: "del", c, id }); };
  protected all = async (c: string) => (await this.query(c)).rows;
  async query(c: string, q?: Query): Promise<Page> {
    try {
      const p = (await this.call({ op: "query", c, q })) as Page;
      for (const d of p.rows) await this.cache.put(c, d);
      return p;
    } catch (e) {
      if (e instanceof Refused) throw e;
      return this.cache.query(c, q);
    }
  }
  async aggregate(c: string, w: Where | undefined, agg: Agg) {
    try { return (await this.call({ op: "aggregate", c, q: w, agg })) as number | Record<string, number>; } catch (e) {
      if (e instanceof Refused) throw e;
      return this.cache.aggregate(c, w, agg);
    }
  }
  async setSchema(s: Schema) {
    await super.setSchema(s);
    await this.push({ op: "schema", schema: s });
  }
  writeFile = async (bytes: Uint8Array) => (await this.call({ op: "writeFile", bytes: b64(bytes) })) as string;
  readFile = async (ref: string, range?: [number, number]) => unb64((await this.call({ op: "readFile", ref, range })) as string);
  close = async () => { await this.flush(); };
}
export const remoteAdapter = (send: Transport): Remote & Adapter => new Remote(send);
