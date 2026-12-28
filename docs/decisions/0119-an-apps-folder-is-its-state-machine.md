# ADR 0119: An app's folder is its state machine

- Status: Accepted by the owner 2026-12-22
- Date: 2026-12-22
- Related: ADR 0059, ADR 0066, ADR 0077, ADR 0108

## Context
An app is one JSON file, but what belongs to it is spread out. On a device its data has its own storage key, while history, undo, removed apps, conflicts and run logs sit in shared keys with other apps. In the repo its source, variants, tests and recordings sit in separate folders. Nobody can look in one place to see what an app is, what it holds and how it got there.

## Options
1. One folder per app with the current data as the truth and a journal of changes beside it.
2. The journal as the only truth, with the data derived from it. An older build would read stale data.
3. Real subfolders in the synced cloud folder. Older builds would not find the data.

## Decision
Option 1, with these rules:

- A logical folder `<id>/` holds `app.utopia.json` (the app), `data.json` (current data), snapshots, `ops-<device>.jsonl` (changes), `log-<device>.jsonl` (events that changed no data) and `files/`. Each storage backend maps those names to what it already has. Existing keys stay where they are.
- `data.json` stays the truth. If replaying the journal gives something else, the data wins and the difference is recorded.
- Replay only applies values. It never repeats an action, a message, a network call or a script.
- The journal stays on the device. It goes into a cloud folder or a share never, and into a file only when the person exports the app with its history.
- A locked app's journal is sealed with the app's lock. If it cannot be sealed, the lock is not turned on.
- A journal entry that cannot be written never blocks saving the data.
- Merging between devices stays with the existing store. A device writes only its own journal.
- In the repo, an app's source files move into one folder per app, by script, with no change to the published app.

## Order
Codec and replay; every write through one door; the journal beside the data, read by nothing; then undo, history and audit read it; then export; then the repo folders. Each step is checked on copies of data, and the next starts only after the last one held.

## Consequences
- Going back is safe: deleting the journal keys leaves an older build with all its data.
- Each edit costs a little more. Above a row limit, a very large app records its changes at snapshots instead of on every edit.
- The journal holds deleted values until they are trimmed by age and size.

## Note, 2026-12-27: the journal code is removed
The codec, replay, undo, snapshot, trim and folder file names in `packages/util/oplog.ts` were deleted: no app code ever called them, so no build wrote these files and there is nothing to read back. `byId`, `diff` and `patched` stay (watch sync, row undo). Git history has the rest (first added in 136b4b8be).
