# Sync format and versioning

Back to the [maintainer guide](index.md). Full design: [Everywhere](../design/everywhere.md). Decisions: [ADR 0004](../decisions/0004-tinybase-crdt-over-nostr.md), [ADR 0005](../decisions/0005-end-to-end-encryption.md).

## What is versioned

| Thing | Version marker | Where | Rule |
| --- | --- | --- | --- |
| Sync blob | Tag `ut5\0` (a delta: only the cells changed since the snapshot, HTTP relay only), `ut4\0` (CRDT content under the v2 key), `ut3\0` (CRDT, v1 key), `ut2\0` (older snapshot), none (older still) | `packages/runtime/session/sync.ts`, `vault.ts` | Readers accept older tags and fill in from them once; writers write the newest |
| Sync key derivation | The tag: ut4 = v2, anything older = v1 | `space2()` and `space()` in `packages/runtime/session/sync.ts` | v1: PBKDF2-SHA256 60k, id = sha256(key‖1). v2: Argon2id (12 MiB, 3 passes, 1 lane, salt `utopia-sync-v2`) gives a master secret, then HKDF-SHA256 with labels `utopia/sync/v2/space-id` (16 bytes, hex) and `utopia/sync/v2/key` (32 bytes). Changing any parameter is a new tag |
| Encryption binding | `"spaceId:rev"` as AES-GCM additional data | same | A blob opens only for its space and revision; an older relay copy is refused |
| App file format | `utopia.v` (1), `needs` (a level), `LEVEL` in the spec | `packages/spec/src/format.ts` | A newer file that needs a higher level is refused by an older Utopia; unknown keys warn only; keys named `x-<vendor>-…` or reverse-DNS are the owner's extension keys: kept by every tool, never used by Utopia |
| App data | `dataVersion` and `migrations` in the app file | `runtime.ts` | An update that reshapes saved data raises `dataVersion` and lists data ops that turn the previous version's data into it |
| Mac bridge | A bridge version | `desktop/mac/bridge.swift` | The generic registry means new ops do not change the shell |
| Backup, folder index | Folder index carries a hash per file, index written last | `packages/sync/folder.ts`, `backup.ts` | Old folders still load |

## Merge rules to keep

