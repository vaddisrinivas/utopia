// ADR 0066: storage adapter. Types only; backends (L09, L10) implement `Adapter`.
import { z } from "zod";

export type Backend = "tinybase" | "sqlite" | "files" | "remote";
export type Doc = Record<string, unknown> & { id: string };

export type Where = Record<string, unknown>;
export type Query = { where?: Where; orderBy?: { field: string; dir: "asc" | "desc" }[]; limit?: number; cursor?: string };
export type Page<T = Doc> = { rows: T[]; cursor?: string };
export type Agg = { op: "count" | "sum" | "avg" | "min" | "max"; field?: string; groupBy?: string };
export type Change = { collection: string; id: string; kind: "put" | "del" };

/** One backend for one (workspace, app). Every call is local-first; remote queues offline. */
export interface Adapter {
  readonly backend: Backend;
  get(collection: string, id: string): Promise<Doc | undefined>;
  put(collection: string, doc: Doc): Promise<void>;
  del(collection: string, id: string): Promise<void>;
  query(collection: string, q?: Query): Promise<Page>;
  aggregate(collection: string, q: Where | undefined, agg: Agg): Promise<number | Record<string, number>>;
  /** Batch in one transaction: all or nothing. */
  tx<T>(fn: (a: Adapter) => Promise<T>): Promise<T>;
  subscribe(fn: (c: Change) => void): () => void;
  /** Files: content-addressed bytes (ADR 0069). */
  readFile?(ref: string, range?: [number, number]): Promise<Uint8Array>;
  writeFile?(bytes: Uint8Array): Promise<string>;
  close(): Promise<void>;
}

/** Relation: `from.field` holds an id (or list) in `to`. Cross-app only through declared capabilities. */
export const Relation = z.object({ from: z.string(), field: z.string(), to: z.string(), many: z.boolean().default(false), onDelete: z.enum(["keep", "cascade", "null"]).default("keep") });
export const Index = z.object({ collection: z.string(), fields: z.array(z.string()).min(1), unique: z.boolean().default(false) });
export const Schema = z.object({ version: z.number().int().min(1), relations: z.array(Relation).default([]), indexes: z.array(Index).default([]) });
export type Schema = z.infer<typeof Schema>;

/** Versioned migration: pure, idempotent, never drops a field without keeping the old copy (no data loss). */
export type Migration = { from: number; to: number; name: string; up(doc: Doc, collection: string): Doc | null };

/** Which backend serves which (workspace, app, collection). Mixed per workspace. */
export const Placement = z.object({
  workspace: z.string(),
  app: z.string().optional(),
  collection: z.string().optional(),
  backend: z.enum(["tinybase", "sqlite", "files", "remote"]),
  remote: z.object({ url: z.string().url(), token: z.string().optional() }).optional(),
});
export type Placement = z.infer<typeof Placement>;
export type Resolve = (workspace: string, app: string, collection: string) => Adapter;

/** Search (L11): minisearch, one index per shard. Phones: ~10-30k docs/shard, built in a worker, shards persisted. */
export const SHARD_DOCS = { phone: { min: 10_000, max: 30_000 }, desktop: { min: 100_000, max: 100_000 } } as const;
export type SearchHit = { collection: string; id: string; score: number; fields?: string[] };
export interface Search {
  index(collection: string, doc: Doc, fields: string[]): Promise<void>;
  remove(collection: string, id: string): Promise<void>;
  query(text: string, opts?: { collections?: string[]; limit?: number; fuzzy?: boolean; semantic?: boolean }): Promise<SearchHit[]>;
}
