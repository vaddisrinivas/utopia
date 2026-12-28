# ADR 0066: One storage adapter, many backends, versioned schemas, sharded search

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

App data lives in `packages/sync/storage.ts` key-values (expo-sqlite localStorage on phones, IndexedDB on web), TinyBase for tables, and files in `blobs.ts`. Apps cannot relate collections, index fields or query across apps, and there is no remote or per-workspace placement. Search is minisearch; a spike showed 100k docs build in 15 s and +144 MB on desktop, too much for phones.

## Decision

1. **One `Adapter` interface** (`spec/v3/storage.ts`): get, put, del, query, aggregate, tx, subscribe, optional file read/write. Backends: **TinyBase** (default, small data), **SQLite via expo-sqlite** (large tables, indexes), **files** (blobs, content-addressed), **remote** (a server or runner). L09 builds the first three, L10 adds remote.
2. **Mixed per workspace:** a `Placement` maps (workspace, app, collection) to a backend ([ADR 0062](0062-workspaces.md)); one app can have a table in SQLite and files on disk.
3. **Relations and indexes** are declared in a `Schema` next to the app's data: relation (from.field → to, many, onDelete keep/cascade/null) and index (fields, unique). Cross-app queries go only through declared capabilities ([ADR 0065](0065-action-engine-v2.md)).
4. **Versioned migrations:** `Schema.version` plus pure, idempotent `Migration{from,to,up}`. A migration never drops data without keeping the old copy; a failed migration leaves data untouched and says so in plain words ([ADR 0064](0064-plain-words.md)). No data loss, ever.
5. **Search (L11):** minisearch, not Orama. Phones shard ~10–30k docs per index, built in a worker, shards persisted; desktop may hold 100k in one. Semantic search: hashed vectors on phones, real embeddings on web/desktop or shared compute.
6. Sync sees adapters only through `subscribe` changes; the sync format version does not change here ([ADR 0069](0069-sync-protocol-v1.md)).

## Why

An interface lets each device and data size use the right backend without app changes, and library-fit (TinyBase, expo-sqlite, minisearch are already deps) keeps the code small.

## Alternatives considered

- SQLite everywhere: poor on web, heavy for small data.
- Orama for search: new dep; minisearch already meets the spike numbers when sharded.
- A custom query language: reuse where/orderBy/limit; add only aggregates.

## Consequences

- L09 owns `packages/sync/storage/`; L10 owns remote/mixed and relations in the same folder (after L09); L11 owns `packages/search/` (new); L07 owns the app-data migration hook in `packages/spec/`.
- Existing `storage.ts` stays as the TinyBase/localStorage backend behind the adapter; no key rename.

## Update 2026-12-27

The index is one, in memory, built when Find opens (`src/shell/sys/find.ts`). Shards, saved shards, the worker port and the pluggable embedder are removed: nothing ever turned them on, and nothing was ever saved by them.