- Per cell, stamped by edit time, not sync time. The later edit wins whichever device syncs last.
- Deletes are stamped and beat older edits, lose to newer ones.
- `apps`, `locks`, `push`, a locked app's sealed data and each vault entry are atomic cells.
- Older content is filled in (stamped oldest): it adds what is missing, never overwrites or deletes.
- Conflicts are part of the synced store (table `k`, one row per clash, id from the cell and both stamps so every device that finds it writes the same row). `take` finds a clash when a cell differs from both `base` (the store as last committed) and the incoming cell, with different values: the older stamp is the loser. Row cells: `a` app, `p` path, `row` and `cell` (where in the library), `o` the losing value as JSON text (`og` 1: it was a delete), `w` the winning value (`wg` 1: delete), `t` and `wt` their times, `lb` and `wb` the stamp ids of the devices (names in table `d`, or `~backup` / `~here` for a backup merge), `rs` the resolution `{ pick, at, by, prev }` (empty: open). Values are never truncated; a sealed value is kept whole. Only rows with `rs` age out (a year, 200); `tidy` never removes an open one. Resolving writes the picked version into its cell as a new edit stamped after both and sets `rs`; undo writes `prev` back and clears `rs`. A cell edited since the last sync that a compaction floor removes is recorded as a conflict first. Seeded cells (stamped as old as can be) are nobody's edit and never clash. Rows from older builds (no `row`) can only be dismissed.
- Device names: `d` (table), one row per stamp id, `n` the name; stores made with a stable id (`identify`, from `utopia:deviceId`) so the id in a stamp is the device's.
- Compaction (`compact` in `packages/runtime/session/crdt.ts`, run when content is made to send and when a round is stored): deleted-cell markers older than 180 days are dropped, and the newest stamp dropped is kept as a floor (table `f`, one cell per floor, the highest is the floor). A device that takes in content with a floor removes what it held at its last sync (`since`: the newest stamp in what it had stored) that the content lacks and that is not newer than the floor: those cells were deleted over there. New cells and edits newer than the floor stay. A device always takes in the relay's content before it sends its own, so what it sends has been through this. An edit of a cell that is gone, older than the floor, made on a device away longer than the horizon, goes with it and is listed as a conflict.
- Edits are stamped after the value they replace (even if this device's clock is behind), so an edit never loses to what it was made over. A clash is looked for against everything a round received, including cells held back by the clock rule. After a write, `syncCrdt` reads the relay back and refuses a relay that said yes and kept nothing.
- Clocks: a cell stamped more than 5 minutes ahead of the receiving clock is not taken until that clock reaches it (the sender keeps it), and `onSkew` makes the inbox say so once a day. Local content is never dropped for its stamp.
- Content is `{ v: 3, crdt }`. A build that knows only `v` 2 refuses it with the "update this device" error: it would prune open conflicts and fail on a delete row. (`v` 2 added floors; a build that knows only `v` 1 refuses that.) Content with no `v` (an older build's) is read as before.
- Settings › Storage warns at 70% of the relay's per-write limit (8 MB).

## Changing the format

1. Never break reading an old blob. Add a new tag, keep the old reader.
2. Keep merges idempotent; every transport (Nostr, relay, folder, Drive, nearby) carries the same sealed content.
3. Add a test with an old-format fixture, a two-device merge and a locked-app case.
4. Update [Everywhere](../design/everywhere.md), the threat model if what a relay can see changes, and write a decision record for anything non-obvious.
5. Run the sync e2e (two browser tabs against a relay) and the device matrix before the release.

## Transports

Nostr (default): a NIP-78 replaceable event per space on several public relays, signed by a key derived from the code. HTTP relay: `scripts/relay.mts` stores sealed content and nothing else. Folder, Google Drive, Drime and WebDAV: `syncFolder`. Media files never ride the relay; they go to the storage you picked, sealed with a key from the space key. Phase 2: peer-to-peer routes (WebRTC, nearby) carry the same content.

## Deltas on the HTTP relay (tag ut5)

- A relay space is one **snapshot** (the whole sealed store, tag ut4, as before) and the **deltas** written after it. Every write, snapshot or delta, takes the next revision; each blob is sealed with `spaceId:rev` (a delta with `:delta` added) as associated data, so the relay can't move, repeat or reorder one without it failing to open.
- A **delta** (tag ut5, `packages/runtime/session/deltas.ts`) is only the cells this device holds that the relay lacks (`diff`), in the shape `applyMergeableChanges` takes. The device works that out against `mirror`: what the relay holds as of a revision, kept in memory per mailbox and used only while the device's store still holds all of it. A fresh session pulls the snapshot and every delta once, then only what is new.
- `GET /s/<id>?since=N` returns the snapshot (when N is before it) and the deltas after N, plus `size`, `limit`, `n` and `bytes` (docs/reference/relay-openapi.yaml). A device that missed deltas, or whose revision the relay has compacted past, gets the snapshot and the deltas since. The device checks the revisions run without a gap or repeat from the snapshot to the head; if not, it refuses ("The relay lost part of your sync history") and changes nothing. A head older than the one it remembers is refused as before.
- `PUT { rev, blob, delta: true }` appends; without `delta` it is a snapshot and replaces the deltas. The relay answers 413 `compact` when there is nothing to append to, or 200 deltas / 8 MB of them are held: the device sends a snapshot instead. A device sends a snapshot on its own when its delta would bring the log's bytes past the snapshot's size, or past 50 deltas (`snapshotDue`), or when the snapshot it read isn't in the newest format.
- **Compaction later** (lane M1's `crdt.ts`) fits: whatever shrinks the store only has to change what `crdt.wire(store)` writes; the next snapshot carries it, and the deltas go with it. A device whose mirror is older than the snapshot re-pulls it.
- Writes are atomic on the relay (temp file, rename). A put whose reply was lost leaves the delta there; the next round pulls it, finds its own change in it and sends nothing new.
- Only the HTTP relay has a log. Nostr, Google Drive, folders and nearby keep sending one sealed blob (the whole store); shared apps (signed envelope) stay whole too. A relay of an older build answers `?since=` as a plain blob: the device sends the whole store as before. Older devices refuse a ut5 blob ("update this device").
- Existing data migrates by itself: a relay file `{ rev, blob }` is a snapshot with no deltas. The device's own store is unchanged (`utopia:crdt`), and the revision it remembers (`utopia:syncRev:…`) is still the relay's head.
- **No edit is lost on any delta path.** A device's edits stay in its own store and library until a round has stored them; a failed, refused or half-sent write throws (never a silent skip) and the next round sends the same cells again; a delta is only ever added (applied twice or out of order it changes nothing); a snapshot carries the whole store, so nothing a device holds is dropped by sending one. Only M1's compaction floor removes cells, and only what another device deleted. Which of two edits to one cell wins is the merge's rule, with the loser kept in the conflict list (crdt.ts).
- Tests: `test/syncDeltas.test.ts` (in-memory relay: N devices with offline gaps, races, lost replies, failed uploads, reordered or repeated or dropped deltas, rollback, snapshot after a long log, a device that missed the compaction, size limit), `test/relay-protocol.test.ts` (the routes).

## Key derivation v1 to v2 (the upgrade)

- A device on this build derives both spaces from the code: v2 (`space2`) and its v1 twin (`space2(code).old`). It syncs to the v2 address. Nothing else (nearby, shared apps, vault, app lock, backup, media blobs) changes key: they stay on v1 until they get their own migration.
- **Id-addressed transports (HTTP relay, Nostr):** the v2 address is empty at first. The device reads the v1 address, fills the content in, writes ut4 to the v2 address, then writes a ut4 marker to the v1 address at the next revision. A device on an older build opens that marker, sees a tag after ut3 and says "Another of your devices uses a newer Utopia. Update this device to sync with it." instead of carrying on alone. If an older device wrote to v1 meanwhile (the marker write lost the compare-and-swap), the round reads v1 again, merges it and tries again.
- **Same-mailbox transports (Google Drive):** one blob. A v1 blob is opened with the v1 key and v1 id, and the same round rewrites it as ut4, so the old build gets the same message.
- After the upgrade nobody reads v1 again; the marker stays.
- Tests: `test/sync.test.ts` ("key derivation v2"): both versions open, wrong key refused, relay upgrade with the old build's own tag check, same-mailbox upgrade.
- Cost: Argon2id takes about 0.1 s on Node and is derived once per code per run. Measure on a phone before raising it. (Hermes has no JIT; if a mid phone takes over 1 s, lower `m` and add a tag.)

## Compatibility statement (owner, 2026-12-12)

- **No compatibility with older builds is required.** The owner has decided that a device on an old build does not need to sync with newer ones, and that we do not promise it.
- What this means in practice: a newer build may refuse content from an older one, and an old build says "update this device" (see the rows above). Nothing in this page is a promise to keep old builds working.
- We still never silently merge content we cannot read, and we still never overwrite data we have not read. Those are safety rules, not compatibility promises.
- An N-1 replay test (old blobs replayed on the new build) is therefore not a release gate. It is recorded as partial in the audit; see [drafts](drafts/index.md) for the owner's decision.

## Sync status and diagnostics (local only)

Not part of the format: nothing here is synced or sent. `packages/sync/syncStatus.ts` keeps `utopia:syncDiag` on the device (last success, last error as a category and plain sentence, a day-long mark when an edit was held back for a clock, the last relay probe) and works out one of four states from it: saved on this device, uploaded, waiting, conflicted. Pending changes are the cells that differ between the library and `utopia:syncBase` (apps and their data). The probe is a GET of the relay's `/health`. The report that "Copy diagnostics" makes holds states and counts only; `test/syncStatus.test.ts` checks the stored record and the report for the code, the relay address and app data.

## Shared spaces (own code, own signatures)

A shared app is not synced through device keys: it has its own code and its own space, so a member never holds the owner's content key. Writes are signed by the writer's key and accepted only from an owner or editor on the roster the owner signed (the key pinned in the link). Removing someone moves the share to a new code sealed to each member who stays, then closes the old space. No operation drops data: leaving sends an editor's last changes first and keeps their copy; a closed space leaves every member's copy; a member who follows a move pushes whatever it had not sent onto the new code. `test/sharedNoLoss.test.ts` proves each case. Not done: handing ownership to another person (the link pins the owner's key, so a handover needs a signed roster promotion).

## Nostr: re-publish on read

`nostrIo.get` puts the newest head and its parts back on every relay in the list when it reads them, at most once a day per space (`utopia:nostrAgain:<space>`). The events are the original signed ones, so a relay that has them keeps the later of two equal ones and nothing changes.

## Relay observability

`GET /metrics` (Prometheus text): requests by route group and status, and bytes written. Route groups are `/s`, `/hook`, `/p`, `/fwd`, `/health`, `/metrics`: never an id. Logs are one JSON line with a level; `RELAY_LOG=debug` adds a line per request, still with the route group only. `RELAY_ORIGINS` (comma list) narrows CORS from `*` to those pages.

## Device keys (optional, per sync code)

Code: `packages/sync/devicekeys.ts` (rules, tested with an in-memory relay), `packages/sync/devicesync.ts` (this device's secret `devices`, the relay or Nostr), the one seam in `sync.ts` (`setRoot`, `codeMaster`). Without a `devices` secret nothing changes.

- **Spaces.** Content: `space2(code)` with the master replaced by the random content key K (no `old`, tag `ut3`; the relay sees a different id). Ring and join requests: two spaces derived from the code's Argon2id master with labels `utopia/devices/v1/ring` and `…/inbox`; recovery note: `sha256("utopia/devices/v1/recovery" + pub)`.
- **Ring.** `{ epoch, devices: { id: { name, pub, wrap, added, seen, rec? } }, trail?, hist?, mac }`. `wrap` is K sealed to the device's X25519 key (ephemeral key, HKDF, AES-GCM, `epoch:id` as associated data). `mac` is HMAC-SHA256 under a key from K over the canonical ring: only a holder of K can write one. `hist` holds the previous keys sealed under the new K; a member that missed an epoch adopts a newer ring only if `hist` contains its own K. `trail` lists who each recent epoch removed, with a MAC under the previous K, so a removed device can tell it was removed.
- **Enrol / revoke / recover.** Enrol: the new device writes `{ name, pub }` to the inbox; an enrolled device adds it with a wrap. Revoke: epoch + 1, a new K, every remaining device (and the recovery key) re-wrapped. Recovery: a note sealed to the recovery key's public half (`{ code, key, epoch }`), rewritten at every epoch.
- **Migration.** Turning it on syncs once, makes the ring (epoch 1), syncs into the new space, then overwrites the old code-derived relay blobs with `ut4` noise. Each device's own library is never touched. Devices that never turn it on keep the code-only key.
- **Changing it.** Bump the labels (`v1` to `v2`) for any change to wrap, MAC or ring body; keep reading the old for one release. The ring and note are not CRDTs: every write is a compare-and-swap read-modify-write.
