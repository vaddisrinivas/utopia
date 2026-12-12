# ADR 0004: TinyBase CRDT over a Nostr mailbox for sync

- Status: Accepted
- Date: 2026-12-11 (from the commit history)

## Context

Sync began on 2026-12-06 as encrypted snapshots on an HTTP relay, then grew a hand-written merge (newer change wins, losers kept, delete markers, a three-way `merge3`). It worked but was a lot of our own code. An attempt to swap in TinyBase on 2026-12-09 was backed out because it would have dropped the conflicts list and the merging of locked apps. The Platform 2.0 plan (2026-12-11) made sync the one core piece to rebuild on a library.

## Decision

Sync merges with a TinyBase `MergeableStore` (a CRDT). Objects become rows, fields become cells, each stamped with when the person edited it, not when it synced. Locked-app data, grants and vault entries are atomic cells. The conflict notes (what a merge overwrote on this device) stay. Content travels sealed over the existing Nostr mailbox (a replaceable event per space on several relays), the HTTP relay, a folder or a drive. Wire format `ut3`. Full design: [Everywhere](../design/everywhere.md).

## Why

- A library's merge is better tested than ours, and merges are idempotent, so more routes (relay, folder, nearby) only mean sooner convergence.
- Per-cell merge means two devices editing different fields of one note both keep their edits.
- Nostr relays need no server of ours ([ADR 0003](0003-local-first-no-server.md)). Evolu was considered and rejected by the owner.

## Alternatives considered

- **Keep the hand-written snapshot merge**: more code, weaker guarantees.
- **Evolu or another sync service**: brings its own server or account model.
- **TinyBase persisters**: not used, because they are asynchronous and would need a second database beside the synchronous key store.

## Consequences

- One sync engine, with older snapshots read once and filled in (never overwriting).
- Stored content grew forever at first; compaction, a clock-skew guard and a synced conflict history came later (see `docs/maintainer/sync-format.md`, merge rules).
- Phase 2 routes (nearby, WebRTC) reuse the same sealed content.

[All decisions](index.md)
