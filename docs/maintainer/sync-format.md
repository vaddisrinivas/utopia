# Sync format and versioning

Back to the [maintainer guide](index.md). Full design: [Everywhere](../design/everywhere.md). Decisions: [ADR 0004](../decisions/0004-tinybase-crdt-over-nostr.md), [ADR 0005](../decisions/0005-end-to-end-encryption.md).

## What is versioned

| Thing | Version marker | Where | Rule |
| --- | --- | --- | --- |
| Sync blob | Tag `ut3\0` (CRDT content), `ut2\0` (older snapshot), none (older still) | `src/utopia/sync.ts`, `vault.ts` | Readers accept older tags and fill in from them once; writers write the newest |
| Encryption binding | `"spaceId:rev"` as AES-GCM additional data | same | A blob opens only for its space and revision; an older relay copy is refused |
| App file format | `utopia.v` (1), `needs` (a level), `LEVEL` in the spec | `packages/spec/src/format.ts` | A newer file that needs a higher level is refused by an older Utopia; unknown keys warn only |
| App data | `dataVersion` and `migrations` in the app file | `runtime.ts` | An update that reshapes saved data raises `dataVersion` and lists data ops that turn the previous version's data into it |
| Mac bridge | A bridge version | `desktop/mac/bridge.swift` | The generic registry means new ops do not change the shell |
| Backup, folder index | Folder index carries a hash per file, index written last | `src/utopia/folder.ts`, `backup.ts` | Old folders still load |

## Merge rules to keep

- Per cell, stamped by edit time, not sync time. The later edit wins whichever device syncs last.
- Deletes are stamped and beat older edits, lose to newer ones.
- `apps`, `locks`, `push`, a locked app's sealed data and each vault entry are atomic cells.
- Older content is filled in (stamped oldest): it adds what is missing, never overwrites or deletes.
- Conflict notes stay: what a merge overwrote on this device is kept for 90 days (20 at most) and shown in the inbox.
- Stored content only grows. There is no compaction yet; watch size.

## Changing the format

1. Never break reading an old blob. Add a new tag, keep the old reader.
2. Keep merges idempotent; every transport (Nostr, relay, folder, Drive, nearby) carries the same sealed content.
3. Add a test with an old-format fixture, a two-device merge and a locked-app case.
4. Update [Everywhere](../design/everywhere.md), the threat model if what a relay can see changes, and write a decision record for anything non-obvious.
5. Run the sync e2e (two browser tabs against a relay) and the device matrix before the release.

## Transports

Nostr (default): a NIP-78 replaceable event per space on several public relays, signed by a key derived from the code. HTTP relay: `scripts/relay.mts` stores sealed content and nothing else. Folder, Google Drive, Drime and WebDAV: `syncFolder`. Media files never ride the relay; they go to the storage you picked, sealed with a key from the space key. Phase 2: peer-to-peer routes (WebRTC, nearby) carry the same content.
